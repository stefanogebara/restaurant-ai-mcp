/**
 * Cron Job: Cleanup Expired Demos
 *
 * Hard-deletes demo restaurants that expired more than 30 days ago.
 *
 * An owner who presses "Ficar com ela" keeps this same row: /api/demo/promote
 * makes it a real restaurant (is_demo = false, no token, no expiry). So
 * is_demo = true is the only sign that a row may go, and it can change while this
 * job runs. Three guards, because a delete here cannot be undone:
 *  - a row whose user_id is a real account is never deleted (temDonoReal);
 *  - each row is claimed right before its first delete, in one write that only
 *    matches a row that is still a test. It also clears the token, which is how
 *    the promotion finds the row, so nobody can keep a half-deleted restaurant;
 *  - the last delete asks for is_demo = true again.
 * In doubt (an error, no answer) the row stays and the next run tries again.
 *
 * `demo_converted_at` is only a mark from the old flow, where sign-up created a
 * separate row. It protects nothing: such a demo is deleted like any other.
 *
 * Order: claim, dependent tables, reservations, tables, voice agent, config row.
 *
 * Runs daily at 3 AM UTC — "0 3 * * *"
 */

const { supabaseAdmin } = require('../_lib/supabase');
const { createSecureLogger } = require('../_lib/secure-logger');
const { initSentry, captureMessage } = require('../_lib/sentry');

const { logCronRun } = require('../_lib/cron-tracker');
const { isCronEnabled } = require('../_lib/cron-config');
const { bearerEquals } = require('../_lib/secure-compare');
initSentry();
const logger = createSecureLogger('CronCleanupExpiredDemos');

// Ver o comentário no teto de sanidade, abaixo.
const MAX_DELECOES_POR_RODADA = 50;

/**
 * A linha tem um dono de verdade?
 *
 * @returns {Promise<boolean|null>} true = conta real (NÃO apagar),
 *   false = user_id sintético de demo (pode apagar),
 *   null = indeterminado (NÃO apagar, por segurança).
 */
async function temDonoReal(userId) {
  if (!userId) return false;
  try {
    const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
    // "usuário não encontrado" é a resposta ESPERADA para um demo. Qualquer
    // outro erro é indeterminação, e indeterminação não autoriza delete.
    if (error) {
      const naoEncontrado = error.status === 404 || /not found/i.test(error.message || '');
      return naoEncontrado ? false : null;
    }
    return Boolean(data?.user);
  } catch (err) {
    logger.warn(`Falha ao verificar dono de ${userId}: ${err.message}`);
    return null;
  }
}

/**
 * Take the row out of reach of the promotion, only if it is still a test. The write
 * waits for a promotion in progress and then sees its result.
 *
 * @returns {Promise<boolean>} false = no longer a test, or not known: delete nothing.
 */
async function claimForDeletion(demoId) {
  try {
    const { data, error } = await supabaseAdmin
      .schema('restaurant')
      .from('restaurant_config')
      .update({ demo_token: null })
      .eq('id', demoId)
      .eq('is_demo', true)
      .select('id');
    if (error) throw new Error(error.message);
    return data?.length === 1;
  } catch (err) {
    logger.error(`Could not check demo ${demoId} again; nothing was deleted: ${err.message}`);
    return false;
  }
}

module.exports = async (req, res) => {
  // Verify CRON_SECRET Bearer token
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    logger.error('CRON_SECRET not configured - denying request');
    return res.status(500).json({ success: false, error: 'Cron not configured' });
  }
  const authHeader = req.headers.authorization;
  if (!bearerEquals(authHeader, cronSecret)) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  // Phase U.3 kill switch — ops can disable via cron_config table.
  if (!(await isCronEnabled('cleanup-expired-demos'))) {
    logger.warn('cleanup-expired-demos cron disabled by ops, skipping run');
    return res.status(200).json({ success: true, skipped: 'disabled_by_ops' });
  }

  // Verify Supabase admin client is available
  if (!supabaseAdmin) {
    logger.error('supabaseAdmin not initialized - missing Supabase credentials');
    return res.status(500).json({ success: false, error: 'Database not configured' });
  }

  try {
    logger.info('Starting cleanup of expired demos...');

    const now = new Date();
    // Cutoff: demos expired more than 30 days ago
    const cutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();

    logger.info(`Cutoff date: ${cutoff} (demos expired before this will be deleted)`);

    // Find all test restaurants expired beyond the 30-day grace period
    const { data: expiredDemos, error: fetchError } = await supabaseAdmin
      .schema('restaurant')
      .from('restaurant_config')
      .select('id, restaurant_name, demo_expires_at, demo_contact_email, user_id')
      .eq('is_demo', true)
      .lt('demo_expires_at', cutoff);

    if (fetchError) {
      logger.error('Error fetching expired demos:', fetchError);
      return res.status(500).json({
        success: false,
        error: 'Failed to fetch expired demos',
        details: 'Database query failed',
      });
    }

    const demoCount = expiredDemos?.length || 0;
    logger.info(`Found ${demoCount} expired demo(s) to delete`);

    if (demoCount === 0) {
      const summary = {
        success: true,
        run_at: now.toISOString(),
        deleted_demos: 0,
        deleted_reservations: 0,
      };
      logger.info('No expired demos to clean up.');
      // Bate ponto mesmo sem excluir nada: dia sem demo expirado é o caso
      // COMUM aqui, então sem isto o cron só aparece vivo quando deleta algo —
      // e some do vigia justamente nos períodos saudáveis.
      await logCronRun('cleanup-expired-demos', { deleted: 0, ocioso: true });
      return res.status(200).json(summary);
    }

    // Teto de sanidade. Este cron faz DELETE duro de config, reservas, mesas,
    // assinatura, memória do gerente e do agente de voz pago. Um dia normal
    // apaga um punhado de demos; dezenas significa que o PREDICADO quebrou,
    // não que apareceu movimento. Diante de operação irreversível, recusar e
    // gritar custa uma linha viva a mais; seguir custa o banco.
    if (demoCount > MAX_DELECOES_POR_RODADA) {
      logger.error(`ABORTANDO: ${demoCount} candidatos, teto é ${MAX_DELECOES_POR_RODADA}`);
      captureMessage(
        `CronCleanupExpiredDemos: ABORTADO — ${demoCount} candidatos excede o teto de ${MAX_DELECOES_POR_RODADA}`,
        'error',
        { candidates: demoCount, cutoff }
      );
      await logCronRun('cleanup-expired-demos', { deleted: 0, abortado: true, candidatos: demoCount });
      return res.status(200).json({
        success: false,
        aborted: 'candidate_count_exceeds_ceiling',
        candidates_found: demoCount,
        ceiling: MAX_DELECOES_POR_RODADA,
        deleted_demos: 0,
      });
    }

    let deletedDemos = 0;
    let deletedReservations = 0;
    let failedDemos = 0;
    let puladosPorDono = 0;
    let skippedNotTest = 0;

    for (const demo of expiredDemos) {
      // Guarda de posse: o user_id de um demo é sintético e não existe em
      // auth.users; o de uma conta real existe. Na dúvida (consulta falhou) o
      // resultado é null e a linha fica: uma linha viva a mais é reversível, um
      // cliente apagado não é.
      const dono = await temDonoReal(demo.user_id);
      if (dono !== false) {
        puladosPorDono++;
        const motivo = dono === null ? 'não foi possível verificar o dono' : 'user_id pertence a uma conta real';
        logger.error(`PULANDO demo ${demo.id} (${demo.restaurant_name}): ${motivo}`);
        captureMessage(
          `CronCleanupExpiredDemos: linha com is_demo=true e dono real NÃO foi apagada`,
          'error',
          { demoId: demo.id, motivo, userId: demo.user_id ? 'presente' : 'ausente' }
        );
        continue;
      }

      // The list was read before the loop: ask again, right before the first delete.
      if (!(await claimForDeletion(demo.id))) {
        skippedNotTest++;
        logger.warn(`Skipping ${demo.id}: not confirmed as a test restaurant any more`);
        continue;
      }

      logger.info(`Processing demo ${demo.id} (${demo.restaurant_name}, expired ${demo.demo_expires_at})`);

      // Step 1: Delete all dependent table rows for this demo restaurant
      // Order matters: delete leaf tables first to respect FK constraints
      const dependentTables = [
        'customer_push_subscriptions',
        'service_records',
        'waitlist',
        'customer_ltv',
        'customer_history',
        'usage_tracking',
        'subscriptions',
        'manager_conversations',
        'manager_memory',
      ];

      for (const table of dependentTables) {
        const { error: depError } = await supabaseAdmin
          .from(table)
          .delete()
          .eq('restaurant_id', demo.id);
        if (depError) {
          logger.warn(`Failed to delete ${table} for demo ${demo.id} (non-fatal):`, depError.message);
        }
      }

      // Delete ml_interventions via reservation_id join (table has no restaurant_id column)
      const { data: reservationIds } = await supabaseAdmin
        .from('reservations')
        .select('id')
        .eq('restaurant_id', demo.id);
      if (reservationIds && reservationIds.length > 0) {
        const ids = reservationIds.map(r => r.id);
        const { error: mlError } = await supabaseAdmin
          .from('ml_interventions')
          .delete()
          .in('reservation_id', ids);
        if (mlError) {
          logger.warn(`Failed to delete ml_interventions for demo ${demo.id} (non-fatal):`, mlError.message);
        }
      }

      // Delete reservations (count for summary)
      const { error: reservationsError, count: resCount } = await supabaseAdmin
        .from('reservations')
        .delete({ count: 'exact' })
        .eq('restaurant_id', demo.id);

      if (reservationsError) {
        logger.error(`Failed to delete reservations for demo ${demo.id}:`, reservationsError.message);
        failedDemos++;
        continue;
      }

      const reservationsDeleted = resCount || 0;
      deletedReservations += reservationsDeleted;
      logger.info(`Deleted ${reservationsDeleted} reservation(s) for demo ${demo.id}`);

      // Delete tables
      const { error: tablesError } = await supabaseAdmin
        .from('tables')
        .delete()
        .eq('restaurant_id', demo.id);

      // A failed delete keeps the demo row (2026-11-16): the row is the only
      // link to its tables and to its ElevenLabs agent. Deleting it anyway
      // stranded them for good (72 orphan tables, dozens of orphan agents
      // found on 2026-11-15). The next run retries.
      if (tablesError) {
        logger.error(`Failed to delete tables for demo ${demo.id}; keeping the demo row to retry:`, tablesError.message);
        failedDemos++;
        continue;
      }

      // Step 2: Delete ElevenLabs agent (before DB row — prevents orphaned paid agents)
      try {
        const { deleteAgent } = require('../_services/elevenlabsAgentService');
        const agentResult = await deleteAgent(demo.id);
        if (!agentResult.success) {
          logger.error(`Failed to delete ElevenLabs agent for demo ${demo.id}; keeping the demo row to retry: ${agentResult.error}`);
          failedDemos++;
          continue;
        }
        logger.info(`Deleted ElevenLabs agent for demo ${demo.id}`);
      } catch (agentErr) {
        logger.error(`ElevenLabs agent deletion threw for demo ${demo.id}; keeping the demo row to retry: ${agentErr.message}`);
        failedDemos++;
        continue;
      }

      // Step 3: Delete the restaurant_config row
      const { data: removed, error: configError } = await supabaseAdmin
        .schema('restaurant')
        .from('restaurant_config')
        .delete()
        .eq('id', demo.id)
        .eq('is_demo', true)
        .select('id');

      if (configError || !removed?.length) {
        logger.error(`Failed to delete restaurant_config for demo ${demo.id}:`, configError?.message || 'no row deleted');
        failedDemos++;
        continue;
      }

      deletedDemos++;
      logger.info(`Deleted restaurant_config for demo ${demo.id} (${demo.restaurant_name})`);
    }

    if (failedDemos > 0) {
      captureMessage(
        `CronCleanupExpiredDemos: ${failedDemos} demo(s) failed to delete`,
        'warning',
        { failedDemos, deletedDemos, run_at: now.toISOString() }
      );
    }

    const summary = {
      success: true,
      run_at: now.toISOString(),
      candidates_found: demoCount,
      deleted_demos: deletedDemos,
      deleted_reservations: deletedReservations,
      failed_demos: failedDemos,
      pulados_por_dono: puladosPorDono,
      skipped_not_test: skippedNotTest,
    };

    logger.info('Cleanup job complete:', JSON.stringify(summary, null, 2));
    await logCronRun('cleanup-expired-demos', { deleted: deletedDemos });

    return res.status(200).json(summary);
  } catch (error) {
    logger.error('Fatal error in cleanup-expired-demos job:', error);
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
};

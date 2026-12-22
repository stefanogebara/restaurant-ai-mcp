'use strict';
/**
 * No-show interventions: what was recommended for a risky booking, what the
 * team did, and how it ended. The only code that touches public.ml_interventions.
 *
 * The table's columns differ from the names the API uses, so the mapping lives
 * here: trigger_score is the risk score, action_taken is a TEXT that says what
 * was done (NULL = nothing yet), outcome is the result and revenue_impact the
 * value saved. restaurant_id is required, and reservation_id is the booking's
 * UUID (`reservations.id`), not its RES-… code. The table has no cost column:
 * the cost comes from the type of an action that was taken.
 */
const { supabaseAdmin } = require('../_lib/supabase');
const { createSecureLogger } = require('../_lib/secure-logger');
const { INTERVENTION_COSTS, riskLevelForScore } = require('./mlRiskScoring');
const logger = createSecureLogger('NoShowInterventions');

const TABLE = 'ml_interventions';
const COSTS = { ...INTERVENTION_COSTS, phone_call: INTERVENTION_COSTS.confirmation_call };

const insertRow = (restaurantId, reservation, fields) => supabaseAdmin.from(TABLE).insert({
  restaurant_id: restaurantId,
  reservation_id: reservation.id,
  customer_phone: reservation.customer_phone || null,
  trigger_score: reservation.ml_risk_score ?? null,
  ...fields,
}).select('id').single();

/** The newest row of the booking where `column` is still empty. */
const openRow = (restaurantId, reservation, column) => supabaseAdmin.from(TABLE)
  .select('id').eq('restaurant_id', restaurantId).eq('reservation_id', reservation.id).is(column, null)
  .order('created_at', { ascending: false }).limit(1).maybeSingle();

async function completeOrInsert(restaurantId, reservation, column, changes, insertFields) {
  const { data: open, error } = await openRow(restaurantId, reservation, column);
  if (error) return { data: null, error };
  if (!open) return insertRow(restaurantId, reservation, insertFields);
  return supabaseAdmin.from(TABLE).update(changes)
    .eq('id', open.id).eq('restaurant_id', restaurantId).select('id').single();
}

/** All three return the Supabase shape: { data: { id }, error }. */
const recordRecommendation = ({ restaurantId, reservation, type }) =>
  insertRow(restaurantId, reservation, { intervention_type: type });

function recordAction({ restaurantId, reservation, type, by, notes }) {
  const fields = { intervention_type: type, action_taken: [by, notes].filter(Boolean).join(': ') || type };
  return completeOrInsert(restaurantId, reservation, 'action_taken', fields, fields);
}

function recordOutcome({ restaurantId, reservation, outcome, type, actionTaken, notes, valueSaved }) {
  const changes = { outcome, revenue_impact: valueSaved, resolved_at: new Date().toISOString() };
  if (actionTaken && notes) changes.action_taken = notes;
  return completeOrInsert(restaurantId, reservation, 'outcome', changes, {
    ...changes,
    intervention_type: type || 'none',
    action_taken: actionTaken ? notes || type || 'yes' : null,
  });
}

const toApi = row => {
  const taken = row.action_taken !== null;
  return {
    intervention_id: row.id,
    reservation_id: row.reservation_id,
    ml_risk_score: row.trigger_score,
    ml_risk_level: row.trigger_score === null ? null : riskLevelForScore(Number(row.trigger_score)),
    intervention_type: row.intervention_type,
    action_taken: taken,
    actual_outcome: row.outcome,
    cost_of_intervention: taken ? COSTS[row.intervention_type] || 0 : 0,
    value_saved: Number(row.revenue_impact || 0),
    created_at: row.created_at,
    resolved_at: row.resolved_at,
  };
};

/** Newest first. Throws when the read fails: no data and no answer differ. */
async function listInterventions(restaurantId, { since, until, limit } = {}) {
  let query = supabaseAdmin.from(TABLE)
    .select('id, reservation_id, intervention_type, trigger_score, action_taken, outcome, revenue_impact, created_at, resolved_at')
    .eq('restaurant_id', restaurantId);
  if (since) query = query.gte('created_at', since);
  if (until) query = query.lt('created_at', until);
  query = query.order('created_at', { ascending: false });
  if (limit) query = query.limit(limit);
  const { data, error } = await query;
  if (error) throw error;
  return (data || []).map(toApi);
}

/** Adds intervention_taken and intervention_type to the dashboard's bookings. */
async function decorateInterventions(restaurantId, reservations) {
  const ids = reservations.map(r => r.record_id).filter(Boolean);
  if (!restaurantId || !ids.length) return reservations;
  const { data, error } = await supabaseAdmin.from(TABLE)
    .select('reservation_id, intervention_type').eq('restaurant_id', restaurantId)
    .in('reservation_id', ids).not('action_taken', 'is', null)
    .order('created_at', { ascending: false });
  if (error) { logger.warn('Interventions unavailable', { error: error.message }); return reservations; }
  const latest = new Map();
  for (const row of data || []) if (!latest.has(row.reservation_id)) latest.set(row.reservation_id, row.intervention_type);
  return reservations.map(r => ({ ...r,
    intervention_taken: latest.has(r.record_id), intervention_type: latest.get(r.record_id) || null }));
}

module.exports = { recordRecommendation, recordAction, recordOutcome, listInterventions, decorateInterventions };

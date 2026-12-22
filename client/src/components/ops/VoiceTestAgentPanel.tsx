import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../../services/api';
import { GlassPanel } from '../common/glass';
import { useToast } from '../../contexts/ToastContext';

/**
 * O agente de teste dos demos (founder-only): UM agente da ElevenLabs que
 * atende a chamada de voz de todo restaurante de teste. Cada chamada manda o
 * próprio prompt, a saudação e o idioma.
 *
 * É o servidor que cria e confere, porque as ferramentas levam o segredo
 * ELEVENLABS_TEST_TOOL_SECRET no cabeçalho. O segredo nunca chega aqui: a
 * tela só sabe se ele existe.
 */

interface Checks {
  max_call_seconds_180: boolean; no_transfer_tool: boolean; only_end_call_built_in: boolean;
  overrides_enabled: boolean; four_test_tools: boolean; tool_headers: boolean;
  signed_url_required: boolean; daily_limit_100: boolean; concurrency_limit_5: boolean; bursting_off: boolean;
}
interface AgentReport { agent_id: string; created?: boolean; ok: boolean; checks: Checks }
interface Status { secret_set: boolean; agent_id_set: boolean; agent: AgentReport | null }

const LABELS: Record<keyof Checks, string> = {
  max_call_seconds_180: 'Chamada de no máximo 180 s',
  no_transfer_tool: 'Sem ferramenta de transferência',
  only_end_call_built_in: 'Só desligar como ferramenta própria',
  overrides_enabled: 'Prompt, saudação e idioma por chamada',
  four_test_tools: 'As quatro ferramentas de teste',
  tool_headers: 'Ferramentas com o segredo e o token do demo',
  signed_url_required: 'Chamada só com URL assinada pelo servidor',
  daily_limit_100: 'No máximo 100 chamadas por dia',
  concurrency_limit_5: 'No máximo 5 chamadas ao mesmo tempo',
  bursting_off: 'Sem chamadas extras acima do limite da conta',
};

const URL = '/elevenlabs-voice-settings?action=admin_test_agent';

export default function VoiceTestAgentPanel() {
  const toast = useToast();
  const status = useQuery({
    queryKey: ['admin-voice-test-agent'],
    queryFn: async () => (await api.get(URL)).data as Status,
    enabled: false,
  });
  const ensure = useMutation({
    mutationFn: async () => (await api.post(URL, {})).data as Status,
    onSuccess: data => toast.success(data.agent?.created ? 'Agente de teste criado' : 'Agente de teste conferido e ajustado'),
    onError: () => toast.error('Não foi possível criar o agente de teste.'),
  });

  const data = ensure.data ?? status.data;
  const agent = data?.agent ?? null;
  const busy = status.isFetching || ensure.isPending;

  return (
    <GlassPanel className="p-5 space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="font-serif text-2xl text-deep-charcoal">Agente de teste dos demos</h2>
          <p className="text-sm text-stone-500">
            Um agente só atende a chamada de voz de todo restaurante de teste. Nunca transfere e desliga em 3 minutos.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => status.refetch()}
            className="px-3.5 py-1.5 rounded-full text-sm font-medium bg-white/70 border border-stone-300 text-stone-700 disabled:opacity-50"
          >
            Conferir
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => ensure.mutate()}
            className="px-3.5 py-1.5 rounded-full text-sm font-medium bg-stone-800 text-white disabled:opacity-50"
          >
            Criar ou ajustar
          </button>
        </div>
      </header>

      {busy && <p className="text-sm text-stone-500" role="status">Falando com a ElevenLabs…</p>}
      {(status.isError || ensure.isError) && <p className="text-sm text-red-700">A ElevenLabs ou o servidor recusou o pedido.</p>}

      {data && (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
          <dt className="text-stone-500">Segredo das ferramentas na Vercel</dt>
          <dd className={data.secret_set ? 'text-emerald-700' : 'text-amber-700'}>{data.secret_set ? 'existe' : 'falta'}</dd>
          <dt className="text-stone-500">Id do agente na Vercel</dt>
          <dd className={data.agent_id_set ? 'text-emerald-700' : 'text-amber-700'}>{data.agent_id_set ? 'existe' : 'falta'}</dd>
          {agent && (<><dt className="text-stone-500">Id do agente</dt><dd className="text-deep-charcoal font-mono text-xs break-all" data-testid="test-agent-id">{agent.agent_id}</dd></>)}
        </dl>
      )}

      {agent && (
        <ul className="text-sm space-y-1">
          {(Object.keys(LABELS) as (keyof Checks)[]).map(key => (
            <li key={key} className={agent.checks[key] ? 'text-emerald-700' : 'text-red-700'}>
              {agent.checks[key] ? 'Certo' : 'Errado'}: {LABELS[key]}
            </li>
          ))}
        </ul>
      )}
    </GlassPanel>
  );
}

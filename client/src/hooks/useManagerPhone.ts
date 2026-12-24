import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authFetch } from '../services/api';
import { readSeatableWhatsApp } from '../lib/leadCode';

export interface ManagerPhone {
  phone_masked: string | null;
  verified: boolean;
  /** O pedido em aberto. O número atual continua valendo até o código chegar. */
  pending: { code: string; phone_masked: string; expires_at: string } | null;
}

export class ManagerPhoneError extends Error {
  constructor(readonly reason: 'taken' | 'limited' | 'failed', readonly minutes = 0) { super(reason); }
}

const KEY = ['manager-phone'];

async function call(body: { action: 'status' | 'cancel' } | { action: 'start'; phone: string }): Promise<ManagerPhone> {
  const res = await authFetch('/api/manager-whatsapp-verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (res.ok) return data;
  if (res.status === 409) throw new ManagerPhoneError('taken');
  if (res.status === 429) throw new ManagerPhoneError('limited', Math.max(1, Math.ceil((Number(data?.retryAfter) || 60) / 60)));
  throw new ManagerPhoneError('failed');
}

/** Com um pedido em aberto, pergunta a cada 3 segundos se o código chegou. */
export function useManagerPhone() {
  return useQuery({
    queryKey: KEY,
    queryFn: () => call({ action: 'status' }),
    refetchInterval: query => (query.state.data?.pending ? 3000 : false),
  });
}

export function useChangeManagerPhone() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { action: 'start'; phone: string } | { action: 'cancel' }) => {
      // Uma consulta que já saiu traria o estado de antes por cima da resposta.
      await queryClient.cancelQueries({ queryKey: KEY });
      return call(body);
    },
    onSuccess: data => queryClient.setQueryData(KEY, data),
  });
}

/** O número da Seatable que recebe o código. Null quando a Meta não responde. */
export function useSeatableNumber(enabled: boolean) {
  return useQuery({
    queryKey: ['seatable-whatsapp-number'],
    queryFn: ({ signal }) => readSeatableWhatsApp(signal),
    enabled,
    staleTime: 60 * 60 * 1000,
  }).data ?? null;
}

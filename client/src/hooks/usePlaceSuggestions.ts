import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Sugestões de restaurante enquanto o dono digita.
 *
 * Regras que custam dinheiro se forem quebradas:
 *  - Um id de sessão por busca, o mesmo nas sugestões e na ficha, e um novo
 *    depois de cada escolha. É o que faz o Google cobrar a busca inteira como
 *    uma sessão em vez de cobrar cada tecla.
 *  - A ficha só é pedida numa escolha explícita, nunca ao passar o mouse.
 *  - Pausa de 300 ms entre a tecla e o pedido, e nada com menos de 3 letras.
 */

const API_BASE = import.meta.env.VITE_API_BASE_URL || '';
const PAUSA_MS = 300;
const MIN_LETRAS = 3;

export interface PlaceSuggestion {
  place_id: string;
  name: string;
  detail: string;
}

function novaSessao(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`.padEnd(20, '0');
}

async function post<T>(body: unknown, signal?: AbortSignal): Promise<T | null> {
  const res = await fetch(`${API_BASE}/api/place-suggest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) return null;
  return (await res.json().catch(() => null)) as T | null;
}

export function usePlaceSuggestions<TPlace>(input: string, { enabled, lang }: { enabled: boolean; lang: string }) {
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const session = useRef<string>(novaSessao());
  const texto = input.trim();

  useEffect(() => {
    if (!enabled || texto.length < MIN_LETRAS) {
      setSuggestions([]);
      setLoading(false);
      return undefined;
    }
    // Uma resposta antiga nunca substitui a da tecla mais nova: o pedido
    // anterior é abortado quando o texto muda.
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const data = await post<{ suggestions?: PlaceSuggestion[] }>(
          { input: texto, session: session.current, lang },
          controller.signal,
        );
        if (!controller.signal.aborted) setSuggestions(data?.suggestions ?? []);
      } catch {
        // Sugestão é conforto, não caminho obrigatório: se falhar, o campo de
        // cidade e o botão Buscar continuam ali.
        if (!controller.signal.aborted) setSuggestions([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, PAUSA_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [texto, enabled, lang]);

  /** A ficha do lugar escolhido. Fecha a sessão; a próxima busca abre outra. */
  const pick = useCallback(async (placeId: string): Promise<TPlace | null> => {
    const fechada = session.current;
    session.current = novaSessao();
    setSuggestions([]);
    try {
      const data = await post<{ result?: TPlace }>({ place_id: placeId, session: fechada, lang });
      return data?.result ?? null;
    } catch {
      return null;
    }
  }, [lang]);

  return { suggestions, loading, pick };
}

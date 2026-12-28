/**
 * The words the server gave for a refused request.
 *
 * A request that fails arrives as an Axios error whose own message is
 * "Request failed with status code 400". The reason a host can act on
 * ("We are closed on Mondays") is in the response body. Returns that reason,
 * or the fallback when the server sent none (network down, a 500 page).
 */
export function serverErrorMessage(err: unknown, fallback: string): string {
  const data = (err as { response?: { data?: unknown } } | null)?.response?.data;
  if (data && typeof data === 'object') {
    const { error, message } = data as { error?: unknown; message?: unknown };
    for (const text of [error, message]) {
      if (typeof text === 'string' && text.trim()) return text.trim();
    }
  }
  return fallback;
}

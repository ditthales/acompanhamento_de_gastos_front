/** Um programa neste aparelho recebe a volta por aqui, sem HTTPS. */
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

export const isLocalHost = (host: string) => LOOPBACK.has(host);

/**
 * A URL de volta ao aplicativo, se for segura: `https:`, ou `http:` só para este aparelho. Com `host`,
 * tem de ser também o domínio que a tela mostrou. O resto (`javascript:`, `data:`…) dá `null`.
 */
export function safeReturnUrl(value: string, host?: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const allowed =
    url.protocol === 'https:' || (url.protocol === 'http:' && isLocalHost(url.hostname));
  if (!allowed || (host !== undefined && url.hostname !== host)) return null;
  return url.href;
}

/**
 * Arquivo de versão antiga (FE-104): depois de um deploy, quem está com o app aberto pede um chunk
 * que não existe mais. Recarregar busca o `index.html` novo e resolve.
 */
export const RELOAD_KEY = 'gastos:chunk-reload';
/** No máximo uma recarga automática neste intervalo: se não resolveu, repetir não ajuda. */
export const RELOAD_INTERVAL_MS = 30_000;

/** Mensagens do Chrome, do Firefox, do Safari e do Vite (CSS do chunk), nesta ordem. */
const CHUNK_ERROR =
  /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload css/i;

export function isChunkError(error: unknown): boolean {
  return error instanceof Error && CHUNK_ERROR.test(error.message);
}

/**
 * `false` se já recarregou há pouco ou se o `sessionStorage` está bloqueado: sem onde anotar a
 * hora, a recarga poderia não ter fim.
 */
export function canReload(): boolean {
  try {
    // Grava de verdade: há navegador que deixa ler, mas não gravar.
    sessionStorage.setItem(`${RELOAD_KEY}-test`, '1');
    sessionStorage.removeItem(`${RELOAD_KEY}-test`);
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    return Date.now() - last >= RELOAD_INTERVAL_MS;
  } catch {
    return false;
  }
}

/** Recarrega a página, uma vez por intervalo. */
export function reloadOnce(reload: () => void): void {
  if (!canReload()) return;
  sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  reload();
}

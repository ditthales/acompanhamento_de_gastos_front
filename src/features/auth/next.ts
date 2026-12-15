/**
 * Valida o `?next=` do login: só caminho interno (começa com `/`, não com `//` nem `/\`), para
 * não virar redirecionamento aberto (`/entrar?next=//site-malicioso`).
 */
export function safeNext(next: string | null | undefined): string | null {
  if (!next || !next.startsWith('/')) return null;
  if (next.startsWith('//') || next.startsWith('/\\')) return null;
  // Caracteres de controle (tab, quebra de linha) são ignorados pelo parser de URL do navegador.
  for (const char of next) {
    const code = char.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) return null;
  }
  return next;
}

/** `/entrar?next=<rota>` para voltar à rota depois do login. */
export function signInPath(next: string): string {
  return next === '/' ? '/entrar' : `/entrar?next=${encodeURIComponent(next)}`;
}

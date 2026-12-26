/**
 * Manda o navegador para fora do app, sem deixar esta tela no histórico. Num arquivo só dela porque o
 * jsdom não navega: os testes trocam o módulo.
 */
export function leaveApp(url: string): void {
  window.location.replace(url);
}

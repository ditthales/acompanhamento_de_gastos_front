/**
 * Ponto único por onde passam os erros que chegaram a uma tela de erro (FE-104). Por ora só vão ao
 * console; o FE-115 liga à API.
 */
export function reportError(error: unknown): void {
  console.error(error);
}

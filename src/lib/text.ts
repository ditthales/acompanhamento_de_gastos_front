/** Texto para busca: minúsculo, sem acentos e sem espaços nas pontas (`Água` → `agua`). */
export function normalizeSearch(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

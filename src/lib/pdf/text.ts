/** O que a fonte dos PDFs desenha: letras latinas e pontuação. Emoji viraria um quadrado vazio. */
const NOT_DRAWABLE = /[^\u0020-\u007e\u00a0-\u024f\u1e00-\u1eff\u2013\u2014\u2018-\u201d\u2026]/gu;

/** Texto que a pessoa escreveu, numa linha e só com o que a fonte desenha. Sem nada, `fallback`. */
export function clean(text: string, fallback: string): string {
  const drawable = text.normalize('NFC').replace(/\s+/g, ' ').replace(NOT_DRAWABLE, '');
  return drawable.replace(/ {2,}/g, ' ').trim() || fallback;
}

/** `Mãe e Bia` → `mae-e-bia`, para nomes de arquivo. */
export const slug = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

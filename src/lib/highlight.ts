/** Um pedaço do texto original, marcado ou não. */
export interface TextPart {
  text: string;
  match: boolean;
}

const fold = (char: string) => char.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Divide `text` nos trechos que batem com `query`, sem diferenciar maiúsculas nem acentos, como a
 * busca do servidor (`cafe` acha `Café`). As posições são as do texto original: o texto sem acento
 * guarda, para cada letra, de onde ela veio (`ß` e letras com acento solto têm tamanhos diferentes).
 */
export function highlight(text: string, query: string): TextPart[] {
  const needle = [...query.trim()].map(fold).join('');
  if (text === '') return [];
  if (needle === '') return [{ text, match: false }];

  let folded = '';
  /** Início, no original, da letra que gerou cada posição de `folded`. */
  const origin: number[] = [];
  let index = 0;
  for (const char of text) {
    const plain = fold(char);
    for (let i = 0; i < plain.length; i += 1) origin.push(index);
    folded += plain;
    index += char.length;
  }
  origin.push(text.length);

  const parts: TextPart[] = [];
  let last = 0;
  for (let at = folded.indexOf(needle); at !== -1;) {
    const start = origin[at]!;
    const end = origin[at + needle.length]!;
    if (start > last) parts.push({ text: text.slice(last, start), match: false });
    if (end > last) parts.push({ text: text.slice(Math.max(start, last), end), match: true });
    last = Math.max(last, end);
    at = folded.indexOf(needle, at + needle.length);
  }
  if (last < text.length) parts.push({ text: text.slice(last), match: false });
  return parts;
}

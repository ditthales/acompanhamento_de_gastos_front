import { evalMoneyExpression } from '@/lib/expression';

/** O que o Android manda ao compartilhar com o app (`share_target` do manifesto, FE-155). */
export interface SharedContent {
  title?: string | null;
  text?: string | null;
  url?: string | null;
}

export interface SharedTransaction {
  description: string;
  amount_cents: number | null;
  /** O texto inteiro, quando a descrição não o mostra todo ou há mais de um valor para conferir. */
  notes: string;
}

const MAX_DESCRIPTION = 140;
const MAX_NOTES = 1000;
/** Mais do que isto ninguém confere, e cada passo daqui em diante custaria à toa. */
const MAX_READ = 5000;

/** `R$ 1.234,56`, `R$45,90`, `R$ 45`. Sem `R$`, não é valor. */
const MONEY = /R\$\s*(\d{1,3}(?:\.\d{3})+|\d+)(,\d{1,2})?(?!\d|[.,]\d)/g;

/** Uma linha só, sem caracteres invisíveis. */
const oneLine = (text: string) => text.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
/** Corta sem partir um emoji ao meio. */
const cut = (text: string, max: number) => {
  if (text.length <= max) return text;
  let end = '';
  for (const char of text) {
    if (end.length + char.length > max) break;
    end += char;
  }
  return end.trim();
};

/** Um texto de outro app vira o começo de um lançamento. Nada é adivinhado: a pessoa confere e salva. */
export function parseShared({ title, text, url }: SharedContent): SharedTransaction {
  const main = oneLine((text || title || url || '').slice(0, MAX_READ));
  const link = oneLine(url ?? '');
  const extra = link && !main.includes(link) ? link : '';

  // Um "R$" que não dá para ler com certeza (`R$ 45.90`) vale como "não sei", e não como o seguinte.
  const [first, ...others] = [...main.matchAll(MONEY)];
  const readable = first && main.indexOf('R$') === first.index;
  const result = readable ? evalMoneyExpression(first[1]! + (first[2] ?? '')) : undefined;
  const amount = result?.ok && result.cents > 0 ? result.cents : null;

  const rest =
    amount === null || !first
      ? main
      : main.slice(0, first.index) + main.slice(first.index + first[0].length);
  const whole = oneLine(rest);
  const description = cut(whole, MAX_DESCRIPTION);
  const needsNotes = others.length > 0 || description !== whole || extra !== '';
  return {
    description,
    amount_cents: amount,
    notes: needsNotes ? cut([main, extra].filter(Boolean).join(' '), MAX_NOTES) : '',
  };
}

/** Pelo histórico do navegador, e não pela URL: o texto não fica no endereço nem vai para o servidor. */
export interface SharedState {
  shared: SharedTransaction;
}

export function sharedFrom(state: unknown): SharedTransaction | undefined {
  const shared = (state as Partial<SharedState> | null)?.shared;
  return shared && typeof shared.description === 'string' ? shared : undefined;
}

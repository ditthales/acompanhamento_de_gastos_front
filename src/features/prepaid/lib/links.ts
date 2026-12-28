export const NEW_PREPAID_DIALOG = 'novo-pre-pago';
export const EDIT_PREPAID_DIALOG = 'editar-pre-pago';

/** O que se faz com um cartão (FE-166), pelo nome que vai em `?dialog=`. */
export const PREPAID_ACTIONS = ['gastei', 'recarga', 'conferir-saldo'] as const;
export type PrepaidAction = (typeof PREPAID_ACTIONS)[number];

export const prepaidPath = (id: string) => `/pre-pagos/${encodeURIComponent(id)}`;

const PARAMS = ['dialog', 'card'];

/** Abre o formulário do cartão sobre a tela atual, mantendo os outros parâmetros da URL. */
export function prepaidFormParams(current: URLSearchParams, cardId?: string): URLSearchParams {
  const next = withoutPrepaidDialog(current);
  next.set('dialog', cardId ? EDIT_PREPAID_DIALOG : NEW_PREPAID_DIALOG);
  if (cardId) next.set('card', cardId);
  return next;
}

/** `?dialog=gastei&card=…` abre "Gastei", "Recarga" ou "Conferir saldo" de qualquer tela. */
export function prepaidActionParams(
  current: URLSearchParams,
  action: PrepaidAction,
  cardId: string,
): URLSearchParams {
  const next = withoutPrepaidDialog(current);
  next.set('dialog', action);
  next.set('card', cardId);
  return next;
}

/** A URL sem o diálogo do cartão, para fechar. */
export function withoutPrepaidDialog(current: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(current);
  for (const key of PARAMS) next.delete(key);
  return next;
}

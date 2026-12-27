export const NEW_PREPAID_DIALOG = 'novo-pre-pago';
export const EDIT_PREPAID_DIALOG = 'editar-pre-pago';

const PARAMS = ['dialog', 'card'];

/** Abre o formulário do cartão sobre a tela atual, mantendo os outros parâmetros da URL. */
export function prepaidFormParams(current: URLSearchParams, cardId?: string): URLSearchParams {
  const next = withoutPrepaidDialog(current);
  next.set('dialog', cardId ? EDIT_PREPAID_DIALOG : NEW_PREPAID_DIALOG);
  if (cardId) next.set('card', cardId);
  return next;
}

/** A URL sem o diálogo do cartão, para fechar. */
export function withoutPrepaidDialog(current: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(current);
  for (const key of PARAMS) next.delete(key);
  return next;
}

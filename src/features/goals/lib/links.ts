export const NEW_GOAL_DIALOG = 'nova-reserva';
export const EDIT_GOAL_DIALOG = 'editar-reserva';

export const goalPath = (id: string) => `/reservas/${encodeURIComponent(id)}`;

/** Abre o formulário da reserva sobre a tela atual, mantendo os outros parâmetros da URL. */
export function goalFormParams(current: URLSearchParams, goalId?: string): URLSearchParams {
  const next = new URLSearchParams(current);
  next.set('dialog', goalId ? EDIT_GOAL_DIALOG : NEW_GOAL_DIALOG);
  if (goalId) next.set('goal', goalId);
  else next.delete('goal');
  return next;
}

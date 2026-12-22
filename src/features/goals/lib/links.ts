import type { MovementKind } from '../schemas';

export const NEW_GOAL_DIALOG = 'nova-reserva';
export const EDIT_GOAL_DIALOG = 'editar-reserva';

export const goalPath = (id: string) => `/reservas/${encodeURIComponent(id)}`;

const PARAMS = ['dialog', 'goal', 'tipo', 'cycle'];

/** Abre o formulário da reserva sobre a tela atual, mantendo os outros parâmetros da URL. */
export function goalFormParams(current: URLSearchParams, goalId?: string): URLSearchParams {
  const next = withoutGoalDialog(current);
  next.set('dialog', goalId ? EDIT_GOAL_DIALOG : NEW_GOAL_DIALOG);
  if (goalId) next.set('goal', goalId);
  return next;
}

/** A URL sem o diálogo da reserva, para fechar. */
export function withoutGoalDialog(current: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(current);
  for (const key of PARAMS) next.delete(key);
  return next;
}

/** `?dialog=reserva&goal=…&tipo=retirada` abre "Aportar" ou "Retirar" de qualquer tela (FE-094). */
export const MOVEMENT_DIALOG = 'reserva';

export interface MovementTarget {
  goalId: string;
  kind: MovementKind;
  /** Ciclo em que o movimento conta. Sem ele, o que contém a data. */
  cycleId?: string;
}

export function movementDialogParams(
  current: URLSearchParams,
  { goalId, kind, cycleId }: MovementTarget,
): URLSearchParams {
  const next = withoutGoalDialog(current);
  next.set('dialog', MOVEMENT_DIALOG);
  next.set('goal', goalId);
  next.set('tipo', kind === 'withdrawal' ? 'retirada' : 'aporte');
  if (cycleId) next.set('cycle', cycleId);
  return next;
}

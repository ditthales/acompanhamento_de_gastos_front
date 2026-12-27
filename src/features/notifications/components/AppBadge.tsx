import { useAppBadge } from '../hooks/useAppBadge';

/** O número no ícone do app (FE-159), em um componente só para não redesenhar as telas com ele. */
export function AppBadge() {
  useAppBadge();
  return null;
}

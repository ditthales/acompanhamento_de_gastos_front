import { Badge } from '@mantine/core';
import { t } from '@/i18n/pt-BR';
import type { CycleBadgeKind } from '@/lib/cycles';

const COLORS: Record<CycleBadgeKind, string> = {
  current: 'teal',
  planned: 'blue',
  reopened: 'orange',
  closed: 'gray',
};

/** Selo de status do ciclo: Atual, Planejado, Reaberto ou Fechado (regra em `cycleBadge`). */
export function CycleBadge({ kind }: { kind: CycleBadgeKind }) {
  return (
    <Badge color={COLORS[kind]} variant="light" size="sm" style={{ flexShrink: 0 }}>
      {t(`cycles.badge.${kind}`)}
    </Badge>
  );
}

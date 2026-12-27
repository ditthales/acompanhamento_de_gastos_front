import { IconCalendarDue, IconChevronRight } from '@tabler/icons-react';
import { Link } from 'react-router';
import { useSession } from '@/features/auth/session';
import { useCycle } from '@/features/cycles/api';
import { t } from '@/i18n/pt-BR';
import { useDueEverywhere } from '../hooks/useDueItems';
import classes from './DueNotice.module.css';

const countText = (count: number) =>
  count === 1 ? t('dashboard.due.one') : t('dashboard.due.many', { count });

function DueLink({ to, count, place }: { to: string; count: number; place?: string }) {
  const text = countText(count);
  return (
    <li>
      <Link to={to} className={classes.link}>
        <IconCalendarDue size={20} stroke={1.6} aria-hidden="true" className={classes.icon} />
        <span className={classes.text}>
          {place ? t('dashboard.due.elsewhere', { text, place }) : text}
        </span>
        <IconChevronRight size={18} stroke={1.6} aria-hidden="true" className={classes.chevron} />
      </Link>
    </li>
  );
}

function OtherCycle({ cycleId, count }: { cycleId: string; count: number }) {
  const cycle = useCycle(cycleId).data;
  if (!cycle) return null;
  return (
    <DueLink
      to={`/ciclos/${encodeURIComponent(cycleId)}?vencidas=1`}
      count={count}
      place={cycle.label}
    />
  );
}

/**
 * De onde vem o número no ícone (FE-159): uma linha para este ciclo, que leva ao checklist filtrado, e
 * outras para o que está em outro ciclo ou em outro espaço. A soma das linhas é o número.
 */
export function DueNotice({ cycleId }: { cycleId: string }) {
  const { workspaceId } = useSession();
  const everywhere = useDueEverywhere();
  const rows = everywhere.flatMap(({ workspace, due }) => {
    const byCycle = new Map<string, number>();
    for (const item of due?.items ?? []) {
      if (item.due_date <= due!.today) {
        byCycle.set(item.cycle_id, (byCycle.get(item.cycle_id) ?? 0) + 1);
      }
    }
    if (workspace.id === workspaceId) {
      const here = byCycle.get(cycleId) ?? 0;
      byCycle.delete(cycleId);
      return [
        ...(here > 0 ? [<DueLink key="here" to="?vencidas=1" count={here} />] : []),
        ...[...byCycle].map(([id, count]) => <OtherCycle key={id} cycleId={id} count={count} />),
      ];
    }
    const [first] = byCycle.keys();
    if (!first) return [];
    const count = [...byCycle.values()].reduce((sum, n) => sum + n, 0);
    // O painel do outro espaço diz em que ciclos elas estão.
    const to = `/ciclos/${encodeURIComponent(first)}?espaco=${encodeURIComponent(workspace.id)}`;
    return [<DueLink key={workspace.id} to={to} count={count} place={workspace.name} />];
  });
  if (rows.length === 0) return null;
  return (
    <ul className={classes.list} aria-label={t('dashboard.due.label')}>
      {rows}
    </ul>
  );
}

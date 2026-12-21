import { ActionIcon, Anchor, Badge, Group, Text, Tooltip } from '@mantine/core';
import { IconArchive, IconPencil, IconRestore } from '@tabler/icons-react';
import type { CSSProperties } from 'react';
import { Link } from 'react-router';
import { t } from '@/i18n/pt-BR';
import { absMoney, balanceDirection } from '../balance';
import type { Person } from '../types';
import classes from './PersonList.module.css';

export interface PersonListProps {
  /** Pessoas a mostrar (já filtradas pela busca e pelo "Mostrar arquivados"), "eu" primeiro. */
  people: Person[];
  canEdit: boolean;
  /** Pessoa sendo verificada para arquivar (`dry_run` em andamento). */
  checkingId: string | null;
  /** Pessoa sendo restaurada. */
  restoringId: string | null;
  /** Erro de restaurar, mostrado no próprio item (ex.: `409 DUPLICATE_NAME`). */
  restoreErrors: Record<string, string>;
  onEdit: (person: Person) => void;
  onArchive: (person: Person) => void;
  onRestore: (person: Person) => void;
}

/** Iniciais para o monograma: "Parceira" → "P", "Tia Rosa" → "TR". */
function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0] ?? '', words[words.length - 1] ?? ''] : words;
  return letters
    .map((w) => Array.from(w)[0] ?? '')
    .join('')
    .toUpperCase();
}

/**
 * Lista de pessoas (FE-022). Cada linha tem o saldo total à direita, como uma coluna de extrato:
 * quem te deve em verde, a quem você deve em vermelho. A barra sob o valor compara os saldos
 * entre si (o maior enche a barra), para ver de relance quem concentra a dívida. O nome abre o
 * extrato (FE-070), menos em "Você".
 */
export function PersonList({
  people,
  canEdit,
  checkingId,
  restoringId,
  restoreErrors,
  onEdit,
  onArchive,
  onRestore,
}: PersonListProps) {
  const largest = Math.max(
    1,
    ...people.filter((p) => !p.is_self).map((p) => Math.abs(p.balance_cents ?? 0)),
  );

  return (
    <ul className={classes.list} aria-label={t('people.listLabel')}>
      {people.map((person) => {
        const archived = person.archived_at !== null;
        const cents = person.balance_cents ?? 0;
        const direction = balanceDirection(cents);
        const restoreError = restoreErrors[person.id];
        const share = Math.abs(cents) / largest;
        return (
          <li
            key={person.id}
            className={classes.row}
            data-self={person.is_self || undefined}
            data-archived={archived || undefined}
          >
            <span className={classes.monogram} aria-hidden="true">
              {initials(person.name)}
            </span>
            <div className={classes.body}>
              <Group gap={8} wrap="nowrap">
                {person.is_self ? (
                  <Text fw={600} truncate>
                    {person.name}
                  </Text>
                ) : (
                  <Anchor
                    component={Link}
                    to={`/pessoas/${encodeURIComponent(person.id)}`}
                    fw={600}
                    truncate
                    c="inherit"
                    underline="always"
                    className={classes.name}
                  >
                    {person.name}
                  </Anchor>
                )}
                {person.is_self && (
                  <Badge size="sm" variant="light" radius="sm" tt="none">
                    {t('people.you')}
                  </Badge>
                )}
                {archived && (
                  <Badge size="sm" variant="light" color="gray" radius="sm" tt="none">
                    {t('registry.archived')}
                  </Badge>
                )}
              </Group>
              {person.is_self ? (
                <Text size="sm" c="dimmed">
                  {t('people.youHint')}
                </Text>
              ) : (
                person.notes && (
                  <Text size="sm" c="dimmed" lineClamp={1}>
                    {person.notes}
                  </Text>
                )
              )}
              {restoreError && (
                <Text size="sm" c="red.8" role="alert">
                  {restoreError}
                </Text>
              )}
            </div>

            {!person.is_self && (
              <div
                className={classes.balance}
                data-direction={direction}
                style={{ '--share': share } as CSSProperties}
              >
                <span className={classes.balanceLabel}>{t(`people.balance.${direction}`)}</span>
                {direction !== 'settled' && (
                  <span className={classes.amount}>{absMoney(cents)}</span>
                )}
                <span className={classes.bar} aria-hidden="true" />
              </div>
            )}

            {canEdit && (
              <Group gap={2} wrap="nowrap" className={classes.actions}>
                {!archived && (
                  <Tooltip label={t('registry.edit', { name: person.name })}>
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      aria-label={t('registry.edit', { name: person.name })}
                      onClick={() => onEdit(person)}
                    >
                      <IconPencil size={18} aria-hidden="true" />
                    </ActionIcon>
                  </Tooltip>
                )}
                {!person.is_self && !archived && (
                  <Tooltip label={t('registry.archive')}>
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      aria-label={t('registry.archiveItem', { name: person.name })}
                      loading={checkingId === person.id}
                      onClick={() => onArchive(person)}
                    >
                      <IconArchive size={18} aria-hidden="true" />
                    </ActionIcon>
                  </Tooltip>
                )}
                {archived && (
                  <Tooltip label={t('registry.restore')}>
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      aria-label={t('registry.restoreItem', { name: person.name })}
                      loading={restoringId === person.id}
                      onClick={() => onRestore(person)}
                    >
                      <IconRestore size={18} aria-hidden="true" />
                    </ActionIcon>
                  </Tooltip>
                )}
              </Group>
            )}
          </li>
        );
      })}
    </ul>
  );
}

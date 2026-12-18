import { ActionIcon, Badge, Group, Text, Tooltip } from '@mantine/core';
import { IconPencil } from '@tabler/icons-react';
import { ArchiveAction } from '@/components/registry/ArchiveAction';
import { t } from '@/i18n/pt-BR';
import { percent } from '@/lib/money';
import type { SplitRule } from '../types';
import classes from './RuleList.module.css';
import { SplitRibbon } from './SplitRibbon';

export interface RuleListProps {
  rules: SplitRule[];
  canEdit: boolean;
  onEdit: (rule: SplitRule) => void;
  onArchive: (rule: SplitRule) => Promise<unknown>;
  onRestore: (rule: SplitRule) => Promise<unknown>;
}

/**
 * Lista de regras (FE-023): nome, método e a fita com a % de cada participante, lida do `ratio`
 * do servidor (BE-040). Rendas de 9.000 e 6.000 aparecem como 60% e 40%.
 */
export function RuleList({ rules, canEdit, onEdit, onArchive, onRestore }: RuleListProps) {
  return (
    <ul className={classes.list} aria-label={t('splitRules.listLabel')}>
      {rules.map((rule) => {
        const archived = rule.archived_at !== null;
        return (
          <li key={rule.id} className={classes.row} data-archived={archived || undefined}>
            <div className={classes.body}>
              <Group gap={8} wrap="nowrap" align="baseline">
                <Text fw={600} truncate>
                  {rule.name}
                </Text>
                {archived && (
                  <Badge size="sm" variant="light" color="gray" radius="sm" tt="none">
                    {t('registry.archived')}
                  </Badge>
                )}
              </Group>
              <Text size="xs" c="dimmed" mb={8}>
                {t(`splitRules.methods.${rule.method}`)}
              </Text>
              <SplitRibbon
                label={t('splitRules.ribbonLabel', { name: rule.name })}
                parts={rule.participants.map((p) => ({
                  id: p.person_id,
                  name: p.person_name,
                  isSelf: p.is_self,
                  ratio: p.ratio,
                  value: percent(p.ratio),
                }))}
              />
            </div>
            {canEdit && (
              <Group gap={2} wrap="nowrap" className={classes.actions}>
                {!archived && (
                  <Tooltip label={t('registry.edit', { name: rule.name })}>
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      aria-label={t('registry.edit', { name: rule.name })}
                      onClick={() => onEdit(rule)}
                    >
                      <IconPencil size={18} aria-hidden="true" />
                    </ActionIcon>
                  </Tooltip>
                )}
                <ArchiveAction
                  name={rule.name}
                  archived={archived}
                  onArchive={() => onArchive(rule)}
                  onRestore={() => onRestore(rule)}
                  message={t('splitRules.archiveBody')}
                />
              </Group>
            )}
          </li>
        );
      })}
    </ul>
  );
}

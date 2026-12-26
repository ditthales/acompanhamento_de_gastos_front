import { Button } from '@mantine/core';
import { useState } from 'react';
import { errorMessage } from '@/api/errors';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { toast } from '@/components/Toast';
import { useSession } from '@/features/auth/session';
import { t } from '@/i18n/pt-BR';
import { useRevokeAgentGrant } from '../api';
import { createdOn, expiry, lastUse, type GrantDate } from '../lib/grant-dates';
import type { AgentGrant } from '../types';
import classes from './Agents.module.css';

const Fact = ({ text, highlight }: GrantDate) => (
  <li data-highlight={highlight || undefined}>{text}</li>
);

/** Quem lê o espaço, com prazo e último uso à vista, e o botão de revogar. */
export function GrantList({ grants }: { grants: readonly AgentGrant[] }) {
  const { user } = useSession();
  const revoke = useRevokeAgentGrant();
  const [target, setTarget] = useState<AgentGrant | null>(null);
  const [opened, setOpened] = useState(false);

  const confirm = async () => {
    if (!target) return;
    try {
      await revoke.mutateAsync(target.id);
      toast.success(t('agents.revoke.done', { name: target.name }));
    } catch (error) {
      toast.error(errorMessage(error));
    }
    setOpened(false);
  };

  return (
    <>
      <ul className={classes.grants} aria-labelledby="grants-title">
        {grants.map((grant) => (
          <li key={grant.id} className={classes.grant}>
            <div>
              <h3 className={classes.grantName}>{grant.name}</h3>
              <ul className={classes.facts}>
                {/* O dono do espaço vê também os acessos dos outros. */}
                {grant.user_id !== user?.id && (
                  <li>{t('agents.list.by', { name: grant.user_name })}</li>
                )}
                <Fact {...lastUse(grant.last_used_at, user?.timezone)} />
                <Fact {...expiry(grant, user?.timezone)} />
                <li>{t(`agents.list.${grant.kind}`)}</li>
                <li>
                  {t('agents.list.created', { date: createdOn(grant.created_at, user?.timezone) })}
                </li>
              </ul>
            </div>
            <Button
              variant="outline"
              color="red"
              size="xs"
              flex="none"
              aria-label={t('agents.revoke.label', { name: grant.name })}
              onClick={() => {
                setTarget(grant);
                setOpened(true);
              }}
            >
              {t('agents.revoke.action')}
            </Button>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        opened={opened}
        title={t('agents.revoke.title', { name: target?.name ?? '' })}
        message={t('agents.revoke.message')}
        confirmLabel={t('agents.revoke.action')}
        loading={revoke.isPending}
        onCancel={() => setOpened(false)}
        onConfirm={() => void confirm()}
      />
    </>
  );
}

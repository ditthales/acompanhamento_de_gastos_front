import { Button } from '@mantine/core';
import { useState } from 'react';
import { errorMessage } from '@/api/errors';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { toast } from '@/components/Toast';
import { useSession } from '@/features/auth/session';
import { t } from '@/i18n/pt-BR';
import { formatDate, todayIn } from '@/lib/dates';
import { useCancelInvitation, useInvite } from '../api';
import type { Invitation } from '../types';
import classes from './Members.module.css';

/** Convites sem resposta, com a validade, para reenviar ou cancelar (FE-141). */
export function InvitationList({ invitations }: { invitations: readonly Invitation[] }) {
  const timeZone = useSession().user?.timezone;
  const resend = useInvite();
  const cancel = useCancelInvitation();
  const [target, setTarget] = useState<Invitation | null>(null);
  const [opened, setOpened] = useState(false);
  const day = (stamp: string) => formatDate(todayIn(timeZone, new Date(stamp)));

  const onResend = ({ email, access, person }: Invitation) =>
    resend.mutate(
      { email, access, person_id: person?.id ?? null },
      {
        onSuccess: () => toast.success(t('members.invitations.resent', { email })),
        onError: (error) => toast.error(errorMessage(error)),
      },
    );

  const onCancel = () => {
    if (!target) return;
    cancel.mutate(target.id, {
      onSuccess: () => toast.success(t('members.invitations.cancelled')),
      onError: (error) => toast.error(errorMessage(error)),
      onSettled: () => setOpened(false),
    });
  };

  return (
    <>
      <ul className={classes.list} aria-labelledby="invitations-title">
        {invitations.map((invitation) => {
          const { id, email, access, person, expires_at, expired } = invitation;
          return (
            <li key={id} className={`${classes.row} ${classes.plain}`} aria-label={email}>
              <div>
                <h3 className={classes.name}>{email}</h3>
                <ul className={classes.facts}>
                  <li>{t(`members.access.${access}`)}</li>
                  {person && <li>{t('members.invitations.forPerson', { person: person.name })}</li>}
                  <li data-highlight={expired || undefined}>
                    {t(expired ? 'members.invitations.expired' : 'members.invitations.until', {
                      date: day(expires_at),
                    })}
                  </li>
                </ul>
              </div>
              <div className={classes.actions}>
                <Button
                  variant="default"
                  size="xs"
                  aria-label={t('members.invitations.resendLabel', { email })}
                  loading={resend.isPending && resend.variables.email === email}
                  disabled={resend.isPending}
                  onClick={() => onResend(invitation)}
                >
                  {t('members.invitations.resend')}
                </Button>
                <Button
                  variant="outline"
                  color="red"
                  size="xs"
                  aria-label={t('members.invitations.cancelLabel', { email })}
                  onClick={() => {
                    setTarget(invitation);
                    setOpened(true);
                  }}
                >
                  {t('members.invitations.cancel')}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      <ConfirmDialog
        opened={opened}
        title={t('members.invitations.cancelTitle', { email: target?.email ?? '' })}
        message={t('members.invitations.cancelMessage')}
        confirmLabel={t('members.invitations.cancel')}
        cancelLabel={t('members.invitations.keep')}
        loading={cancel.isPending}
        onConfirm={onCancel}
        onCancel={() => setOpened(false)}
      />
    </>
  );
}

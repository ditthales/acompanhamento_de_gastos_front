import { Avatar, Button, Select, Text } from '@mantine/core';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { errorMessage } from '@/api/errors';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { toast } from '@/components/Toast';
import { useSession } from '@/features/auth/session';
import type { Role } from '@/features/auth/types';
import { switchPath } from '@/features/workspace/switch';
import { t } from '@/i18n/pt-BR';
import { formatDate, todayIn } from '@/lib/dates';
import { useChangeRole, useLeaveWorkspace, useRemoveMember } from '../api';
import type { Guest, Member, MemberList as Members } from '../types';
import classes from './Members.module.css';

const ROLES = ['owner', 'editor', 'viewer'] as const;

/** O que espera confirmação. */
type Asked =
  | { action: 'makeOwner' | 'remove'; userId: string; name: string; guest?: boolean }
  | { action: 'demoteSelf'; role: Role }
  | { action: 'leave' };

/**
 * Quem tem acesso (FE-141). O dono muda e remove; os outros só veem, e podem sair. `locked`: espaço
 * arquivado ou conta de demonstração, em que nada disso muda.
 */
export function MemberList({
  members,
  workspaceName,
  isOwner,
  locked,
}: {
  members: Members;
  workspaceName: string;
  isOwner: boolean;
  locked: boolean;
}) {
  const { user } = useSession();
  const navigate = useNavigate();
  const changeRole = useChangeRole();
  const remove = useRemoveMember();
  const leave = useLeaveWorkspace();
  const [asked, setAsked] = useState<Asked | null>(null);
  // O texto fica enquanto o diálogo se fecha.
  const [shown, setShown] = useState<Asked | null>(null);
  if (asked && asked !== shown) setShown(asked);

  const manage = isOwner && !locked;
  const isLastOwner =
    members.items.filter((m) => m.role === 'owner').length === 1 &&
    members.items.some((m) => m.role === 'owner' && m.user_id === user?.id);

  const applyRole = (userId: string, name: string, role: Role) =>
    changeRole.mutate(
      { userId, role },
      {
        onSuccess: () =>
          toast.success(t('members.roleChanged', { name, role: t(`members.access.${role}`) })),
        onError: (error) => toast.error(errorMessage(error)),
        onSettled: () => setAsked(null),
      },
    );

  const pickRole = (member: Member, role: Role) => {
    if (role === member.role) return;
    if (role === 'owner') {
      setAsked({ action: 'makeOwner', userId: member.user_id, name: member.name });
    } else if (member.user_id === user?.id) setAsked({ action: 'demoteSelf', role });
    else applyRole(member.user_id, member.name, role);
  };

  const confirm = () => {
    if (!asked) return;
    if (asked.action === 'makeOwner') applyRole(asked.userId, asked.name, 'owner');
    if (asked.action === 'demoteSelf' && user) applyRole(user.id, user.display_name, asked.role);
    if (asked.action === 'remove') {
      remove.mutate(asked.userId, {
        onSuccess: () => toast.success(t('members.remove.done', { name: asked.name })),
        onError: (error) => toast.error(errorMessage(error)),
        onSettled: () => setAsked(null),
      });
    }
    if (asked.action === 'leave') {
      leave.mutate(undefined, {
        onSuccess: (fallback) => {
          toast.success(t('members.leave.done', { name: workspaceName }));
          void navigate(fallback ? switchPath(fallback.id) : '/', { replace: true });
        },
        onError: (error) => {
          setAsked(null);
          toast.error(errorMessage(error));
        },
      });
    }
  };

  return (
    <>
      <ul className={classes.list} aria-labelledby="members-title">
        {members.items.map((member) => {
          const isMe = member.user_id === user?.id;
          const pinned = isMe && isLastOwner;
          return (
            <Row
              key={member.user_id}
              entry={member}
              isMe={isMe}
              note={
                pinned &&
                manage && (
                  <Text size="sm" c="dimmed" id="last-owner" className={classes.note}>
                    {t('members.lastOwner')}
                  </Text>
                )
              }
            >
              {manage ? (
                <Select
                  aria-label={t('members.accessOf', { name: member.name })}
                  data={ROLES.map((role) => ({ value: role, label: t(`members.access.${role}`) }))}
                  value={member.role}
                  onChange={(value) => {
                    const role = ROLES.find((r) => r === value);
                    if (role) pickRole(member, role);
                  }}
                  allowDeselect={false}
                  disabled={pinned || changeRole.isPending}
                  aria-describedby={pinned ? 'last-owner' : undefined}
                  w={150}
                />
              ) : (
                <Text size="sm">{t(`members.access.${member.role}`)}</Text>
              )}
              {isMe
                ? !locked &&
                  !pinned && (
                    <Button
                      variant="default"
                      size="xs"
                      onClick={() => setAsked({ action: 'leave' })}
                    >
                      {t('members.leave.action')}
                    </Button>
                  )
                : manage && (
                    <RemoveButton
                      name={member.name}
                      onClick={() =>
                        setAsked({ action: 'remove', userId: member.user_id, name: member.name })
                      }
                    />
                  )}
            </Row>
          );
        })}
        {members.guests.map((guest) => (
          <Row key={guest.user_id} entry={guest}>
            <Text size="sm">{t('members.access.person')}</Text>
            {manage && (
              <RemoveButton
                name={guest.name}
                onClick={() =>
                  setAsked({
                    action: 'remove',
                    userId: guest.user_id,
                    name: guest.name,
                    guest: true,
                  })
                }
              />
            )}
          </Row>
        ))}
      </ul>
      <ConfirmDialog
        opened={asked !== null}
        {...confirmText(shown, workspaceName)}
        danger={shown?.action !== 'makeOwner'}
        loading={changeRole.isPending || remove.isPending || leave.isPending}
        onConfirm={confirm}
        onCancel={() => setAsked(null)}
      />
    </>
  );
}

function confirmText(asked: Asked | null, workspaceName: string) {
  switch (asked?.action) {
    case 'makeOwner':
      return {
        title: t('members.makeOwner.title', { name: asked.name }),
        message: t('members.makeOwner.message', { name: asked.name }),
        confirmLabel: t('members.makeOwner.confirm'),
      };
    case 'demoteSelf':
      return {
        title: t('members.demoteSelf.title'),
        message: t('members.demoteSelf.message'),
        confirmLabel: t('members.demoteSelf.confirm'),
      };
    case 'remove':
      return {
        title: t('members.remove.title', { name: asked.name }),
        message: t(asked.guest ? 'members.remove.guest' : 'members.remove.member', {
          name: asked.name,
        }),
        confirmLabel: t('members.remove.action'),
      };
    default:
      return {
        title: t('members.leave.title', { name: workspaceName }),
        message: t('members.leave.message'),
        confirmLabel: t('members.leave.action'),
      };
  }
}

function RemoveButton({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <Button
      variant="outline"
      color="red"
      size="xs"
      aria-label={t('members.remove.label', { name })}
      onClick={onClick}
    >
      {t('members.remove.action')}
    </Button>
  );
}

/** Uma pessoa: quem é à esquerda, o acesso e o que dá para fazer à direita. */
function Row({
  entry,
  isMe = false,
  note,
  children,
}: {
  entry: Member | Guest;
  isMe?: boolean;
  /** Por que algo não pode mudar, embaixo da linha. */
  note?: ReactNode;
  children: ReactNode;
}) {
  const timeZone = useSession().user?.timezone;
  const joined = 'joined_at' in entry ? entry.joined_at : null;
  return (
    <li className={classes.row} aria-label={entry.name}>
      <Avatar name={entry.name} color="initials" size={36} aria-hidden="true" />
      <div>
        <h3 className={classes.name}>
          {isMe ? t('members.you', { name: entry.name }) : entry.name}
        </h3>
        <ul className={classes.facts}>
          {entry.email && <li>{entry.email}</li>}
          {entry.person && (
            <li>
              {t(joined ? 'members.linked' : 'members.guestLinked', { person: entry.person.name })}
            </li>
          )}
          {joined && (
            <li>{t('members.since', { date: formatDate(todayIn(timeZone, new Date(joined))) })}</li>
          )}
        </ul>
      </div>
      <div className={classes.actions}>{children}</div>
      {note}
    </li>
  );
}

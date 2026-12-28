import { Anchor, Button, Skeleton, Stack, Switch, Text, Title } from '@mantine/core';
import { useId } from 'react';
import { Link } from 'react-router';
import { errorMessage } from '@/api/errors';
import { t } from '@/i18n/pt-BR';
import { useCardShares, useChangeShare } from '../hooks/useCardShares';
import type { PrepaidCard, PrepaidCardShare } from '../types';
import classes from './Prepaid.module.css';

/**
 * "Quem vê" (FE-167): só o dono do espaço chega aqui. Cada pessoa ligada a uma conta tem duas chaves, as
 * duas desligadas no começo; a dos lançamentos só existe com a do saldo ligada.
 */
export function CardSharing({ card }: { card: PrepaidCard }) {
  const query = useCardShares(card.id);
  const { change } = useChangeShare(card);
  const titleId = useId();

  let content;
  if (query.data) {
    content = (
      <>
        {!query.data.some((s) => s.shared) && (
          <Text size="sm" c="dimmed">
            {t('prepaid.sharing.nobody')}
          </Text>
        )}
        {query.data.length > 0 && (
          <ul className={classes.people} aria-labelledby={titleId}>
            {query.data.map((share) => (
              <Person key={share.person_id} share={share} card={card.name} onChange={change} />
            ))}
          </ul>
        )}
        <Text size="sm" c="dimmed">
          {t('prepaid.sharing.inviteHint')}{' '}
          <Anchor component={Link} to="/configuracoes/membros" inherit>
            {t('prepaid.sharing.invite')}
          </Anchor>
        </Text>
      </>
    );
  } else if (query.isLoadingError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert" size="sm">
          {t('prepaid.sharing.loadError')} {errorMessage(query.error)}
        </Text>
        <Button variant="default" size="xs" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else {
    content = <Skeleton height={60} role="status" aria-label={t('app.loading')} />;
  }

  return (
    <Stack component="section" gap="sm" aria-labelledby={titleId}>
      <Title order={2} size="h4" id={titleId}>
        {t('prepaid.sharing.title')}
      </Title>
      {content}
    </Stack>
  );
}

function Person({
  share,
  card,
  onChange,
}: {
  share: PrepaidCardShare;
  card: string;
  onChange: (before: PrepaidCardShare, next: PrepaidCardShare) => void;
}) {
  const { name, shared, show_movements } = share;
  return (
    <li className={classes.person}>
      <span className={classes.personName}>{name}</span>
      <Stack gap="sm">
        <Switch
          label={t('prepaid.sharing.balance')}
          aria-label={t('prepaid.sharing.balanceFor', { name, card })}
          checked={shared}
          onChange={(event) =>
            // Tirar o saldo tira os lançamentos: ao voltar, eles começam desligados.
            onChange(share, {
              ...share,
              shared: event.currentTarget.checked,
              show_movements: false,
            })
          }
        />
        {shared && (
          <Switch
            label={t('prepaid.sharing.movements')}
            description={t('prepaid.sharing.movementsHint')}
            aria-label={t('prepaid.sharing.movementsFor', { name, card })}
            checked={show_movements}
            onChange={(event) =>
              onChange(share, { ...share, show_movements: event.currentTarget.checked })
            }
          />
        )}
      </Stack>
    </li>
  );
}

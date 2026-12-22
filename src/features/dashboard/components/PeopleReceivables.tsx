import { Button, Skeleton, Stack, Text, Title } from '@mantine/core';
import { useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { useCan } from '@/features/auth/guards';
import { usePeopleList } from '@/features/people/hooks/usePeople';
import { settlementDialogParams } from '@/features/settlements/components/SettlementDialog';
import { t } from '@/i18n/pt-BR';
import { useCyclePeopleBalances } from '../hooks/useCyclePeopleBalances';
import classes from './PeopleReceivables.module.css';
import { PersonReceivableCard } from './PersonReceivableCard';

/**
 * A receber por pessoa (FE-043), os blocos "Receitas Laise" e "Mãe" da planilha: um cartão por
 * pessoa com movimento no ciclo ou saldo anterior, na ordem do servidor. Sem ninguém, a seção não
 * aparece.
 */
export function PeopleReceivables({ cycleId, readOnly }: { cycleId: string; readOnly: boolean }) {
  const [, setParams] = useSearchParams();
  const balances = useCyclePeopleBalances(cycleId);
  const people = usePeopleList().data;
  const canEdit = useCan('editor');

  if (balances.data?.length === 0) return null;

  const isArchived = (id: string) => {
    const person = people?.find((p) => p.id === id);
    return person !== undefined && person.archived_at !== null;
  };

  let content;
  if (balances.data) {
    content = (
      <ul className={classes.grid} aria-labelledby="people-title">
        {balances.data.map((person) => (
          <PersonReceivableCard
            key={person.person_id}
            person={person}
            archived={isArchived(person.person_id)}
            readOnly={readOnly}
            onSettle={
              canEdit
                ? () =>
                    setParams((current) =>
                      settlementDialogParams(current, {
                        personId: person.person_id,
                        cycleId,
                        ...(person.balance_cents < 0 && {
                          direction: 'paid',
                          amountCents: -person.balance_cents,
                        }),
                      }),
                    )
                : undefined
            }
          />
        ))}
      </ul>
    );
  } else if (balances.isError) {
    content = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('dashboard.people.loadError')} {errorMessage(balances.error)}
        </Text>
        <Button variant="default" onClick={() => void balances.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else {
    content = (
      <div className={classes.grid} role="status" aria-label={t('app.loading')}>
        <Skeleton height={168} />
        <Skeleton height={168} />
      </div>
    );
  }

  return (
    <section aria-labelledby="people-title">
      <Title order={2} size="h4" id="people-title" mb="sm">
        {t('dashboard.people.title')}
      </Title>
      {content}
    </section>
  );
}

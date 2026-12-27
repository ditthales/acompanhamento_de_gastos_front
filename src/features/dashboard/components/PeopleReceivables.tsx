import { Button, Skeleton, Stack, Text, Title } from '@mantine/core';
import { useSearchParams } from 'react-router';
import { errorMessage } from '@/api/errors';
import { toast } from '@/components/Toast';
import { useCan } from '@/features/auth/guards';
import { usePeopleList } from '@/features/people/hooks/usePeople';
import { agreementDialogParams } from '@/features/settlements/components/AgreementDialog';
import { settlementDialogParams } from '@/features/settlements/components/SettlementDialog';
import { useAgreement } from '@/features/settlements/hooks/useAgreement';
import { expectedCents } from '@/features/settlements/lib/agreement';
import { t } from '@/i18n/pt-BR';
import { useCyclePeopleBalances, type CyclePersonBalance } from '../hooks/useCyclePeopleBalances';
import classes from './PeopleReceivables.module.css';
import { PersonReceivableCard } from './PersonReceivableCard';

/**
 * Contas por pessoa (FE-043), os blocos "Receitas Laise" e "Mãe" da planilha: um cartão por
 * pessoa com movimento no ciclo ou saldo anterior, na ordem do servidor. Sem ninguém, a seção não
 * aparece.
 */
export function PeopleReceivables({ cycleId, readOnly }: { cycleId: string; readOnly: boolean }) {
  const [, setParams] = useSearchParams();
  const balances = useCyclePeopleBalances(cycleId);
  const people = usePeopleList().data;
  const canEdit = useCan('editor');
  const agreement = useAgreement();

  /** Remove na hora, com "Desfazer" que combina o mesmo valor de novo. */
  const removeAgreement = ({ person_id: personId, name, agreed_cents }: CyclePersonBalance) => {
    const onError = (error: unknown) => toast.error(errorMessage(error));
    agreement.mutate(
      { cycleId, personId, amountCents: null },
      {
        onSuccess: () =>
          toast.success(t('settlements.agreement.removed', { name }), {
            onUndo: () =>
              agreement.mutate({ cycleId, personId, amountCents: agreed_cents }, { onError }),
          }),
        onError,
      },
    );
  };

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
            cycleId={cycleId}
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
                        ...(expectedCents(person) < 0 && {
                          direction: 'paid',
                          amountCents: -expectedCents(person),
                        }),
                        // Com combinado, o acerto esperado é o que falta dele (FE-083).
                        ...(expectedCents(person) > 0 &&
                          person.agreed_cents !== null && { amountCents: person.pending_cents }),
                      }),
                    )
                : undefined
            }
            onAgree={
              canEdit
                ? () =>
                    setParams((current) =>
                      agreementDialogParams(current, { personId: person.person_id, cycleId }),
                    )
                : undefined
            }
            onRemoveAgreement={canEdit ? () => removeAgreement(person) : undefined}
          />
        ))}
      </ul>
    );
  } else if (balances.isLoadingError) {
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

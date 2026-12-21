import type { ReactNode } from 'react';
import { PersonForm } from '@/features/people/components/PersonForm';
import { usePeopleList } from '@/features/people/hooks/usePeople';
import type { Person } from '@/features/people/types';
import { t } from '@/i18n/pt-BR';
import { EntryStep } from '../components/EntryStep';
import { PERSON_SUGGESTIONS, remaining } from '../suggestions';

/** Passo 2: com quem o dinheiro é dividido. "Eu" já existe e não aparece. */
export function PeopleStep({ footer }: { footer: ReactNode }) {
  const query = usePeopleList();
  const people = query.data?.filter((p) => !p.is_self && p.archived_at === null);

  return (
    <EntryStep<Person, string>
      query={query}
      entries={people?.map((p) => ({ id: p.id, name: p.name, value: p }))}
      listLabel={t('onboarding.people.list')}
      suggestions={remaining(
        PERSON_SUGGESTIONS,
        (name) => name,
        (people ?? []).map((p) => p.name),
      ).map((name) => ({ label: name, initial: name }))}
      addLabel={t('onboarding.people.add')}
      newTitle={t('people.newTitle')}
      renderForm={(target, close) => (
        <PersonForm compact person={target.value} initialName={target.initial} onDone={close} />
      )}
      footer={footer}
    />
  );
}

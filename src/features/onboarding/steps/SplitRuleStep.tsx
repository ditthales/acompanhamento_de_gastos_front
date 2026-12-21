import type { ReactNode } from 'react';
import { SplitRuleForm } from '@/features/split-rules/components/SplitRuleForm';
import { useSplitRuleList } from '@/features/split-rules/hooks/useSplitRules';
import type { SplitRule } from '@/features/split-rules/types';
import { t } from '@/i18n/pt-BR';
import { percent } from '@/lib/money';
import { EntryStep } from '../components/EntryStep';
import { remaining, SPLIT_SUGGESTIONS } from '../suggestions';

/** Passo 3: a regra de divisão, com "eu" e a primeira pessoa já escolhidos e a prévia ao vivo. */
export function SplitRuleStep({ footer }: { footer: ReactNode }) {
  const query = useSplitRuleList();
  const rules = query.data?.filter((r) => r.archived_at === null);

  return (
    <EntryStep<SplitRule, (typeof SPLIT_SUGGESTIONS)[number]>
      query={query}
      entries={rules?.map((r) => ({
        id: r.id,
        name: r.name,
        detail: r.participants.map((p) => `${p.person_name} ${percent(p.ratio)}`).join(', '),
        value: r,
      }))}
      listLabel={t('onboarding.split.list')}
      suggestions={remaining(
        SPLIT_SUGGESTIONS,
        (s) => s.name,
        (rules ?? []).map((r) => r.name),
      ).map((s) => ({ label: s.name, initial: s }))}
      addLabel={t('onboarding.split.add')}
      newTitle={t('splitRules.newTitle')}
      renderForm={(target, close) => (
        <SplitRuleForm compact rule={target.value} initial={target.initial} onDone={close} />
      )}
      footer={footer}
    />
  );
}

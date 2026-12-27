import { useDebouncedValue } from '@mantine/hooks';
import { usePeople } from '@/features/people/api';
import { t } from '@/i18n/pt-BR';
import { localParts, type PreviewPart, type SplitState } from '../lib/split-editor';
import { useSplitPreview, useSplitRuleList } from './useSplitRules';

/**
 * A parte de cada um na divisão atual: com regra, a prévia do servidor (`GET …/preview`, 300 ms
 * depois do último valor); até ela chegar, e nos outros modos, a conta local. O `SplitEditor` e a
 * frase "Você vai dever" (FE-081) leem daqui, então mostram sempre o mesmo valor.
 */
export function useSplitParts(
  value: SplitState,
  amount: number,
): { parts: PreviewPart[]; fromServer: boolean; later: boolean } {
  const rules = useSplitRuleList().data ?? [];
  const self = usePeople().data?.find((p) => p.is_self);
  const rule = rules.find((r) => r.id === value.ruleId) ?? null;

  const [debounced] = useDebouncedValue(amount, 300);
  const preview = useSplitPreview(
    value.mode === 'rule' ? value.ruleId : null,
    debounced,
    value.mode === 'rule' && debounced === amount && amount !== 0,
  );
  const server =
    value.mode === 'rule' && preview.data?.amount_cents === amount ? preview.data : null;
  const parts = server ? server.shares : localParts(value, amount, rule, t('people.you'));

  return {
    parts: parts.map((p) => (p.is_self ? { ...p, person_name: self?.name ?? p.person_name } : p)),
    fromServer: server !== null,
    later: value.mode === 'rule' && server === null && amount !== 0 && preview.isError,
  };
}

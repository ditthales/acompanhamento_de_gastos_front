import { Text } from '@mantine/core';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import type { PreviewPart } from '../lib/split-editor';
import { SplitRibbon } from './SplitRibbon';

/**
 * "Você R$ 144,00 · Parceira R$ 96,00", sempre à vista no editor de divisão (FE-052), com a
 * mesma fita das regras. A soma das partes é sempre o valor: "eu" fica com o resto.
 */
export function SplitPreviewLine({
  parts,
  amountCents,
  fromServer,
  later = false,
}: {
  parts: PreviewPart[];
  amountCents: number;
  fromServer: boolean;
  /** Sem conexão, o servidor calcula as partes quando o lançamento chegar a ele (FE-157). */
  later?: boolean;
}) {
  const name = (p: PreviewPart) => (p.is_self ? t('people.you') : p.person_name);
  return (
    <div aria-live="polite">
      <SplitRibbon
        label={t('splitRules.editor.preview')}
        parts={parts.map((p) => ({
          id: p.person_id,
          name: name(p),
          isSelf: p.is_self,
          ratio: amountCents === 0 ? 0 : Math.max(p.amount_cents / amountCents, 0),
          value: formatMoney(p.amount_cents),
        }))}
      />
      {(fromServer || later) && (
        <Text size="xs" c="dimmed" mt={4}>
          {t(fromServer ? 'splitRules.editor.previewServer' : 'splitRules.editor.previewLater')}
        </Text>
      )}
    </div>
  );
}

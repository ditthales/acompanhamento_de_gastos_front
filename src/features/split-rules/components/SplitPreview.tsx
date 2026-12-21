import { Stack, Text, VisuallyHidden } from '@mantine/core';
import { useId } from 'react';
import { t } from '@/i18n/pt-BR';
import { formatMoney, percent } from '@/lib/money';
import { splitAmount, weightsFromRule, type SplitMethodName } from '@/lib/split';
import { percentGap, type ParticipantField } from '../schemas';
import classes from './SplitPreview.module.css';
import { SplitRibbon } from './SplitRibbon';

/** Valor de exemplo da pré-visualização: R$ 100,00. */
export const PREVIEW_AMOUNT_CENTS = 10000;

export interface PreviewShare {
  person_id: string;
  person_name: string;
  is_self: boolean;
  amount_cents: number;
}

/**
 * Dá para calcular? Cada participante precisa do dado do método; a renda total, de ser > 0; e os
 * percentuais, de somar 100.
 */
export function canPreview(method: SplitMethodName, participants: ParticipantField[]): boolean {
  if (participants.length === 0) return false;
  // Com a soma fora de 100%, "eu" ficaria com o resto e a prévia mentiria: espera fechar.
  if (method === 'percent') {
    return participants.every((p) => p.percent !== null) && percentGap(participants) === null;
  }
  if (method === 'income_proportional') {
    return (
      participants.every((p) => p.income_cents !== null) &&
      participants.some((p) => (p.income_cents ?? 0) > 0)
    );
  }
  return true;
}

/** Partes calculadas aqui, com o algoritmo do servidor (`lib/split.ts`). */
export function localShares(
  method: SplitMethodName,
  participants: ParticipantField[],
  amountCents: number,
): PreviewShare[] {
  const { shares } = splitAmount(amountCents, weightsFromRule(method, participants));
  return shares.map((s, i) => ({ ...s, person_name: participants[i]?.person_name ?? '' }));
}

const shareName = (s: PreviewShare) => (s.is_self ? t('splitRules.you') : s.person_name);

/** "Num gasto de R$ 100,00: você R$ 60,00 · Parceira R$ 40,00". */
export function previewSentence(amountCents: number, shares: PreviewShare[]): string {
  const parts = shares.map((s) => `${shareName(s)} ${formatMoney(s.amount_cents)}`).join(' · ');
  return t('splitRules.preview.sentence', { amount: formatMoney(amountCents), parts });
}

/**
 * Pré-visualização ao vivo do formulário (FE-023): a frase com o valor de cada um e a fita. As
 * partes vêm do servidor (`GET …/preview`) quando a divisão é a da regra salva; enquanto o
 * formulário muda, são calculadas aqui com o mesmo arredondamento.
 */
export function SplitPreview({
  amountCents = PREVIEW_AMOUNT_CENTS,
  shares,
  source,
  showPercent = false,
}: {
  amountCents?: number;
  /** `null`: ainda não dá para calcular. */
  shares: PreviewShare[] | null;
  source: 'local' | 'server';
  /** Mostra a % ao lado do valor (primeiro acesso, FE-014). */
  showPercent?: boolean;
}) {
  const titleId = useId();
  return (
    <section className={classes.preview} aria-labelledby={titleId}>
      <Text id={titleId} size="sm" fw={600}>
        {t('splitRules.preview.title')}
      </Text>
      {shares ? (
        <Stack gap={8}>
          {/* A frase inteira é o que o leitor de tela anuncia; na tela, a fita mostra o mesmo. */}
          <VisuallyHidden aria-live="polite">{previewSentence(amountCents, shares)}</VisuallyHidden>
          <Text size="sm" aria-hidden="true">
            {t('splitRules.preview.lead', { amount: formatMoney(amountCents) })}
          </Text>
          <SplitRibbon
            size="lg"
            label={t('splitRules.preview.title')}
            parts={shares.map((s) => {
              const ratio = amountCents === 0 ? 0 : Math.max(s.amount_cents, 0) / amountCents;
              const amount = formatMoney(s.amount_cents);
              return {
                id: s.person_id,
                name: shareName(s),
                isSelf: s.is_self,
                ratio,
                value: showPercent ? `${amount} (${percent(ratio)})` : amount,
              };
            })}
          />
          <Text size="xs" c="dimmed">
            {t(source === 'server' ? 'splitRules.preview.server' : 'splitRules.preview.local')}
          </Text>
        </Stack>
      ) : (
        <Text size="sm" c="dimmed">
          {t('splitRules.preview.incomplete')}
        </Text>
      )}
    </section>
  );
}

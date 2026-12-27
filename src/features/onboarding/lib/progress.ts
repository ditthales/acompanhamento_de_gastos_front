import { readPreference, writePreference } from '@/lib/storage';

export const STEPS = ['accounts', 'people', 'split', 'recurring', 'cycle'] as const;
export type StepId = (typeof STEPS)[number];
/** Quantos itens cada passo já tem no servidor. O último passo não conta nada. */
export type StepCounts = Record<Exclude<StepId, 'cycle'>, number>;

/** Passos que aparecem: a divisão só com alguma pessoa além de "eu". */
export const visibleSteps = (counts: StepCounts): StepId[] =>
  STEPS.filter((step) => step !== 'split' || counts.people > 0);

/** O primeiro passo vazio que não foi pulado; com tudo feito, o ciclo. */
export function firstPending(counts: StepCounts, skipped: StepId[]): StepId {
  return (
    visibleSteps(counts).find(
      (step) => step === 'cycle' || (counts[step] === 0 && !skipped.includes(step)),
    ) ?? 'cycle'
  );
}

/** Por espaço (FE-140). Some no logout com as outras preferências (`clearAppStorage`). */
const skippedKey = (ws: string | null) => `onboarding-skipped:${ws ?? ''}`;

export function readSkipped(ws: string | null): StepId[] {
  const saved = readPreference<unknown>(skippedKey(ws));
  return Array.isArray(saved) ? STEPS.filter((step) => saved.includes(step)) : [];
}

export const writeSkipped = (ws: string | null, steps: StepId[]) =>
  writePreference(skippedKey(ws), steps);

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

/** Some no logout com as outras preferências (`clearAppStorage`). */
const SKIPPED_KEY = 'onboarding-skipped';

export function readSkipped(): StepId[] {
  const saved = readPreference<unknown>(SKIPPED_KEY);
  return Array.isArray(saved) ? STEPS.filter((step) => saved.includes(step)) : [];
}

export const writeSkipped = (steps: StepId[]) => writePreference(SKIPPED_KEY, steps);

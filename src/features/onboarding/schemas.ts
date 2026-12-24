import { z } from '@/lib/zod';
import { t } from '@/i18n/pt-BR';

const isoDate = z.iso.date(t('validation.date'));

/** Primeiro ciclo (FE-014, FE-117). O dia do salário só calcula as datas. O mês vem do `<input type="month">` (`YYYY-MM`). */
export const firstCycleSchema = z
  .object({
    month: z.string().regex(/^\d{4}-\d{2}$/, t('cycles.validation.month')),
    payday: z.string().regex(/^([1-9]|0[1-9]|[12]\d|3[01])$/, t('onboarding.cycle.paydayInvalid')),
    start_date: isoDate,
    end_date: isoDate,
  })
  .refine((v) => v.end_date >= v.start_date, {
    message: t('cycles.validation.endBeforeStart'),
    path: ['end_date'],
  });
export type FirstCycleValues = z.infer<typeof firstCycleSchema>;

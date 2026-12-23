import { z } from '@/lib/zod';

/** Corpo de `PUT {ws}/budgets/{categoryId}` (BE-121). Sem `cycle_id`, é o limite padrão. */
export const putBudgetSchema = z.strictObject({
  amount_cents: z.number().int().nonnegative(),
  cycle_id: z.uuid().nullable().optional(),
});

export type PutBudgetBody = z.infer<typeof putBudgetSchema>;

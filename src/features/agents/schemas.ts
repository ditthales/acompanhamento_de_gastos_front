import { t } from '@/i18n/pt-BR';
import { z } from '@/lib/zod';

/** As validades oferecidas. A API aceita de 1 a 365 dias (BE-162). */
export const VALIDITY_DAYS = [30, 90, 365] as const;

/** Corpo de `POST {ws}/agent-grants` (BE-162). O escopo é sempre o padrão: só leitura. */
export const createAgentGrantSchema = z.strictObject({
  name: z.string().trim().min(1, t('validation.agentName')).max(60, t('validation.agentName')),
  expires_in_days: z.number().int().min(1).max(365),
});
export type CreateAgentGrantValues = z.input<typeof createAgentGrantSchema>;
export type CreateAgentGrantBody = z.output<typeof createAgentGrantSchema>;

import { z } from '@/lib/zod';
import { t } from '@/i18n/pt-BR';

/**
 * `PATCH {ws}` (BE-022): só o nome. `currency` não é editável no MVP, então o schema é estrito e
 * recusa o campo, como o backend (`400`). Usado pelo formulário de FE-025 e pelos mocks (FE-007).
 */
export const updateWorkspaceSchema = z.strictObject({
  name: z.string().trim().min(1, t('validation.name80')).max(80, t('validation.name80')),
});
export type UpdateWorkspaceBody = z.infer<typeof updateWorkspaceSchema>;

/** `POST /v1/workspaces` (BE-180). */
export const createWorkspaceSchema = updateWorkspaceSchema;
export type CreateWorkspaceBody = z.infer<typeof createWorkspaceSchema>;

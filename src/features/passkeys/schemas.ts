import { t } from '@/i18n/pt-BR';
import { z } from '@/lib/zod';

const name = z
  .string()
  .trim()
  .min(1, t('validation.personName'))
  .max(60, t('validation.personName'));

export const createPasskeySchema = z.object({
  password: z.string().min(1, t('passkeys.create.passwordRequired')),
  name,
});
export type CreatePasskeyValues = z.infer<typeof createPasskeySchema>;

export const renamePasskeySchema = z.object({ name });
export type RenamePasskeyValues = z.infer<typeof renamePasskeySchema>;

import { t } from '@/i18n/pt-BR';
import { z } from '@/lib/zod';

export const INVITE_ACCESS = ['editor', 'viewer', 'person'] as const;

/** `PATCH {ws}/members/{userId}` (BE-181). */
export const updateMemberSchema = z.strictObject({ role: z.enum(['owner', 'editor', 'viewer']) });

/** `POST {ws}/invitations` (BE-182). Em `person`, a pessoa do cadastro é obrigatória. */
export const inviteSchema = z
  .strictObject({
    email: z
      .string()
      .trim()
      .max(254, t('validation.email'))
      .pipe(z.email(t('validation.email'))),
    access: z.enum(INVITE_ACCESS),
    person_id: z.uuid().nullable().optional(),
  })
  .refine((v) => v.access !== 'person' || Boolean(v.person_id), {
    message: t('members.invite.personRequired'),
    path: ['person_id'],
  });
export type InviteBody = z.infer<typeof inviteSchema>;

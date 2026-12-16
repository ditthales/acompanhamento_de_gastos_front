import { z } from 'zod';
import { t } from '@/i18n/pt-BR';

/**
 * Corpos das rotas de autenticação e perfil (BE-011, BE-012, BE-016). Os formulários (FE-010,
 * FE-011, FE-013) usam estes schemas, e os mocks da API (FE-007) validam o corpo com eles.
 */

const email = z
  .string()
  .trim()
  .max(254, t('validation.email'))
  .pipe(z.email(t('validation.email')));

const password = z.string().min(10, t('validation.password')).max(128, t('validation.password'));

const displayName = z
  .string()
  .min(1, t('validation.name80'))
  .max(80, t('validation.name80'))
  .refine((v) => v === v.trim(), t('validation.trimmed'));

/** Nome IANA que o `Intl` conhece (`America/Sao_Paulo`). */
export function isValidTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('pt-BR', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** `POST /v1/auth/register` (BE-011). */
export const registerSchema = z.object({
  email,
  password,
  display_name: displayName,
});
export type RegisterBody = z.infer<typeof registerSchema>;

/** `POST /v1/auth/login` (BE-012). A senha não tem regra de tamanho aqui: errada é `401`. */
export const loginSchema = z.object({
  email: z.string().trim().min(1, t('validation.required')),
  password: z.string().min(1, t('validation.required')),
});
export type LoginBody = z.infer<typeof loginSchema>;

/** `PATCH /v1/me` (BE-016). Tudo opcional; as duas senhas vêm juntas. E-mail não muda por aqui. */
export const updateMeSchema = z
  .strictObject({
    display_name: displayName.optional(),
    locale: z.enum(['pt-BR', 'en-US']).optional(),
    timezone: z.string().refine(isValidTimezone, t('validation.timezone')).optional(),
    current_password: z.string().min(1, t('validation.required')).optional(),
    new_password: password.optional(),
  })
  .refine((v) => (v.current_password === undefined) === (v.new_password === undefined), {
    message: t('validation.passwordPair'),
    path: ['current_password'],
  });
export type UpdateMeBody = z.infer<typeof updateMeSchema>;

/** `POST /v1/auth/logout` (BE-014): corpo opcional. */
export const logoutSchema = z.strictObject({ all_sessions: z.boolean().optional() });

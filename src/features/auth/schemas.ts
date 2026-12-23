import { z } from '@/lib/zod';
import { parseHashSecret } from '@/lib/hash-secret';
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
  invite_code: z.string().trim().max(200).optional(),
});
export type RegisterBody = z.infer<typeof registerSchema>;

/**
 * Formulário de cadastro (FE-010): o corpo de `register` mais a confirmação da senha. O nome é
 * aparado antes de validar, para o usuário não ver erro por um espaço sobrando.
 */
export const signUpSchema = z
  .object({
    display_name: z.string().trim().min(1, t('validation.name80')).max(80, t('validation.name80')),
    email,
    password,
    confirm: z.string(),
    /** Só aparece quando o servidor recusa o cadastro sem convite ou com um que não vale (FE-111). */
    invite_code: z.string(),
  })
  .refine((v) => v.confirm === v.password, {
    message: t('validation.passwordConfirm'),
    path: ['confirm'],
  });
/** Código do convite, colado sozinho ou dentro do link (`…/cadastro#convite=…`). */
export function readInvite(text: string): string {
  const hash = text.indexOf('#');
  return (hash >= 0 && parseHashSecret(text.slice(hash), 'convite')) || text.trim();
}

/** Passo do convite, antes do formulário (FE-111). */
export const inviteSchema = z.object({
  code: z.string().trim().min(1, t('auth.invite.codeRequired')),
});
export type InviteValues = z.infer<typeof inviteSchema>;

export type SignUpValues = z.input<typeof signUpSchema>;
export type SignUpData = z.output<typeof signUpSchema>;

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

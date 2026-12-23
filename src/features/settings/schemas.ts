import { z } from '@/lib/zod';
import { isValidTimezone } from '@/features/auth/schemas';
import { t } from '@/i18n/pt-BR';

/**
 * Formulários do Perfil (FE-013). As regras são as de `PATCH /v1/me` (BE-016); o corpo enviado
 * passa pelo `updateMeSchema` nos mocks.
 */

/** Nome e fuso. O nome é aparado antes de validar, como no cadastro (FE-010). */
export const profileSchema = z.object({
  display_name: z.string().trim().min(1, t('validation.name80')).max(80, t('validation.name80')),
  timezone: z.string().refine(isValidTimezone, t('validation.timezone')),
});
export type ProfileValues = z.input<typeof profileSchema>;
export type ProfileData = z.output<typeof profileSchema>;

/** Trocar senha: a atual, a nova (10 a 128, BE-011) e a confirmação, que não vai para a API. */
export const changePasswordSchema = z
  .object({
    current_password: z.string().min(1, t('validation.required')),
    new_password: z.string().min(10, t('validation.password')).max(128, t('validation.password')),
    confirm: z.string(),
  })
  .refine((v) => v.confirm === v.new_password, {
    message: t('validation.passwordConfirm'),
    path: ['confirm'],
  });
export type ChangePasswordValues = z.infer<typeof changePasswordSchema>;

/** Fuso padrão de quem ainda não escolheu (BE-016). */
export const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

/** Usada quando o navegador não tem `Intl.supportedValuesOf`. */
const FALLBACK_TIMEZONES = [
  'America/Sao_Paulo',
  'America/Manaus',
  'America/Belem',
  'America/Fortaleza',
  'America/Recife',
  'America/Cuiaba',
  'America/Porto_Velho',
  'America/Rio_Branco',
  'America/Noronha',
  'America/Argentina/Buenos_Aires',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Europe/Lisbon',
  'Europe/London',
  'Europe/Paris',
  'Asia/Tokyo',
  'UTC',
];

/**
 * Fusos IANA do navegador (`Intl.supportedValuesOf('timeZone')`), com a lista curta como
 * alternativa. `current` entra na lista se faltar, para o valor salvo nunca sumir do campo.
 */
export function timezoneOptions(current?: string): string[] {
  let zones: string[];
  try {
    zones = Intl.supportedValuesOf('timeZone');
  } catch {
    zones = FALLBACK_TIMEZONES;
  }
  const extra = [DEFAULT_TIMEZONE, current].filter(
    (z): z is string => Boolean(z) && !zones.includes(z!),
  );
  return [...extra, ...zones];
}

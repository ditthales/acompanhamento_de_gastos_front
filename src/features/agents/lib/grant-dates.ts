import { t } from '@/i18n/pt-BR';
import { daysBetween, formatDate, todayIn } from '@/lib/dates';
import type { AgentGrant } from '../types';

/** A partir de quantos dias do fim o prazo ganha destaque. */
const SOON_DAYS = 7;

export interface GrantDate {
  text: string;
  /** Pede atenção: nunca usado, vencendo ou vencido. */
  highlight: boolean;
}

const day = (timestamp: string, timeZone: string | null | undefined) =>
  todayIn(timeZone, new Date(timestamp));

/**
 * Até quando o acesso vale, em dias do calendário da pessoa. O do OAuth se renova a cada uso
 * (BE-166), então a data só vale se o agente ficar parado.
 */
export function expiry(
  { kind, expires_at }: Pick<AgentGrant, 'kind' | 'expires_at'>,
  timeZone?: string | null,
  now = new Date(),
): GrantDate {
  const end = day(expires_at, timeZone);
  if (new Date(expires_at) <= now) {
    return { text: t('agents.expiry.past', { date: formatDate(end) }), highlight: true };
  }
  const days = daysBetween(todayIn(timeZone, now), end);
  const suffix = kind === 'oauth' ? ` ${t('agents.expiry.unlessUsed')}` : '';
  if (days > SOON_DAYS) {
    return { text: t('agents.expiry.on', { date: formatDate(end) }) + suffix, highlight: false };
  }
  const text =
    days === 0
      ? t('agents.expiry.today')
      : days === 1
        ? t('agents.expiry.tomorrow')
        : t('agents.expiry.inDays', { count: days });
  return { text: text + suffix, highlight: true };
}

/** Quando o agente consultou o espaço pela última vez. */
export function lastUse(
  lastUsedAt: string | null,
  timeZone?: string | null,
  now = new Date(),
): GrantDate {
  if (lastUsedAt === null) return { text: t('agents.lastUse.never'), highlight: true };
  const used = day(lastUsedAt, timeZone);
  const days = daysBetween(used, todayIn(timeZone, now));
  if (days <= 0) return { text: t('agents.lastUse.today'), highlight: false };
  if (days === 1) return { text: t('agents.lastUse.yesterday'), highlight: false };
  return { text: t('agents.lastUse.on', { date: formatDate(used) }), highlight: false };
}

/** Dia em que o acesso foi criado, no fuso da pessoa. */
export const createdOn = (createdAt: string, timeZone?: string | null) =>
  formatDate(day(createdAt, timeZone));

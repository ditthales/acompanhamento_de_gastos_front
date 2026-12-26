import { t } from '@/i18n/pt-BR';
import { addDays, formatDate, parseIsoDate, todayIn } from '@/lib/dates';
import type { AuditEvent, AuditLog } from '../types';

/** Os eventos por dia do calendário da pessoa, na ordem em que vieram (do mais novo ao mais antigo). */
export function groupByDay(events: readonly AuditEvent[], timeZone?: string | null) {
  const days = new Map<string, AuditEvent[]>();
  for (const event of events) {
    const day = todayIn(timeZone, new Date(event.at));
    const same = days.get(day);
    if (same) same.push(event);
    else days.set(day, [event]);
  }
  return [...days].map(([day, items]) => ({ day, items }));
}

const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' });

/** "Hoje", "Ontem" ou "Sexta-feira, 18/12/2026". */
export function dayTitle(day: string, today: string): string {
  if (day === today) return t('audit.today');
  if (day === addDays(today, -1)) return t('audit.yesterday');
  const { year, month, day: date } = parseIsoDate(day);
  const name = weekday.format(Date.UTC(year, month - 1, date));
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}, ${formatDate(day)}`;
}

/** `14:32`, no fuso da pessoa. */
export const timeOf = (at: string, timeZone?: string | null) =>
  new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timeZone ?? undefined,
  }).format(new Date(at));

/** Um evento é um grupo de alterações: a primeira delas serve de identidade. */
export const eventKey = (event: AuditEvent) => String(event.changes[0]?.id ?? event.at);

/** As páginas concatenadas, sem repetir evento. */
export function mergeEvents(pages: readonly AuditLog[] | undefined): AuditEvent[] {
  const seen = new Map<string, AuditEvent>();
  for (const event of pages?.flatMap((page) => page.items) ?? []) {
    const key = eventKey(event);
    if (!seen.has(key)) seen.set(key, event);
  }
  return [...seen.values()];
}

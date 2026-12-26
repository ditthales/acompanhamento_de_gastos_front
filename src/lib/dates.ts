import type { Cycle } from '@/features/cycles/types';

/**
 * Datas civis (`YYYY-MM-DD`) tratadas como texto e números, sem `new Date(iso)`, que aplica o
 * fuso e pode voltar um dia. As regras de rótulo e de dia com limite são as mesmas do backend
 * (`lib/dates.ts`, BE-050): os casos de teste dos dois lados devem ser os mesmos.
 */

/** Meses em português, minúsculos, 3 letras (também usados no rótulo padrão do ciclo). */
export const MONTHS = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
] as const;

type CivilDate = { year: number; month: number; day: number };

/** `2026-12-15` → `{ year: 2026, month: 12, day: 15 }`. Aceita também um timestamp ISO. */
export function parseIsoDate(iso: string): CivilDate {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) throw new RangeError(`Data inválida: ${iso}`);
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

const pad = (n: number, size = 2) => String(n).padStart(size, '0');

export function toIsoDate({ year, month, day }: CivilDate): string {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

const monthName = (month: number) => MONTHS[month - 1]!;
const shortYear = (year: number) => pad(year % 100);

/** `2026-12-15` → `15/12/2026`. */
export function formatDate(iso: string): string {
  const { year, month, day } = parseIsoDate(iso);
  return `${pad(day)}/${pad(month)}/${pad(year, 4)}`;
}

/** `2026-12-01` → `dez/26`. */
export function formatMonth(iso: string): string {
  const { year, month } = parseIsoDate(iso);
  return `${monthName(month)}/${shortYear(year)}`;
}

/** Dias do mês (1–12). */
export function daysInMonth(year: number, month: number): number {
  // Dia 0 do mês seguinte é o último dia deste; em UTC, sem fuso.
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Dia com limite: 31 em fevereiro vira 28/29; em abril, 30. */
export function clampDay(year: number, month: number, day: number): number {
  return Math.min(Math.max(day, 1), daysInMonth(year, month));
}

/** Soma meses a uma data, com o dia limitado ao fim do mês: `2026-01-31` + 1 → `2026-02-28`. */
export function addMonths(iso: string, months: number): string {
  const { year, month, day } = parseIsoDate(iso);
  const index = year * 12 + (month - 1) + months;
  const y = Math.floor(index / 12);
  const m = (index % 12) + 1;
  return toIsoDate({ year: y, month: m, day: clampDay(y, m, day) });
}

/** Soma dias a uma data (pode ser negativo): `2027-01-04` + 1 → `2027-01-05`. Em UTC, sem fuso. */
export function addDays(iso: string, days: number): string {
  const { year, month, day } = parseIsoDate(iso);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return toIsoDate({
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  });
}

/** O dia `day` (limitado ao fim do mês) no mesmo mês de `iso`: `onDay('2027-02-10', 31)` → 28/02. */
export function onDay(iso: string, day: number): string {
  const { year, month } = parseIsoDate(iso);
  return toIsoDate({ year, month, day: clampDay(year, month, day) });
}

/**
 * Quando o dia `day` cai dentro do ciclo, a mesma conta do backend (BE-155): é por ela que vencem as
 * contas e as faturas. Ciclo de 28/12 a 27/01: dia 5 → 05/01, dia 29 → 29/12.
 */
export function dayInCycle(cycle: { start_date: string; end_date: string }, day: number): string {
  let date = onDay(cycle.start_date, day);
  if (date < cycle.start_date) date = onDay(addMonths(onDay(cycle.start_date, 1), 1), day);
  return date > cycle.end_date ? cycle.end_date : date;
}

/** Dias de `from` até `to`, em datas civis: negativo quando `to` vem antes. */
export function daysBetween(from: string, to: string): number {
  const utc = (iso: string) => {
    const { year, month, day } = parseIsoDate(iso);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

/**
 * Hoje (`YYYY-MM-DD`) no fuso do usuário (`America/Sao_Paulo`); sem fuso, o do navegador.
 * `now` é para os testes.
 */
export function todayIn(timeZone?: string | null, now: Date = new Date()): string {
  // `en-CA` formata como `YYYY-MM-DD`.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timeZone ?? undefined,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Meses entre dois meses de referência: `monthsBetween('2026-07-01', '2026-12-01')` → `5`. */
export function monthsBetween(from: string, to: string): number {
  const a = parseIsoDate(from);
  const b = parseIsoDate(to);
  return (b.year - a.year) * 12 + (b.month - a.month);
}

/**
 * Rótulo padrão do ciclo: `nov-dez-26` (mesmo ano), `dez-26-jan-27` (anos diferentes) e `dez-26`
 * (início e fim no mesmo mês).
 */
export function defaultLabel(start: string, end: string): string {
  const a = parseIsoDate(start);
  const b = parseIsoDate(end);
  if (a.year === b.year && a.month === b.month) return `${monthName(a.month)}-${shortYear(a.year)}`;
  if (a.year === b.year) return `${monthName(a.month)}-${monthName(b.month)}-${shortYear(b.year)}`;
  return `${monthName(a.month)}-${shortYear(a.year)}-${monthName(b.month)}-${shortYear(b.year)}`;
}

/**
 * Selo do ciclo no seletor (FE-004):
 * - `current` (Atual): o ciclo `open`;
 * - `planned` (Planejado): `planned` posterior ao atual, ou qualquer `planned` sem ciclo atual;
 * - `reopened` (Reaberto): `planned` anterior ao atual (um ciclo fechado que foi reaberto);
 * - `closed` (Fechado).
 */
export type CycleBadgeKind = 'current' | 'planned' | 'reopened' | 'closed';

type CycleRef = Pick<Cycle, 'status' | 'reference_month'>;

export function cycleBadge(
  cycle: CycleRef,
  openCycle: Pick<Cycle, 'reference_month'> | null | undefined,
): CycleBadgeKind {
  if (cycle.status === 'open') return 'current';
  if (cycle.status === 'closed') return 'closed';
  if (!openCycle) return 'planned';
  return monthsBetween(openCycle.reference_month, cycle.reference_month) < 0
    ? 'reopened'
    : 'planned';
}

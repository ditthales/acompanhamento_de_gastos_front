import { daysBetween } from '@/lib/dates';
import { readPreference, writePreference } from '@/lib/storage';

const KEY = 'install-invite';
/** Primeiro a pessoa conhece o app. */
const FROM_DAY = 3;
const RETURN_AFTER_DAYS = 30;
const MAX_TIMES = 2;

interface InviteRecord {
  /** Em quantos dias diferentes o painel foi aberto neste aparelho. */
  days: number;
  lastDay: string | null;
  dismissed: number;
  dismissedOn: string | null;
}
const EMPTY: InviteRecord = { days: 0, lastDay: null, dismissed: 0, dismissedOn: null };
const read = () => ({ ...EMPTY, ...readPreference<Partial<InviteRecord>>(KEY) });

/** Conta o dia de uso e diz se é hora de convidar (FE-154). */
export function visitInvite(today: string): boolean {
  let record = read();
  if (record.lastDay !== today) {
    record = { ...record, days: record.days + 1, lastDay: today };
    writePreference(KEY, record);
  }
  if (record.days < FROM_DAY || record.dismissed >= MAX_TIMES) return false;
  return !record.dismissedOn || daysBetween(record.dismissedOn, today) >= RETURN_AFTER_DAYS;
}

/** Volta uma vez, 30 dias depois. Da segunda vez, não volta mais. */
export function dismissInvite(today: string): void {
  const record = read();
  writePreference(KEY, { ...record, dismissed: record.dismissed + 1, dismissedOn: today });
}

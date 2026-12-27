import { readPreference, writePreference } from '@/lib/storage';

const KEY = 'push-invite-dismissed';

export const wasInviteDismissed = () => readPreference<boolean>(KEY) === true;
export const dismissInvite = () => writePreference(KEY, true);

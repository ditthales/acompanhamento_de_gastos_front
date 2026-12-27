import { PASSKEY_INVITE_SEEN, readPreference, writePreference } from '@/lib/storage';

/** Entraram com a senha nesta abertura do app. Fica só na memória. */
let signedInWithPassword = false;

export function notePasswordSignIn(): void {
  if (readPreference<boolean>(PASSKEY_INVITE_SEEN) !== true) signedInWithPassword = true;
}
export const isInviteDue = (): boolean => signedInWithPassword;

/** Aparece uma vez por aparelho: já conta como visto ao aparecer. */
export const markInviteSeen = (): void => writePreference(PASSKEY_INVITE_SEEN, true);
export function closeInvite(): void {
  signedInWithPassword = false;
}

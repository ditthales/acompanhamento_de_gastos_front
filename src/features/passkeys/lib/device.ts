import {
  browserSupportsWebAuthnAutofill,
  platformAuthenticatorIsAvailable,
} from '@simplewebauthn/browser';
import { isIos } from '@/lib/install';

export interface PasskeySupport {
  /** Rosto, digital ou o bloqueio de tela, neste aparelho. */
  biometrics: boolean;
  /** O campo de e-mail sugere a chave. */
  autofill: boolean;
}

export async function readSupport(): Promise<PasskeySupport> {
  const [biometrics, autofill] = await Promise.all([
    platformAuthenticatorIsAvailable().catch(() => false),
    browserSupportsWebAuthnAutofill().catch(() => false),
  ]);
  return { biometrics, autofill };
}

/** Quem dá nome à biometria e guarda a chave. */
export type Maker = 'apple' | 'android' | 'other';

export function maker(): Maker {
  if (isIos() || /Macintosh/.test(navigator.userAgent)) return 'apple';
  return /Android/.test(navigator.userAgent) ? 'android' : 'other';
}

/** O nome sugerido para a chave. `null` se não dá para saber qual é o aparelho. */
export function deviceName(): string | null {
  const { userAgent } = navigator;
  if (/iPhone|iPod/.test(userAgent)) return 'iPhone';
  if (isIos()) return 'iPad';
  if (/Macintosh/.test(userAgent)) return 'Mac';
  if (/Android/.test(userAgent)) return 'Android';
  if (/Windows/.test(userAgent)) return 'Windows';
  return null;
}

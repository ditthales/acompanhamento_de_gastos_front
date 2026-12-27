import { api } from '@/api/client';
import { isIos } from '@/lib/install';
import { isStandalone } from '@/lib/standalone';
import { readPreference, removePreference, writePreference } from '@/lib/storage';

/**
 * As notificações neste aparelho (FE-158). Quem as ligou fica anotado (`gastos:push-device`), porque o
 * registro é do navegador, e não da pessoa: sem isso, uma sessão vencida deixaria os avisos de um para
 * quem entrasse depois.
 */
const OWNER = 'push-device';

export type DeviceState =
  | 'on'
  | 'off'
  /** A pessoa negou, e o app não pode pedir de novo. */
  | 'denied'
  /** No iPhone, só o app na tela inicial recebe. */
  | 'needs-install'
  | 'unsupported';

export const isPushSupported = (): boolean =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** O que dá para saber sem perguntar ao navegador. */
export function deviceSupport(): 'supported' | 'needs-install' | 'unsupported' {
  if (isPushSupported()) return 'supported';
  return isIos() && !isStandalone() ? 'needs-install' : 'unsupported';
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

export async function readDevice(userId: string): Promise<DeviceState> {
  const support = deviceSupport();
  if (support !== 'supported') return support;
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted' || readPreference<string>(OWNER) !== userId) {
    return 'off';
  }
  return (await currentSubscription()) ? 'on' : 'off';
}

function keyBytes(publicKey: string): Uint8Array<ArrayBuffer> {
  const base64 = publicKey.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

const register = (subscription: PushSubscription) =>
  api.put<void>('/v1/me/push/subscription', subscription.toJSON());

async function subscribe(publicKey: string): Promise<PushSubscription> {
  const { pushManager } = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) };
  try {
    return await pushManager.subscribe(options);
  } catch (error) {
    // Registrado com outra chave do servidor: o navegador só aceita a nova depois de sair da antiga.
    const old = await pushManager.getSubscription();
    if (!old) throw error;
    await old.unsubscribe();
    return pushManager.subscribe(options);
  }
}

/**
 * Liga neste aparelho. `asked` é a resposta de `Notification.requestPermission()`, pedida no próprio toque:
 * no iPhone, qualquer espera antes dela pode gastar o toque.
 */
export async function turnOn(
  userId: string,
  publicKey: string,
  asked: Promise<NotificationPermission>,
): Promise<DeviceState> {
  const permission = await asked;
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off';
  const subscription = await subscribe(publicKey);
  try {
    await register(subscription);
  } catch (error) {
    await subscription.unsubscribe().catch(() => false);
    throw error;
  }
  writePreference(OWNER, userId);
  return 'on';
}

/** Desliga só neste aparelho. Sem resposta do servidor, ele descarta o endereço no próximo envio. */
export async function turnOff(): Promise<void> {
  const subscription = await currentSubscription();
  removePreference(OWNER);
  if (!subscription) return;
  const { endpoint } = subscription;
  await subscription.unsubscribe();
  await api.delete('/v1/me/push/subscription', { body: { endpoint } }).catch(() => undefined);
}

/** Um aviso de teste, só neste aparelho. */
export async function sendTest(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  // O servidor pode ter esquecido o aparelho; registrar de novo não duplica.
  await register(subscription);
  await api.post<void>('/v1/me/push/test', { endpoint: subscription.endpoint });
}

/**
 * Ao abrir com sessão: registra de novo sem perguntar, porque o endereço de envio pode ter mudado e a
 * sessão a que o servidor o liga é outra. O registro que era de outra pessoa sai.
 */
export async function syncDevice(
  userId: string,
  loadKey: () => Promise<string | null>,
): Promise<void> {
  if (!isPushSupported()) return;
  if (readPreference<string>(OWNER) !== userId) return releaseDevice();
  if (Notification.permission !== 'granted') return;
  const publicKey = await loadKey();
  if (publicKey) await register(await subscribe(publicKey));
}

/** Quem sai não recebe mais nada aqui. O servidor já desliga o aparelho junto com a sessão. */
export async function releaseDevice(): Promise<void> {
  removePreference(OWNER);
  await (await currentSubscription())?.unsubscribe();
}

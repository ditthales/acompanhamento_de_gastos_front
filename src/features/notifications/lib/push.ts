import { api } from '@/api/client';
import { isIos } from '@/lib/install';
import { isStandalone } from '@/lib/standalone';
import { readPreference, removePreference, writePreference } from '@/lib/storage';

/**
 * As notificações neste aparelho (FE-158). O registro é do navegador, um só, e cada conta liga as suas
 * (FE-174): quem as ligou fica anotado (`gastos:push-devices`). Sem isso, uma sessão vencida deixaria os
 * avisos de um para quem entrasse depois.
 */
const OWNERS = 'push-devices';
/** Até a FE-174, uma pessoa só. Lido uma vez e trocado pela lista na primeira mudança. */
const SINGLE_OWNER = 'push-device';

function readOwners(): string[] {
  const owners = readPreference<unknown>(OWNERS);
  if (Array.isArray(owners)) return owners.filter((id) => typeof id === 'string');
  const single = readPreference<string>(SINGLE_OWNER);
  return single ? [single] : [];
}

function writeOwners(owners: readonly string[]): void {
  if (owners.length > 0) writePreference(OWNERS, owners);
  else removePreference(OWNERS);
  removePreference(SINGLE_OWNER);
}
const withoutOwner = (userId: string) => readOwners().filter((id) => id !== userId);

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
  if (Notification.permission !== 'granted' || !readOwners().includes(userId)) return 'off';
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
    if (withoutOwner(userId).length === 0) await subscription.unsubscribe().catch(() => false);
    throw error;
  }
  writeOwners([...withoutOwner(userId), userId]);
  return 'on';
}

/**
 * Desliga só neste aparelho, e só para esta conta. O registro do navegador sai com a última. Aí, sem resposta
 * do servidor, ele descarta o endereço no próximo envio; com outra conta usando o endereço, só o servidor
 * pode parar os desta, então a falha aparece e nada muda.
 */
export async function turnOff(userId: string): Promise<void> {
  const subscription = await currentSubscription();
  const others = withoutOwner(userId);
  const forget = (endpoint: string) =>
    api.delete<void>('/v1/me/push/subscription', { body: { endpoint } });
  if (subscription && others.length > 0) await forget(subscription.endpoint);
  writeOwners(others);
  if (!subscription || others.length > 0) return;
  await subscription.unsubscribe();
  await forget(subscription.endpoint).catch(() => undefined);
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
 * sessão a que o servidor o liga é outra. Quem ligou e não está mais logado aqui sai da lista; `loadAccounts`
 * dá as contas logadas, ou `null` se o servidor não respondeu, e aí ninguém sai.
 */
export async function syncDevice(
  userId: string,
  loadKey: () => Promise<string | null>,
  loadAccounts: () => Promise<readonly string[] | null>,
): Promise<void> {
  if (!isPushSupported()) return;
  if (withoutOwner(userId).length > 0) {
    const signedIn = await loadAccounts();
    if (signedIn) writeOwners(readOwners().filter((id) => id === userId || signedIn.includes(id)));
  }
  const owners = readOwners();
  if (owners.length === 0) return cancelSubscription();
  if (!owners.includes(userId)) return;
  if (Notification.permission !== 'granted') return;
  const publicKey = await loadKey();
  if (publicKey) await register(await subscribe(publicKey));
}

async function cancelSubscription(): Promise<void> {
  await (await currentSubscription())?.unsubscribe();
}

/**
 * Quem sai não recebe mais nada aqui: o servidor desliga o aparelho junto com a sessão. O registro do
 * navegador só sai com a última conta. `null`: saíram todas.
 */
export async function releaseDevice(userId: string | null): Promise<void> {
  const others = userId === null ? [] : withoutOwner(userId);
  writeOwners(others);
  if (others.length === 0) await cancelSubscription();
}

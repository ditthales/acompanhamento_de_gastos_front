/**
 * O que o service worker faz com uma notificação (FE-158), em funções puras. O servidor manda o formato do
 * Declarative Web Push (BE-201): o iPhone 18.4 em diante o mostra sozinho, sem acordar o service worker, e
 * os outros passam por aqui.
 */
export interface ShownNotification {
  title: string;
  options: NotificationOptions & { data: { url: string } };
}

/** Sempre há o que mostrar: a Apple tira a permissão de quem recebe um aviso e não o mostra. */
const FALLBACK_TITLE = 'Tudo Acertado';
const FALLBACK_BODY = 'Abra o app para ver o que vence.';

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined;

/** Só endereço do próprio app: o resto vira a tela inicial. */
export function ownUrl(value: unknown, origin: string): string {
  try {
    const url = new URL(text(value) ?? '/', origin);
    if (url.origin === origin) return url.href;
  } catch {
    // Endereço que nem dá para ler.
  }
  return `${origin}/`;
}

/** O número do ícone que vem com o lembrete, como texto e na raiz (BE-202). `null` se não vier. */
export function readBadge(payload: string | undefined): number | null {
  try {
    const message = JSON.parse(payload ?? '') as { app_badge?: unknown } | null;
    const badge = message?.app_badge;
    return typeof badge === 'string' && /^\d{1,6}$/.test(badge) ? Number(badge) : null;
  } catch {
    return null;
  }
}

export function readPush(payload: string | undefined, origin: string): ShownNotification {
  let notification: Record<string, unknown> = {};
  try {
    const message = JSON.parse(payload ?? '') as { notification?: Record<string, unknown> } | null;
    notification = message?.notification ?? {};
  } catch {
    // Sem conteúdo, ou em um formato que esta versão não conhece.
  }
  const title = text(notification.title);
  return {
    title: title ?? FALLBACK_TITLE,
    options: {
      body: title ? text(notification.body) : FALLBACK_BODY,
      // Uma nova com o mesmo assunto fica no lugar da anterior.
      tag: text(notification.tag),
      lang: 'pt-BR',
      icon: '/icons/icon-192.png',
      // A silhueta que o Android põe na barra de status.
      badge: '/icons/badge-96.png',
      data: { url: ownUrl(notification.navigate, origin) },
    },
  };
}

/** O que o service worker pede à janela aberta quando a pessoa toca na notificação. */
export interface OpenMessage {
  type: 'OPEN_URL';
  url: string;
}

export const isOpenMessage = (data: unknown): data is OpenMessage =>
  typeof data === 'object' &&
  data !== null &&
  (data as { type?: unknown }).type === 'OPEN_URL' &&
  typeof (data as { url?: unknown }).url === 'string';

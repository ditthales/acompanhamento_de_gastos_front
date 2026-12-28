/**
 * Mensagens trocadas entre abas. Nunca levam token nem dado do usuário, só o id da conta (FE-172). `logout`
 * sem `account` vale para todas.
 */
export interface SessionMessage {
  type: 'login' | 'logout';
  account?: string;
}

export interface SessionChannel {
  post(message: SessionMessage): void;
  subscribe(listener: (message: SessionMessage) => void): () => void;
  close(): void;
}

const CHANNEL_NAME = 'session';
/** Chave do fallback por `localStorage`: só o aviso e um carimbo de tempo. */
export const STORAGE_KEY = 'session-event';

function isSessionMessage(value: unknown): value is SessionMessage {
  if (typeof value !== 'object' || value === null) return false;
  const { type, account } = value as { type?: unknown; account?: unknown };
  return (
    (type === 'login' || type === 'logout') &&
    (account === undefined || typeof account === 'string')
  );
}

function broadcastChannel(): SessionChannel {
  const channel = new BroadcastChannel(CHANNEL_NAME);
  return {
    post: (message) => channel.postMessage(message),
    subscribe(listener) {
      const handler = (event: MessageEvent) => {
        if (isSessionMessage(event.data)) listener(event.data);
      };
      channel.addEventListener('message', handler);
      return () => channel.removeEventListener('message', handler);
    },
    close: () => channel.close(),
  };
}

/** Navegador sem `BroadcastChannel`: o evento `storage` só dispara nas outras abas. */
function storageChannel(): SessionChannel {
  return {
    post(message) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...message, at: Date.now() }));
      } catch {
        // Armazenamento bloqueado (modo privado): as outras abas descobrem no próximo refresh.
      }
    },
    subscribe(listener) {
      const handler = (event: StorageEvent) => {
        if (event.key !== STORAGE_KEY || !event.newValue) return;
        try {
          const data: unknown = JSON.parse(event.newValue);
          if (isSessionMessage(data)) listener({ type: data.type, account: data.account });
        } catch {
          // Valor estranho na chave: ignora.
        }
      };
      window.addEventListener('storage', handler);
      return () => window.removeEventListener('storage', handler);
    },
    close: () => undefined,
  };
}

/** Canal entre abas: `BroadcastChannel('session')` ou, sem ele, o evento `storage`. */
export function createSessionChannel(): SessionChannel {
  return typeof BroadcastChannel === 'function' ? broadcastChannel() : storageChannel();
}

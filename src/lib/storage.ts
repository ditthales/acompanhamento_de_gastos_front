/**
 * Preferências do app no `localStorage` (última conta usada no FE-051, regra por categoria no
 * FE-052, passos pulados do onboarding no FE-014). Toda chave do app começa com `gastos:`, para
 * o logout (FE-012) apagar todas de uma vez sem mexer no que outros sites ou libs guardam.
 *
 * O que é só desta aba (o espaço aberto, FE-140) fica no `sessionStorage`, com o mesmo prefixo.
 *
 * Nunca guardar token de sessão nem dado financeiro aqui. O que se guarda para consultar sem conexão fica no
 * IndexedDB, só no app instalado e com regras próprias (`src/features/offline/storage.ts`, D-042). A exceção é o código de um convite, na aba,
 * até ser aceito (FE-142): sem ele, recarregar no meio do cadastro perderia o convite.
 *
 * Com várias contas no mesmo navegador (FE-172, D-052), cada preferência é de quem está com a sessão aberta e
 * some quando essa pessoa sai. As de `DEVICE_KEYS` são do aparelho e valem para todas.
 */
export const APP_STORAGE_PREFIX = 'gastos:';

/**
 * O convite da chave de acesso (FE-160) aparece uma vez por aparelho, logo depois de entrar com a senha. É a
 * única preferência que sobrevive ao Sair: sem isso, ele voltaria a cada entrada. Não diz de quem é.
 */
export const PASSKEY_INVITE_SEEN = 'passkey-invite-seen';

type Area = 'device' | 'tab';

/** Do aparelho, não de uma conta. Uma chave nova é da pessoa até entrar aqui. */
const DEVICE_KEYS = new Set([
  'account',
  'pending-logout',
  PASSKEY_INVITE_SEEN,
  'push-device',
  'push-devices',
  'push-invite-dismissed',
  'app-badge',
  'install-invite',
  'save-offline',
  'invitation',
]);
/** Já levam o id da pessoa no nome (`workspace:<id>`, `last-account:<id>:<espaço>`). */
const NAMED_KEYS = ['workspace:', 'last-account:'];
const ownedPrefix = (userId: string) => `${APP_STORAGE_PREFIX}u:${userId}:`;

let owner: string | null = null;

const isPersonal = (key: string) =>
  !DEVICE_KEYS.has(key) && !NAMED_KEYS.some((prefix) => key.startsWith(prefix));

const fullKey = (key: string) =>
  (owner !== null && isPersonal(key) ? ownedPrefix(owner) : APP_STORAGE_PREFIX) + key;

/**
 * De quem são as preferências lidas e gravadas daqui em diante. O que estava gravado antes de haver várias
 * contas passa para a primeira que abrir.
 */
export function setPreferenceOwner(userId: string | null): void {
  owner = userId;
  if (userId === null) return;
  const store = storage();
  if (!store) return;
  try {
    for (const key of appKeys(store)) {
      const name = key.slice(APP_STORAGE_PREFIX.length);
      if (name.startsWith('u:') || !isPersonal(name)) continue;
      const value = store.getItem(key);
      const own = ownedPrefix(userId) + name;
      if (value !== null && store.getItem(own) === null) store.setItem(own, value);
      store.removeItem(key);
    }
  } catch {
    // Cota cheia ou armazenamento bloqueado: fica para a próxima abertura.
  }
}

function storage(area: Area = 'device'): Storage | null {
  try {
    return area === 'tab' ? window.sessionStorage : window.localStorage;
  } catch {
    // Armazenamento bloqueado (modo privado, política do navegador).
    return null;
  }
}

/** Lê uma preferência. `null` se não existe, se o JSON está estragado ou sem armazenamento. */
export function readPreference<T>(key: string, area?: Area): T | null {
  try {
    const raw = storage(area)?.getItem(fullKey(key));
    return raw == null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

/** Grava uma preferência. Falha calada: preferência não é dado essencial. */
export function writePreference(key: string, value: unknown, area?: Area): void {
  try {
    storage(area)?.setItem(fullKey(key), JSON.stringify(value));
  } catch {
    // Cota cheia ou armazenamento bloqueado.
  }
}

/** Apaga uma preferência. Falha calada, como a gravação. */
export function removePreference(key: string, area?: Area): void {
  try {
    storage(area)?.removeItem(fullKey(key));
  } catch {
    // Armazenamento bloqueado.
  }
}

/** Apaga todas as chaves do app (`gastos:*`), do aparelho e da aba. Chamado ao sair de todas as contas. */
export function clearAppStorage(): void {
  const kept = APP_STORAGE_PREFIX + PASSKEY_INVITE_SEEN;
  clearArea('device', (key) => key !== kept);
  clearArea('tab', (key) => key !== kept);
}

/** Apaga só o que é desta conta. As do aparelho e as de outras contas ficam. */
export function clearAccountStorage(userId: string): void {
  const own = ownedPrefix(userId);
  const named = NAMED_KEYS.map((prefix) => APP_STORAGE_PREFIX + prefix + userId);
  const isOwn = (key: string) =>
    key.startsWith(own) || named.some((name) => key === name || key.startsWith(`${name}:`));
  clearArea('device', isOwn);
  clearArea('tab', isOwn);
}

function appKeys(store: Storage): string[] {
  const keys = Array.from({ length: store.length }, (_, i) => store.key(i));
  return keys.filter((key) => key !== null).filter((key) => key.startsWith(APP_STORAGE_PREFIX));
}

function clearArea(area: Area, matches: (key: string) => boolean): void {
  const store = storage(area);
  if (!store) return;
  try {
    appKeys(store)
      .filter(matches)
      .forEach((key) => store.removeItem(key));
  } catch {
    // Armazenamento bloqueado no meio do caminho: não impede o logout.
  }
}

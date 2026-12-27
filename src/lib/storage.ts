/**
 * Preferências do app no `localStorage` (última conta usada no FE-051, regra por categoria no
 * FE-052, passos pulados do onboarding no FE-014). Toda chave do app começa com `gastos:`, para
 * o logout (FE-012) apagar todas de uma vez sem mexer no que outros sites ou libs guardam.
 *
 * O que é só desta aba (o espaço aberto, FE-140) fica no `sessionStorage`, com o mesmo prefixo.
 *
 * Nunca guardar token de sessão nem dado financeiro aqui. O que se guarda para consultar sem conexão fica no
 * IndexedDB, só no app instalado e com regras próprias (`src/features/offline/storage.ts`, D-042). A exceção é o código de um convite, na aba,
 * até ser aceito (FE-142): sem ele, recarregar no meio do cadastro perderia o convite. As preferências são por navegador, não por
 * usuário, e somem quando alguém sai.
 */
export const APP_STORAGE_PREFIX = 'gastos:';

/**
 * O convite da chave de acesso (FE-160) aparece uma vez por aparelho, logo depois de entrar com a senha. É a
 * única preferência que sobrevive ao Sair: sem isso, ele voltaria a cada entrada. Não diz de quem é.
 */
export const PASSKEY_INVITE_SEEN = 'passkey-invite-seen';

type Area = 'device' | 'tab';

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
    const raw = storage(area)?.getItem(APP_STORAGE_PREFIX + key);
    return raw == null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

/** Grava uma preferência. Falha calada: preferência não é dado essencial. */
export function writePreference(key: string, value: unknown, area?: Area): void {
  try {
    storage(area)?.setItem(APP_STORAGE_PREFIX + key, JSON.stringify(value));
  } catch {
    // Cota cheia ou armazenamento bloqueado.
  }
}

/** Apaga uma preferência. Falha calada, como a gravação. */
export function removePreference(key: string, area?: Area): void {
  try {
    storage(area)?.removeItem(APP_STORAGE_PREFIX + key);
  } catch {
    // Armazenamento bloqueado.
  }
}

/** Apaga todas as chaves do app (`gastos:*`), do aparelho e da aba. Chamado no logout. */
export function clearAppStorage(): void {
  clearArea('device');
  clearArea('tab');
}

const KEPT = APP_STORAGE_PREFIX + PASSKEY_INVITE_SEEN;

function clearArea(area: Area): void {
  const store = storage(area);
  if (!store) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key?.startsWith(APP_STORAGE_PREFIX) && key !== KEPT) keys.push(key);
    }
    keys.forEach((key) => store.removeItem(key));
  } catch {
    // Armazenamento bloqueado no meio do caminho: não impede o logout.
  }
}

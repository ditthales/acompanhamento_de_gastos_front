/**
 * Preferências do app no `localStorage` (última conta usada no FE-051, regra por categoria no
 * FE-052, passos pulados do onboarding no FE-014). Toda chave do app começa com `gastos:`, para
 * o logout (FE-012) apagar todas de uma vez sem mexer no que outros sites ou libs guardam.
 *
 * Nunca guardar token nem dado financeiro aqui: as preferências são por navegador, não por
 * usuário, e somem quando alguém sai.
 */
export const APP_STORAGE_PREFIX = 'gastos:';

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    // Armazenamento bloqueado (modo privado, política do navegador).
    return null;
  }
}

/** Lê uma preferência. `null` se não existe, se o JSON está estragado ou sem armazenamento. */
export function readPreference<T>(key: string): T | null {
  try {
    const raw = storage()?.getItem(APP_STORAGE_PREFIX + key);
    return raw == null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

/** Grava uma preferência. Falha calada: preferência não é dado essencial. */
export function writePreference(key: string, value: unknown): void {
  try {
    storage()?.setItem(APP_STORAGE_PREFIX + key, JSON.stringify(value));
  } catch {
    // Cota cheia ou armazenamento bloqueado.
  }
}

/** Apaga uma preferência. Falha calada, como a gravação. */
export function removePreference(key: string): void {
  try {
    storage()?.removeItem(APP_STORAGE_PREFIX + key);
  } catch {
    // Armazenamento bloqueado.
  }
}

/** Apaga todas as chaves do app (`gastos:*`). Chamado no logout. */
export function clearAppStorage(): void {
  const store = storage();
  if (!store) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key?.startsWith(APP_STORAGE_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => store.removeItem(key));
  } catch {
    // Armazenamento bloqueado no meio do caminho: não impede o logout.
  }
}

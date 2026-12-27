/**
 * Versão nova do app (FE-153). O service worker (`src/sw.ts`) baixa a versão nova e espera: ela só entra
 * quando a pessoa pede, ou ao voltar para o app sem nada pela metade.
 *
 * Não usa o registro pronto do `vite-plugin-pwa`: ele recarrega todas as abas quando uma delas atualiza,
 * e um lançamento aberto na outra se perderia.
 */
const CHECK_MS = 3_600_000;

/** Recarrega a página. Separado para os testes trocarem: o jsdom não recarrega. */
export const browser = { reload: () => window.location.reload() };

export interface AppUpdate {
  subscribe: (listener: () => void) => () => void;
  /** Há uma versão nova pronta para entrar. */
  isReady: () => boolean;
  /** Troca de versão e recarrega. Sem versão nova, só recarrega. */
  apply: () => void;
  start: () => Promise<void>;
  stop: () => void;
}

/** `isBusy`: há algo que recarregar faria perder. */
export function createAppUpdate(isBusy: () => boolean): AppUpdate {
  const listeners = new Set<() => void>();
  let registration: ServiceWorkerRegistration | undefined;
  let ready = false;
  let hidden = false;
  const abort = new AbortController();
  const { signal } = abort;

  const setReady = () => {
    if (ready) return;
    ready = true;
    listeners.forEach((listener) => listener());
  };

  /** Só conta como versão nova se já havia uma no ar: na primeira visita, não há o que atualizar. */
  const watch = (worker: ServiceWorker | null) => {
    if (!worker || !registration?.active) return;
    if (worker.state === 'installed') return setReady();
    worker.addEventListener('statechange', () => worker.state === 'installed' && setReady(), {
      signal,
    });
  };

  // Sem rede, ou com o servidor fora do ar, tenta na próxima vez.
  const check = () => void registration?.update().catch(() => undefined);

  const apply = () => {
    const waiting = registration?.waiting;
    if (!waiting) return browser.reload();
    waiting.addEventListener('statechange', () => {
      if (waiting.state === 'activated') browser.reload();
    });
    waiting.postMessage({ type: 'SKIP_WAITING' });
  };

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      hidden = true;
      return;
    }
    const returned = hidden;
    hidden = false;
    // Sem internet, trocar de versão perderia os dados guardados, que são de cada versão (FE-156).
    if (returned && ready && navigator.onLine && !isBusy()) apply();
    else check();
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    isReady: () => ready,
    apply,
    async start() {
      if (!('serviceWorker' in navigator)) return;
      const container = navigator.serviceWorker;
      const hadController = Boolean(container.controller);
      // Outra aba trocou de versão: esta continua com a antiga até recarregar.
      container.addEventListener('controllerchange', () => hadController && setReady(), { signal });
      try {
        registration = await container.register('/sw.js', { updateViaCache: 'none' });
      } catch {
        // Janela anônima de alguns navegadores e aparelho sem espaço: o app segue pela rede, como antes.
        return;
      }
      if (signal.aborted) return;
      watch(registration.waiting ?? registration.installing);
      registration.addEventListener('updatefound', () => watch(registration!.installing), {
        signal,
      });
      document.addEventListener('visibilitychange', onVisibility, { signal });
      const timer = setInterval(check, CHECK_MS);
      signal.addEventListener('abort', () => clearInterval(timer));
    },
    stop: () => abort.abort(),
  };
}

/** Endereço da tela em que a pessoa mexeu num formulário. */
let touchedAt: string | null = null;
const markTouched = (event: Event) => {
  if (event.type === 'input' || (event.target instanceof Element && event.target.closest('form'))) {
    touchedAt = window.location.pathname;
  }
};

/** Diálogo aberto, ou formulário em que a pessoa mexeu nesta tela. */
export const hasUnsavedWork = (): boolean =>
  document.querySelector('[role="dialog"]') !== null || touchedAt === window.location.pathname;

/** Anota onde a pessoa mexeu num formulário. */
export function watchForms(): () => void {
  document.addEventListener('focusin', markTouched);
  document.addEventListener('input', markTouched);
  return () => {
    touchedAt = null;
    document.removeEventListener('focusin', markTouched);
    document.removeEventListener('input', markTouched);
  };
}

export const appUpdate = createAppUpdate(hasUnsavedWork);

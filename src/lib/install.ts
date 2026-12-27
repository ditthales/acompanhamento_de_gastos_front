import { useSyncExternalStore } from 'react';
import { useStandalone } from './standalone';

/** O evento do Chrome e do Edge que oferece a instalação. Não está nos tipos do DOM. */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallState =
  /** Aberto pelo ícone. */
  | 'installed'
  /** Acabou de ser instalado, e esta ainda é a janela do navegador. */
  | 'added'
  /** O navegador deixa instalar com um botão. */
  | 'promptable'
  /** iPhone e iPad: só pelo menu Compartilhar. */
  | 'ios'
  /** Dentro de outro app, como o Instagram: de lá não dá para instalar. */
  | 'in-app-browser'
  | 'unsupported';

let promptEvent: InstallPromptEvent | null = null;
let added = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

/**
 * Guarda a oferta de instalação do navegador (FE-154). Chamado antes do React, porque ela pode chegar
 * primeiro, e só chega uma vez.
 */
export function watchInstall(onAdded: () => void): () => void {
  const onPrompt = (event: Event) => {
    // Sem isto, o Chrome mostra o convite dele na hora que quiser.
    event.preventDefault();
    promptEvent = event as InstallPromptEvent;
    changed();
  };
  const onInstalled = () => {
    promptEvent = null;
    added = true;
    changed();
    onAdded();
  };
  window.addEventListener('beforeinstallprompt', onPrompt);
  window.addEventListener('appinstalled', onInstalled);
  return () => {
    window.removeEventListener('beforeinstallprompt', onPrompt);
    window.removeEventListener('appinstalled', onInstalled);
    promptEvent = null;
    added = false;
  };
}

/** Abre a janela de instalação do sistema. A mesma oferta não serve duas vezes. */
export async function promptInstall(): Promise<'accepted' | 'dismissed'> {
  const event = promptEvent;
  if (!event) return 'dismissed';
  promptEvent = null;
  try {
    return (await event.prompt()).outcome;
  } finally {
    changed();
  }
}

/** O iPad se apresenta como Mac, mas nenhum Mac tem tela de toque. */
export const isIos = (): boolean =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

function isInAppBrowser(): boolean {
  const { userAgent } = navigator;
  if (/Instagram|FBAN|FBAV|FB_IAB|WhatsApp|Line\//.test(userAgent)) return true;
  // Navegador de verdade no iPhone sempre diz "Safari"; no Android, o de dentro de um app diz "wv".
  return isIos() ? !/Safari\//.test(userAgent) : /; wv\)/.test(userAgent);
}

function browserState(): InstallState {
  if (added) return 'added';
  if (isInAppBrowser()) return 'in-app-browser';
  if (promptEvent) return 'promptable';
  return isIos() ? 'ios' : 'unsupported';
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** O que dá para fazer neste aparelho para ter o app na tela inicial (FE-154). */
export function useInstall(): InstallState {
  const state = useSyncExternalStore(subscribe, browserState);
  return useStandalone() ? 'installed' : state;
}

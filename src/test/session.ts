import type { QueryClient } from '@tanstack/react-query';
import { keys } from '@/api/keys';
import { http, HttpResponse } from 'msw';
import type { SessionChannel, SessionMessage } from '@/features/auth/channel';
import { db } from './db';
import { apiUrl, MOCK_ACCESS_TOKEN } from './handlers';
import { server } from './server';

/**
 * `BroadcastChannel` falso: cada `channel()` é uma aba. A mensagem vai para as outras abas, não
 * para quem enviou, como no navegador.
 */
export function createChannelHub() {
  const tabs = new Set<{ deliver: (m: SessionMessage) => void }>();
  const sent: SessionMessage[] = [];
  return {
    sent,
    channel(): SessionChannel {
      const listeners = new Set<(m: SessionMessage) => void>();
      const tab = { deliver: (m: SessionMessage) => listeners.forEach((l) => l(m)) };
      tabs.add(tab);
      return {
        post(message) {
          sent.push(message);
          tabs.forEach((other) => other !== tab && other.deliver(message));
        },
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        close: () => tabs.delete(tab),
      };
    },
    /** Mensagem vinda de outra aba que não está no teste. */
    receive(message: SessionMessage) {
      tabs.forEach((tab) => tab.deliver(message));
    },
  };
}

/** Troca o refresh mockado por um que conta as chamadas. `fail` força a resposta. */
export function spyRefresh(fail?: () => 'unauthorized' | 'network' | null) {
  const spy = { calls: 0 };
  server.use(
    http.post(apiUrl('/v1/auth/refresh'), () => {
      spy.calls += 1;
      const failure = fail?.() ?? (db.auth.signedIn ? null : 'unauthorized');
      if (failure === 'network') return HttpResponse.error();
      if (failure === 'unauthorized') {
        return HttpResponse.json(
          { error: { code: 'INVALID_REFRESH_TOKEN', message: 'Sessão inválida.' } },
          { status: 401 },
        );
      }
      return HttpResponse.json({
        access_token: MOCK_ACCESS_TOKEN,
        token_type: 'Bearer',
        expires_in: 900,
      });
    }),
  );
  return spy;
}

/**
 * O que há no cache de quem estava logado: tudo, menos o que a tela de entrar lê sem sessão, o modo do
 * cadastro (FE-111), as contas do aparelho (FE-173) e a chave de acesso (FE-160).
 */
export const userQueries = (queryClient: QueryClient) =>
  queryClient.getQueryCache().findAll({
    predicate: ({ queryKey }) =>
      ![keys.registration, keys.deviceAccounts, keys.passkeySupport, keys.passkeyOptions].some(
        (key) => queryKey.join() === key.join(),
      ),
  });

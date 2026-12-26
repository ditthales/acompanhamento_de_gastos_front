import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api } from '@/api/client';
import { isApiError } from '@/api/errors';
import { keys } from '@/api/keys';
import { leaveApp } from '@/lib/leave-app';
import { z } from '@/lib/zod';
import { safeReturnUrl } from '../lib/return-url';
import type { OAuthConsentResult, OAuthRequest } from '../types';

/** Por que não dá para autorizar: o pedido acabou, ou a pessoa não pode dar acesso ao espaço. */
export type ConsentBlock = 'gone' | 'no-access' | 'viewer';

export function blockOf(error: unknown): ConsentBlock | null {
  if (!isApiError(error)) return null;
  if (error.code === 'WORKSPACE_NOT_FOUND') return 'no-access';
  if (error.code === 'FORBIDDEN') return 'viewer';
  return error.code === 'NOT_FOUND' ? 'gone' : null;
}

/**
 * Um pedido de autorização (BE-165) e a resposta a ele, que só pode ser dada uma vez. Depois dela o
 * navegador vai para a URL que a API devolveu, e só para ela.
 */
export function useConsent(param: string | null) {
  const id = z.uuid().safeParse(param).data ?? null;
  const request = useQuery({
    queryKey: keys.oauthRequest(id ?? ''),
    queryFn: ({ signal }) =>
      api.get<OAuthRequest>(`/v1/oauth/requests/${encodeURIComponent(id!)}`, { signal }),
    enabled: id !== null,
    // Respondido, ele deixa de existir: buscar de novo trocaria a despedida por um erro.
    staleTime: Infinity,
    gcTime: 0,
  });

  const [answer, setAnswer] = useState<{ approve: boolean; leaving: boolean } | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [unsafe, setUnsafe] = useState(false);
  /** O segundo clique chega antes de o botão desligar na tela. */
  const sent = useRef(false);

  const respond = async (approve: boolean) => {
    if (sent.current || id === null) return;
    sent.current = true;
    setFailure(null);
    setAnswer({ approve, leaving: false });
    try {
      const { redirect_to } = await api.post<OAuthConsentResult>('/v1/oauth/consent', {
        request_id: id,
        approve,
      });
      const target = safeReturnUrl(redirect_to, request.data?.redirect_host);
      if (target === null) {
        setUnsafe(true);
        return;
      }
      setAnswer({ approve, leaving: true });
      leaveApp(target);
    } catch (error) {
      sent.current = false;
      setAnswer(null);
      setFailure(error);
    }
  };

  return {
    request,
    blocked: id === null ? 'gone' : (blockOf(failure) ?? blockOf(request.error)),
    answer,
    failure,
    unsafe,
    respond,
  };
}

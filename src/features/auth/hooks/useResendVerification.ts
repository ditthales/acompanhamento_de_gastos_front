import { useMutation } from '@tanstack/react-query';
import { api } from '@/api/client';
import { errorMessage, isApiError } from '@/api/errors';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { DEFAULT_RETRY_AFTER, formatCountdown, useCountdown } from './useCountdown';

/**
 * Reenvia o link de confirmação (FE-113) ao usuário logado. O servidor aceita um por minuto e cinco
 * por dia (BE-148); `waitFor` são os segundos até poder pedir de novo.
 */
export function useResendVerification(email: string) {
  const [waitFor, startWait] = useCountdown();
  const resend = useMutation({
    mutationFn: () => api.post<void>('/v1/me/email/resend'),
    onSuccess: () => {
      startWait(DEFAULT_RETRY_AFTER);
      toast.success(t('auth.verify.sent', { email }));
    },
    onError: (error) => {
      if (isApiError(error) && error.code === 'RATE_LIMITED') {
        const seconds = error.retryAfter ?? DEFAULT_RETRY_AFTER;
        startWait(seconds);
        toast.error(t('auth.verify.retryIn', { time: formatCountdown(seconds) }), {
          title: t('auth.forgot.rateLimited'),
        });
      } else {
        toast.error(errorMessage(error));
      }
    },
  });
  return { send: () => resend.mutate(), sending: resend.isPending, waitFor };
}

import { Button, type ButtonProps } from '@mantine/core';
import { t } from '@/i18n/pt-BR';
import { formatCountdown } from '../hooks/useCountdown';
import { useResendVerification } from '../hooks/useResendVerification';

/** "Reenviar" o link de confirmação, com a contagem até poder pedir outro (FE-113). */
export function ResendVerificationButton({
  email,
  label = t('auth.verify.resend'),
  ...props
}: { email: string; label?: string } & Omit<ButtonProps, 'loading' | 'disabled' | 'children'>) {
  const { send, sending, waitFor } = useResendVerification(email);
  return (
    <Button {...props} loading={sending} disabled={sending || waitFor > 0} onClick={send}>
      {waitFor > 0 ? t('auth.verify.resendIn', { time: formatCountdown(waitFor) }) : label}
    </Button>
  );
}

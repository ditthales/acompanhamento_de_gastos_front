import { Button, Container, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import { IconPlugConnectedX, IconWifiOff } from '@tabler/icons-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { t } from '@/i18n/pt-BR';
import { useSession } from '../session';
import classes from './ServerUnavailable.module.css';

function subscribeOnline(listener: () => void) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}
/** `navigator.onLine` só garante o `false`: com `true`, a culpa pode ser do servidor ou da rede. */
const useOffline = () => useSyncExternalStore(subscribeOnline, () => !navigator.onLine);

function RetryButton({ compact = false }: { compact?: boolean }) {
  const session = useSession();
  const [trying, setTrying] = useState(false);
  return (
    <Button
      size={compact ? 'compact-sm' : 'sm'}
      variant={compact ? 'white' : 'filled'}
      color={compact ? 'dark' : undefined}
      flex="none"
      // Sem `loading`, que desabilita o botão e tira o foco de quem usa o teclado.
      aria-busy={trying || undefined}
      onClick={() => {
        if (trying) return;
        setTrying(true);
        void session.retry().finally(() => setTrying(false));
      }}
    >
      {trying ? t('actions.retrying') : t('actions.retry')}
    </Button>
  );
}

/**
 * O app não abriu porque o servidor não respondeu (FE-103). Fica no lugar da rota, sem mudar a URL.
 * O título recebe o foco, para o leitor de tela anunciar a troca.
 */
export function ServerUnavailable() {
  const offline = useOffline();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const TitleIcon = offline ? IconWifiOff : IconPlugConnectedX;
  return (
    <Container size={420} py="xl" component="main">
      <Stack gap="lg" align="flex-start">
        <ThemeIcon size={48} radius="xl" variant="light" color="gray" aria-hidden="true">
          <TitleIcon size={26} stroke={1.5} />
        </ThemeIcon>
        <Stack gap={4} aria-live="polite">
          <Title order={1} size="h2" ref={title} tabIndex={-1} className={classes.title}>
            {t(offline ? 'auth.unavailable.offlineTitle' : 'auth.unavailable.title')}
          </Title>
          <Text c="dimmed">
            {t(offline ? 'auth.unavailable.offlineDescription' : 'auth.unavailable.description')}
          </Text>
        </Stack>
        <RetryButton />
      </Stack>
    </Container>
  );
}

/**
 * Faixa no topo enquanto o servidor não responde e o access token já venceu (FE-103). Empurra a
 * tela e os painéis abertos para baixo, em vez de cobrir o formulário de quem está digitando.
 */
export function ServerDownBanner() {
  const offline = useOffline();
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.serverDown = '';
    return () => {
      delete root.dataset.serverDown;
    };
  }, []);
  return (
    <div className={classes.banner}>
      <Text size="sm" lh={1.3} role="alert">
        {t(offline ? 'auth.unavailable.offlineBanner' : 'auth.unavailable.banner')}
      </Text>
      <RetryButton compact />
    </div>
  );
}

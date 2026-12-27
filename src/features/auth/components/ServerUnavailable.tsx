import { Button, Container, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import { IconPlugConnectedX, IconWifiOff } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { canSave } from '@/api/persisted';
import { todayIn } from '@/lib/dates';
import { useStandalone } from '@/lib/standalone';
import { t } from '@/i18n/pt-BR';
import { useOffline } from '@/lib/useOffline';
import { isSavingEnabled } from '@/features/offline/storage';
import { useSession } from '../session';
import classes from './ServerUnavailable.module.css';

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

/** De quando é o dado mais velho que está na tela. */
function useOldestData(): number | null {
  const cache = useQueryClient().getQueryCache();
  return useSyncExternalStore(
    useCallback((listener) => cache.subscribe(listener), [cache]),
    () => {
      const times = cache
        .findAll({ type: 'active' })
        .filter(({ queryKey, state }) => state.data !== undefined && canSave(queryKey))
        .map(({ state }) => state.dataUpdatedAt);
      return times.length > 0 ? Math.min(...times) : null;
    },
  );
}

/** "hoje, 14:32" ou "26/12, 14:32". */
function formatWhen(at: number, timeZone: string | undefined): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit' });
  if (todayIn(timeZone, date) === todayIn(timeZone)) return t('auth.unavailable.today', { time });
  return `${date.toLocaleDateString('pt-BR', { timeZone, day: '2-digit', month: '2-digit' })}, ${time}`;
}

/**
 * Faixa no topo enquanto o servidor não responde e o access token já venceu (FE-103). Empurra a
 * tela e os painéis abertos para baixo, em vez de cobrir o formulário de quem está digitando. No app
 * instalado, aparece assim que falta conexão e diz de quando são os dados (FE-156).
 */
export function ServerDownBanner({ consulting }: { consulting: boolean }) {
  const offline = useOffline();
  const installed = useStandalone();
  const updatedAt = useOldestData();
  const reason = t(offline ? 'auth.unavailable.offlineShort' : 'auth.unavailable.downShort');
  const { user, role, archived } = useSession();
  // Só o lançamento novo funciona sem conexão (FE-157).
  const canAdd = isSavingEnabled() && role !== 'viewer' && !archived;
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.serverDown = '';
    return () => {
      delete root.dataset.serverDown;
    };
  }, []);
  return (
    <div className={classes.banner}>
      {installed && updatedAt !== null ? (
        <div role="alert">
          <Text size="sm" lh={1.3} fw={600}>
            {consulting
              ? t(canAdd ? 'auth.unavailable.readsAndAdds' : 'auth.unavailable.onlyReads', {
                  reason,
                })
              : reason}
          </Text>
          <Text size="sm" lh={1.3}>
            {consulting
              ? t('auth.unavailable.savedAt', { when: formatWhen(updatedAt, user?.timezone) })
              : t('auth.unavailable.typing')}
          </Text>
        </div>
      ) : (
        <Text size="sm" lh={1.3} role="alert">
          {t(offline ? 'auth.unavailable.offlineBanner' : 'auth.unavailable.banner')}
        </Text>
      )}
      <RetryButton compact />
    </div>
  );
}

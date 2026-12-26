import { ActionIcon, Kbd, UnstyledButton } from '@mantine/core';
import { IconSearch } from '@tabler/icons-react';
import { useEffect, useEffectEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { t } from '@/i18n/pt-BR';
import classes from './Search.module.css';

/** O campo da página `/busca`, que o botão e o atalho focam quando ela já está aberta. */
export const HISTORY_SEARCH_ID = 'busca-no-historico';

const TYPING = 'input, textarea, select, [contenteditable="true"], [role="dialog"]';

/**
 * Busca no cabeçalho (FE-120): abre `/busca` ou, já nela, volta ao campo. Atalhos `/` e `Ctrl K`
 * (`⌘ K`), que não valem enquanto se digita num campo nem com um diálogo aberto.
 */
export function SearchTrigger() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const open = () => {
    if (pathname !== '/busca') {
      void navigate('/busca');
      return;
    }
    const field = document.getElementById(HISTORY_SEARCH_ID);
    if (field instanceof HTMLInputElement) {
      field.focus();
      field.select();
    }
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const slash = event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey;
    const modK = event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey);
    if (!slash && !modK) return;
    if (event.target instanceof Element && event.target.closest(TYPING)) return;
    event.preventDefault();
    open();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  return (
    <>
      <UnstyledButton
        className={classes.trigger}
        visibleFrom="md"
        onClick={open}
        aria-keyshortcuts="/ Control+K"
      >
        <IconSearch size={16} aria-hidden="true" />
        {t('search.trigger')}
        <Kbd size="xs" aria-hidden="true">
          /
        </Kbd>
      </UnstyledButton>
      <ActionIcon
        hiddenFrom="md"
        variant="subtle"
        color="gray"
        size={34}
        aria-label={t('search.trigger')}
        onClick={open}
      >
        <IconSearch size={20} aria-hidden="true" />
      </ActionIcon>
    </>
  );
}

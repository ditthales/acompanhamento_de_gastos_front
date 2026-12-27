import { Anchor } from '@mantine/core';
import { IconArrowLeft } from '@tabler/icons-react';
import type { MouseEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { t } from '@/i18n/pt-BR';
import { previousPage } from '@/lib/history-trail';
import classes from './BackLink.module.css';

const pathOf = (href: string) => href.split('?')[0];

/**
 * Volta para a tela anterior do app, na mesma posição do histórico, ou para a tela mãe de quem abriu o
 * endereço direto (FE-151). O texto só leva o nome da tela mãe quando é para ela que se vai.
 */
export function BackLink({ to, children }: { to: string; children: string }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const previous = previousPage(pathname);
  const toParent = !previous || pathOf(previous.href) === pathOf(to);

  const goBack = (event: MouseEvent) => {
    // Abrir em outra aba continua sendo um link comum.
    const plain = !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
    if (!previous || !plain) return;
    event.preventDefault();
    void navigate(-previous.steps);
  };

  return (
    <Anchor
      component={Link}
      to={previous?.href ?? to}
      onClick={goBack}
      size="sm"
      className={classes.back}
    >
      <IconArrowLeft size={16} aria-hidden="true" />
      {toParent ? children : t('actions.back')}
    </Anchor>
  );
}

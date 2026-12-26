import { t } from '@/i18n/pt-BR';
import classes from './DemoBanner.module.css';
import { useIsDemo } from './use-is-demo';

/**
 * Aviso no topo de todas as telas do menu na conta de demonstração (FE-148). Não dá para dispensar: a
 * conta é compartilhada, e o próximo visitante precisa ver. No celular, uma linha que abre o texto
 * completo ao tocar; o CSS mostra uma das duas formas. Sem `role="status"`, para o leitor de tela não
 * repetir o aviso a cada troca de tela.
 */
export function DemoBanner() {
  if (!useIsDemo()) return null;
  return (
    <section className={classes.banner} aria-label={t('demo.title')}>
      <p className={classes.full}>
        <strong>{t('demo.title')}.</strong> {t('demo.body')}
      </p>
      <details className={classes.short}>
        <summary>{t('demo.short')}</summary>
        <p>{t('demo.body')}</p>
      </details>
    </section>
  );
}

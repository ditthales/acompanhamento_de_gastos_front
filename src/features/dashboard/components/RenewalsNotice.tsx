import { IconChevronRight, IconRefresh } from '@tabler/icons-react';
import { Link } from 'react-router';
import { MoneyText } from '@/components/MoneyText';
import { renewsInText, useRenewals } from '@/features/recurring/hooks/useRenewals';
import { intervalText } from '@/features/recurring/lib/interval';
import { t } from '@/i18n/pt-BR';
import { formatDate } from '@/lib/dates';
import classes from './RenewalsNotice.module.css';

/**
 * As assinaturas não mensais perto de renovar (FE-189, D-062 do backend), de qualquer ciclo do espaço. Fica à vista
 * até a renovação passar, ser paga ou apagada: por isso não tem botão de dispensar.
 */
export function RenewalsNotice() {
  const renewals = useRenewals();
  if (renewals.length === 0) return null;
  return (
    <ul className={classes.list} aria-label={t('dashboard.renewals')}>
      {renewals.map((r) => (
        <li key={r.template_id}>
          <Link
            to={`/cadastros/recorrentes?editar=${encodeURIComponent(r.template_id)}`}
            className={classes.link}
          >
            <IconRefresh size={20} stroke={1.6} aria-hidden="true" className={classes.icon} />
            <span className={classes.body}>
              <span className={classes.name}>{r.description}</span>{' '}
              <span className={classes.when}>{renewsInText(r.days)}</span>{' '}
              <span className={classes.detail}>
                <span>{formatDate(r.renews_on)}</span> <span>{intervalText(r)}</span>
              </span>
            </span>{' '}
            <MoneyText cents={r.amount_cents} className={classes.amount} />
            <IconChevronRight
              size={18}
              stroke={1.6}
              aria-hidden="true"
              className={classes.chevron}
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}

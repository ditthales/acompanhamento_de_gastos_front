import { ActionIcon, Button, Menu, Skeleton } from '@mantine/core';
import {
  IconBuildingBank,
  IconDots,
  IconMinus,
  IconPencil,
  IconPlus,
  IconX,
} from '@tabler/icons-react';
import { useState } from 'react';
import { errorMessage } from '@/api/errors';
import { toast } from '@/components/Toast';
import { useCycleSummary } from '@/features/cycles/api';
import { t } from '@/i18n/pt-BR';
import { formatMoney } from '@/lib/money';
import {
  useBankBalanceToast,
  useChangeBankBalance,
  type BankBalanceChange,
} from '../hooks/useBankBalance';
import classes from './BankBalance.module.css';
import { BankBalanceDialog, type BankBalanceMode } from './BankBalanceDialog';

/**
 * Saldo no banco (FE-161, D-034), no topo das receitas do checklist: o valor, com "Tirar" e "Somar" à
 * vista. Marcar um item do checklist já move o saldo, então os botões são para o resto. Não é item da
 * lista: não se marca nem fica pendente. Só o ciclo atual muda; os outros mostram o valor, se houver.
 */
export function BankBalance({ cycleId, canEdit }: { cycleId: string; canEdit: boolean }) {
  const summary = useCycleSummary(cycleId);
  const change = useChangeBankBalance(cycleId);
  const notify = useBankBalanceToast(cycleId);
  const [mode, setMode] = useState<BankBalanceMode | null>(null);

  // O erro do resumo já aparece no "Resumo do mês".
  if (!summary.data) {
    return canEdit && summary.isPending ? <Skeleton height={64} mt="xs" /> : null;
  }
  const balance = summary.data.bank_balance_cents;
  if (balance === null && !canEdit) return null;

  const stopUsing = () => {
    const body: BankBalanceChange = { kind: 'set', cents: null };
    change.mutate(body, {
      onSuccess: () => notify(body, balance),
      onError: (error) => toast.error(errorMessage(error)),
    });
  };

  return (
    <div className={classes.root} role="group" aria-label={t('dashboard.bank.title')}>
      <IconBuildingBank size={20} className={classes.icon} aria-hidden="true" />
      <span className={classes.name}>{t('dashboard.bank.title')}</span>
      {balance === null ? (
        <>
          <span className={classes.hint}>{t('dashboard.bank.empty')}</span>
          <div className={classes.actions}>
            <Button size="compact-sm" variant="light" onClick={() => setMode('set')}>
              {t('dashboard.bank.inform')}
            </Button>
          </div>
        </>
      ) : (
        <span className={classes.amount} data-negative={balance < 0 || undefined}>
          {formatMoney(balance)}
        </span>
      )}
      {balance !== null && canEdit && (
        <>
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <ActionIcon
                className={classes.menu}
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={t('dashboard.bank.options')}
              >
                <IconDots size={16} aria-hidden="true" />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item
                leftSection={<IconPencil size={16} aria-hidden="true" />}
                onClick={() => setMode('set')}
              >
                {t('dashboard.bank.correct')}
              </Menu.Item>
              <Menu.Item
                leftSection={<IconX size={16} aria-hidden="true" />}
                disabled={change.isPending}
                onClick={stopUsing}
              >
                {t('dashboard.bank.stop')}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
          <div className={classes.actions}>
            <Button
              size="compact-sm"
              variant="default"
              leftSection={<IconMinus size={14} aria-hidden="true" />}
              aria-label={t('dashboard.bank.takeLabel')}
              onClick={() => setMode('take')}
            >
              {t('dashboard.bank.take')}
            </Button>
            <Button
              size="compact-sm"
              variant="default"
              leftSection={<IconPlus size={14} aria-hidden="true" />}
              aria-label={t('dashboard.bank.addLabel')}
              onClick={() => setMode('add')}
            >
              {t('dashboard.bank.add')}
            </Button>
          </div>
        </>
      )}
      <BankBalanceDialog
        cycleId={cycleId}
        mode={mode}
        balance={balance}
        onClose={() => setMode(null)}
        onSaved={(saved) => notify(saved, balance)}
      />
    </div>
  );
}

import { Loader, VisuallyHidden } from '@mantine/core';
import { IconCheck } from '@tabler/icons-react';
import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { errorMessage } from '@/api/errors';
import { MoneyInput } from '@/components/MoneyInput';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { formatMoneyInput } from '@/lib/money';
import { useSaveBudget } from '../api';
import classes from './Budgets.module.css';

export interface BudgetInputProps {
  categoryId: string;
  name: string;
  /** Ciclo do limite, ou `null` para o que vale em todos. */
  cycleId: string | null;
  /** O limite gravado neste escopo, ou `null` sem limite. */
  saved: number | null;
  /** Limite padrão, que aparece como sugestão no campo vazio de um ciclo. */
  fallback: number | null;
  /** Mudar para outro número põe o foco no campo (a categoria acabou de ser escolhida). */
  focusToken: number;
  /** Chamado quando a pessoa grava, para a linha continuar na tela mesmo sem limite. */
  onCommit: () => void;
}

/**
 * Campo do limite (FE-090): grava ao sair ou com Enter, e Esc desfaz. Vazio apaga o limite. Se a API
 * recusar, volta o valor que estava gravado e avisa.
 */
export function BudgetInput({
  categoryId,
  name,
  cycleId,
  saved,
  fallback,
  focusToken,
  onCommit,
}: BudgetInputProps) {
  const save = useSaveBudget(categoryId, cycleId);
  const [draft, setDraft] = useState(saved);
  // O último valor mandado gravar: sair do campo sem mudar nada não chama a API.
  const [committed, setCommitted] = useState(saved);
  const [editing, setEditing] = useState(false);
  const [revision, setRevision] = useState(0);

  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusToken > 0) field.current?.focus();
  }, [focusToken]);

  // Valor novo do servidor (ou "voltar ao padrão"): entra no campo, menos enquanto se digita.
  const [seen, setSeen] = useState(saved);
  if (saved !== seen) {
    setSeen(saved);
    setCommitted(saved);
    if (!editing) setDraft(saved);
  }

  const revert = (value: number | null) => {
    setDraft(value);
    setRevision((r) => r + 1);
  };

  const commit = (text: string) => {
    // Texto que não é um valor: o campo já mostra o erro, e nada é gravado.
    if (draft === null && text.trim() !== '') return;
    if (draft === committed) return;
    const before = saved;
    setCommitted(draft);
    onCommit();
    save.mutate(draft, {
      onError: (error) => {
        setCommitted(before);
        revert(before);
        toast.error(t('budgets.saveError', { name, reason: errorMessage(error) }));
      },
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      setEditing(false);
      commit(event.currentTarget.value);
    }
    if (event.key === 'Escape') revert(committed);
  };

  const done = save.isSuccess && !editing;
  return (
    <div className={classes.input}>
      <MoneyInput
        ref={field}
        aria-label={t('budgets.inputLabel', { name })}
        value={draft}
        onChange={(cents) => {
          setEditing(true);
          setDraft(cents);
        }}
        onBlur={(event: FocusEvent<HTMLInputElement>) => {
          setEditing(false);
          commit(event.currentTarget.value);
        }}
        onKeyDown={onKeyDown}
        revision={revision}
        compactPreview
        placeholder={fallback === null ? t('budgets.noLimit') : formatMoneyInput(fallback)}
        leftSection="R$"
        leftSectionPointerEvents="none"
        rightSection={
          save.isPending ? (
            <Loader size={14} aria-hidden="true" />
          ) : done ? (
            <IconCheck size={16} className={classes.saved} aria-hidden="true" />
          ) : null
        }
        rightSectionPointerEvents="none"
      />
      <VisuallyHidden role="status">
        {done ? t(saved === null ? 'budgets.removed' : 'budgets.saved', { name }) : ''}
      </VisuallyHidden>
    </div>
  );
}

import { Button, Input, TextInput } from '@mantine/core';
import { IconCheck, IconCopy } from '@tabler/icons-react';
import { useId, useRef, useState } from 'react';
import { t } from '@/i18n/pt-BR';
import classes from './Agents.module.css';

/**
 * Um texto para levar a outro lugar. Se o navegador não deixar copiar, o texto fica selecionado para
 * copiar à mão, e isso também conta em `onCopied`.
 */
export function CopyField({
  label,
  value,
  onCopied,
}: {
  label: string;
  value: string;
  onCopied?: () => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState('copied');
      onCopied?.();
    } catch {
      setState('failed');
      input.current?.focus();
      input.current?.select();
    }
  };

  return (
    <div className={classes.copy}>
      <Input.Label htmlFor={id} className={classes.copyLabel}>
        {label}
      </Input.Label>
      <TextInput
        ref={input}
        id={id}
        value={value}
        readOnly
        spellCheck={false}
        onFocus={(event) => event.currentTarget.select()}
        onCopy={() => {
          setState('copied');
          onCopied?.();
        }}
        error={state === 'failed' && t('agents.copy.failed')}
      />
      <Button
        variant="default"
        leftSection={
          state === 'copied' ? (
            <IconCheck size={16} aria-hidden="true" />
          ) : (
            <IconCopy size={16} stroke={1.6} aria-hidden="true" />
          )
        }
        aria-label={t('agents.copy.label', { name: label })}
        onClick={() => void copy()}
      >
        {t(state === 'copied' ? 'agents.copy.done' : 'agents.copy.action')}
      </Button>
      <span className={classes.srOnly} role="status">
        {state === 'copied' && t('agents.copy.done')}
      </span>
    </div>
  );
}

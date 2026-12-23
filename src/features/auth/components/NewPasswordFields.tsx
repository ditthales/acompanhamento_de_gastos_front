import { PasswordInput } from '@mantine/core';
import { useId, useState } from 'react';
import type { UseFormRegisterReturn } from 'react-hook-form';
import { t } from '@/i18n/pt-BR';

interface Field {
  input: UseFormRegisterReturn;
  error: string | undefined;
}

/** Senha nova e confirmação (cadastro e troca da senha). Um botão só mostra as duas. */
export function NewPasswordFields({
  label,
  password,
  confirm,
}: {
  label: string;
  password: Field;
  confirm: Field;
}) {
  const [visible, setVisible] = useState(false);
  // O `PasswordInput` do Mantine não liga o erro ao campo (`aria-invalid`, `aria-describedby`).
  const ids = useId();
  const a11y = (name: string, error: string | undefined, describedBy?: string) => {
    const errorId = `${ids}-${name}-error`;
    return {
      'aria-invalid': Boolean(error) || undefined,
      'aria-describedby':
        [error ? errorId : null, describedBy].filter(Boolean).join(' ') || undefined,
      errorProps: { id: errorId },
    };
  };
  return (
    <>
      <PasswordInput
        label={label}
        description={t('auth.signUp.passwordHint')}
        autoComplete="new-password"
        required
        visible={visible}
        onVisibilityChange={setVisible}
        visibilityToggleFocusable
        visibilityToggleButtonProps={{
          'aria-label': t('auth.signUp.showPassword'),
          'aria-pressed': visible,
        }}
        descriptionProps={{ id: `${ids}-password-hint` }}
        {...a11y('password', password.error, `${ids}-password-hint`)}
        error={password.error}
        {...password.input}
      />
      <PasswordInput
        label={t('auth.signUp.confirm')}
        autoComplete="new-password"
        required
        visible={visible}
        onVisibilityChange={setVisible}
        {...a11y('confirm', confirm.error)}
        error={confirm.error}
        {...confirm.input}
      />
    </>
  );
}

import { ActionIcon, Button, Group, Skeleton, Stack, Text, Title } from '@mantine/core';
import { IconPencil, IconPlus } from '@tabler/icons-react';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { errorMessage } from '@/api/errors';
import { t } from '@/i18n/pt-BR';
import classes from './Onboarding.module.css';

export interface Entry<T> {
  id: string;
  name: string;
  detail?: string | null;
  color?: string | null;
  value: T;
}

export interface Suggestion<S> {
  label: string;
  initial: S;
}

/** O que o formulário aberto mostra: um item a editar ou um novo, talvez já preenchido. */
export interface FormTarget<T, S> {
  title: string;
  value: T | null;
  initial?: S;
}

export interface EntryStepProps<T, S> {
  query: { isLoadingError: boolean; error: unknown; refetch: () => unknown };
  /** `undefined` enquanto carrega. */
  entries: Entry<T>[] | undefined;
  listLabel: string;
  suggestions: Suggestion<S>[];
  /** Botão que abre o formulário em branco. */
  addLabel: string;
  newTitle: string;
  renderForm: (target: FormTarget<T, S>, close: () => void) => ReactNode;
  /** Resumo abaixo da lista (ex.: somas dos recorrentes). */
  summary?: ReactNode;
  /** Voltar e Continuar; some com o formulário aberto, para nada digitado se perder. */
  footer: ReactNode;
}

/**
 * Um passo de cadastro do primeiro acesso (FE-014): o que já foi cadastrado (com editar), as
 * sugestões de um clique e o formulário da tela de cadastro, aberto no lugar delas. Cada item é
 * salvo na hora.
 */
export function EntryStep<T, S>({
  query,
  entries,
  listLabel,
  suggestions,
  addLabel,
  newTitle,
  renderForm,
  summary,
  footer,
}: EntryStepProps<T, S>) {
  const [target, setTarget] = useState<FormTarget<T, S> | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  // O foco acompanha: abre no primeiro campo e, ao fechar, volta para o botão de adicionar.
  const open = target !== null;
  useEffect(() => {
    if (open) formRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    else if (wasOpen.current) addRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  if (query.isLoadingError) {
    return (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">{errorMessage(query.error)}</Text>
        <Button variant="default" onClick={() => void query.refetch()}>
          {t('actions.retry')}
        </Button>
        {footer}
      </Stack>
    );
  }
  if (!entries) return <Skeleton height={120} role="status" aria-label={t('app.loading')} />;

  if (target) {
    return (
      <div className={classes.formPanel} ref={formRef}>
        <Title order={3} size="h5" mb="md">
          {target.title}
        </Title>
        {renderForm(target, () => setTarget(null))}
      </div>
    );
  }

  return (
    <Stack gap="lg">
      {entries.length > 0 && (
        <Stack gap="xs">
          <ul className={classes.entries} aria-label={listLabel}>
            {entries.map((entry) => (
              <li
                key={entry.id}
                className={classes.entry}
                style={
                  entry.color ? ({ '--entry-color': entry.color } as CSSProperties) : undefined
                }
              >
                <div className={classes.entryBody}>
                  <Text fw={600}>{entry.name}</Text>
                  {entry.detail && (
                    <Text size="sm" c="dimmed">
                      {entry.detail}
                    </Text>
                  )}
                </div>
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  aria-label={t('registry.edit', { name: entry.name })}
                  onClick={() =>
                    setTarget({
                      title: t('registry.edit', { name: entry.name }),
                      value: entry.value,
                    })
                  }
                >
                  <IconPencil size={18} aria-hidden="true" />
                </ActionIcon>
              </li>
            ))}
          </ul>
          {summary}
        </Stack>
      )}
      <Group gap="xs">
        {suggestions.map(({ label, initial }) => (
          <Button
            key={label}
            variant="default"
            size="sm"
            onClick={() => setTarget({ title: newTitle, value: null, initial })}
          >
            {label}
          </Button>
        ))}
        <Button
          ref={addRef}
          variant="light"
          size="sm"
          leftSection={<IconPlus size={16} aria-hidden="true" />}
          onClick={() => setTarget({ title: newTitle, value: null })}
        >
          {addLabel}
        </Button>
      </Group>
      {footer}
    </Stack>
  );
}

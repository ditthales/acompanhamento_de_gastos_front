import { Button, Stack, Text, ThemeIcon, Title } from '@mantine/core';
import { IconInbox } from '@tabler/icons-react';
import type { ReactNode } from 'react';

export interface EmptyStateProps {
  title: string;
  description?: ReactNode;
  /** Ícone do Tabler (padrão: caixa vazia). */
  icon?: ReactNode;
  /** Ação principal: botão com texto e clique, ou um nó pronto (ex.: um link). */
  action?: { label: string; onClick: () => void } | ReactNode;
  /** Nível do título, para encaixar na hierarquia da tela. Padrão 2. */
  headingOrder?: 2 | 3 | 4;
}

function isButtonAction(action: EmptyStateProps['action']): action is {
  label: string;
  onClick: () => void;
} {
  return typeof action === 'object' && action !== null && 'onClick' in action && 'label' in action;
}

/** Estado vazio de lista ou tela: ícone, texto e a ação principal. */
export function EmptyState({
  title,
  description,
  icon,
  action,
  headingOrder = 2,
}: EmptyStateProps) {
  return (
    <Stack align="center" gap="xs" py="xl" px="md" ta="center">
      <ThemeIcon size={56} radius="xl" variant="light" color="gray" aria-hidden="true">
        {icon ?? <IconInbox size={30} stroke={1.5} />}
      </ThemeIcon>
      <Title order={headingOrder} size="h4">
        {title}
      </Title>
      {description && (
        <Text c="dimmed" size="sm" maw={420}>
          {description}
        </Text>
      )}
      {isButtonAction(action) ? (
        <Button mt="xs" onClick={action.onClick}>
          {action.label}
        </Button>
      ) : (
        action
      )}
    </Stack>
  );
}

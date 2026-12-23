import { Anchor, Container, Stack, Text, Title } from '@mantine/core';
import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router';
import classes from './AuthFrame.module.css';

/** Moldura das telas sem menu: entrar, cadastro, senha e confirmação do e-mail. */
export function AuthFrame({
  title,
  subtitle,
  focusTitle = false,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  /** O título recebe o foco ao aparecer: para o passo que troca a tela sem mudar de rota. */
  focusTitle?: boolean;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusTitle) ref.current?.focus();
  }, [focusTitle]);
  return (
    <Container size={420} py="xl" component="main">
      <Stack gap="lg">
        <Stack gap={4}>
          <Title order={1} ref={ref} tabIndex={-1} className={classes.title}>
            {title}
          </Title>
          {subtitle && <Text c="dimmed">{subtitle}</Text>}
        </Stack>
        {children}
      </Stack>
    </Container>
  );
}

/** Link de saída, centralizado no fim da tela. */
export function AuthLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Anchor component={Link} to={to} ta="center">
      {children}
    </Anchor>
  );
}

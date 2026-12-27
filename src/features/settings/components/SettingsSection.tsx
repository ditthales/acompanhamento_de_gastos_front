import { Grid, Stack, Text, Title } from '@mantine/core';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import classes from './SettingsSection.module.css';

/**
 * Uma seção de `/configuracoes`: no computador, título e explicação à esquerda e o formulário à
 * direita; no celular, um embaixo do outro. A explicação diz o efeito da seção antes do botão.
 */
export function SettingsSection({
  title,
  description,
  children,
  aside,
  id,
  ready = true,
}: {
  title: string;
  description: ReactNode;
  children: ReactNode;
  /** Algo além da explicação na coluna da esquerda (ex.: como o nome aparece). */
  aside?: ReactNode;
  /** Para um link levar direto à seção (`/configuracoes#id`). */
  id?: string;
  /** O que vem acima já carregou? Antes disso, a seção ainda desce. */
  ready?: boolean;
}) {
  const headingId = useId();
  const section = useRef<HTMLElement>(null);
  const { hash } = useLocation();
  useEffect(() => {
    if (ready && id && hash === `#${id}`) section.current?.scrollIntoView();
  }, [ready, id, hash]);
  return (
    <section ref={section} id={id} aria-labelledby={headingId} className={classes.section}>
      <Grid columnGap={{ base: 'md', md: 48 }} rowGap="md">
        <Grid.Col span={{ base: 12, md: 4 }}>
          <Stack gap={6}>
            <Title order={2} size="h4" id={headingId}>
              {title}
            </Title>
            <Text size="sm" c="dimmed" maw={320}>
              {description}
            </Text>
            {aside}
          </Stack>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 8 }}>
          <div className={classes.body}>{children}</div>
        </Grid.Col>
      </Grid>
    </section>
  );
}

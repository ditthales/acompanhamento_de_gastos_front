import { Anchor, Button, Skeleton, Stack, Text, Title } from '@mantine/core';
import { IconArrowLeft, IconKey } from '@tabler/icons-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { errorMessage } from '@/api/errors';
import { useCan } from '@/features/auth/guards';
import { useSession } from '@/features/auth/session';
import { DemoNotice } from '@/features/demo/DemoNotice';
import { useIsDemo } from '@/features/demo/use-is-demo';
import { t } from '@/i18n/pt-BR';
import { agentServerUrl, useAgentGrants } from '../api';
import classes from '../components/Agents.module.css';
import { CopyField } from '../components/CopyField';
import { CreateTokenDialog } from '../components/CreateTokenDialog';
import { GrantList } from '../components/GrantList';

/** Onde o Claude lista e adiciona conectores (conferido na documentação em 2026-12-26). */
const CLAUDE_CONNECTORS = 'https://claude.ai/customize/connectors';

/**
 * Agentes de IA (`/configuracoes/agentes`, FE-122): quem lê este espaço, como conectar o Claude e como
 * criar um token. O e-mail de aviso do backend leva para cá.
 */
export function AgentsPage() {
  const { workspaceId } = useSession();
  const canConnect = useCan('editor');
  const isDemo = useIsDemo();

  return (
    <Stack gap="xl" className={classes.page}>
      <Stack gap="xs">
        <Anchor component={Link} to="/configuracoes" size="sm" className={classes.back}>
          <IconArrowLeft size={16} aria-hidden="true" />
          {t('agents.back')}
        </Anchor>
        <Title order={1} size="h2">
          {t('agents.title')}
        </Title>
        {!isDemo && (
          <Text>
            {t('agents.intro')} {t('agents.privacy')}
          </Text>
        )}
      </Stack>
      {isDemo ? (
        <DemoNotice homeLink />
      ) : canConnect && workspaceId ? (
        <Connected serverUrl={agentServerUrl(workspaceId)} />
      ) : (
        <Text>{t('agents.viewer')}</Text>
      )}
    </Stack>
  );
}

function Connected({ serverUrl }: { serverUrl: string }) {
  const grants = useAgentGrants();
  const [creating, setCreating] = useState(false);
  const [beforeLink, afterLink] = t('agents.connect.open').split('{link}');

  let list;
  if (grants.data) {
    list =
      grants.data.length > 0 ? (
        <GrantList grants={grants.data} />
      ) : (
        <Text c="dimmed">{t('agents.list.empty')}</Text>
      );
  } else if (grants.isError) {
    list = (
      <Stack gap="sm" align="flex-start">
        <Text role="alert">
          {t('agents.list.loadError')} {errorMessage(grants.error)}
        </Text>
        <Button variant="default" onClick={() => void grants.refetch()}>
          {t('actions.retry')}
        </Button>
      </Stack>
    );
  } else {
    list = (
      <Stack gap="sm" role="status" aria-label={t('app.loading')}>
        <Skeleton height={56} />
        <Skeleton height={56} />
      </Stack>
    );
  }

  return (
    <>
      <section aria-labelledby="grants-title">
        <h2 id="grants-title" className={classes.sectionTitle}>
          {t('agents.list.title')}
        </h2>
        {list}
      </section>

      <section aria-labelledby="connect-title">
        <h2 id="connect-title" className={classes.sectionTitle}>
          {t('agents.connect.title')}
        </h2>
        <Stack gap="md">
          <CopyField label={t('agents.connect.address')} value={serverUrl} />
          <ol className={classes.steps}>
            <li>
              {beforeLink}
              <Anchor href={CLAUDE_CONNECTORS} target="_blank" rel="noreferrer" inherit>
                {t('agents.connect.openLink')}
              </Anchor>
              {afterLink}
            </li>
            <li>{t('agents.connect.paste')}</li>
            <li>{t('agents.connect.authorize')}</li>
          </ol>
        </Stack>
      </section>

      <section aria-labelledby="token-title">
        <h2 id="token-title" className={classes.sectionTitle}>
          {t('agents.token.title')}
        </h2>
        <Text size="sm" c="dimmed" mb="sm">
          {t('agents.token.hint')}
        </Text>
        <Button
          variant="default"
          leftSection={<IconKey size={16} stroke={1.6} aria-hidden="true" />}
          onClick={() => setCreating(true)}
        >
          {t('agents.token.action')}
        </Button>
      </section>

      {creating && <CreateTokenDialog serverUrl={serverUrl} onClose={() => setCreating(false)} />}
    </>
  );
}

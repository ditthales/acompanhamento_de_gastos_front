import { Alert, Anchor, Button, Center, Loader, Text } from '@mantine/core';
import { Link, useLocation, useSearchParams } from 'react-router';
import { errorMessage, isApiError } from '@/api/errors';
import { AuthFrame } from '@/features/auth/components/AuthFrame';
import { useSession } from '@/features/auth/session';
import { addAccountPath } from '@/features/auth/switch-account';
import { DemoNotice } from '@/features/demo/DemoNotice';
import { useIsDemo } from '@/features/demo/use-is-demo';
import { t } from '@/i18n/pt-BR';
import classes from '../components/Consent.module.css';
import { blockOf, useConsent } from '../hooks/useConsent';
import { isLocalHost } from '../lib/return-url';
import type { OAuthRequest } from '../types';

const returnName = (host: string) => (isLocalHost(host) ? t('agents.consent.thisDevice') : host);

/**
 * Autorizar um agente (`/autorizar?request=<id>`, FE-123). É onde alguém tentaria enganar a pessoa: o
 * domínio, que a API conferiu, vem em destaque; o nome, que o aplicativo escolheu, vem com o aviso.
 * Autorizar e Recusar têm o mesmo peso, e nenhum vem focado.
 */
export function AuthorizePage() {
  // A demonstração não dá acesso a agentes: nem busca o pedido (FE-148).
  if (useIsDemo()) {
    return (
      <AuthFrame title={t('agents.title')} focusTitle>
        <DemoNotice homeLink />
      </AuthFrame>
    );
  }
  return <Consent />;
}

function Consent() {
  const [params] = useSearchParams();
  const { request, blocked, answer, failure, unsafe, respond } = useConsent(params.get('request'));

  const problem = failure !== null && (
    <Alert color="red" role="alert">
      {errorMessage(failure, { issues: { too_many_agent_grants: t('agents.token.limit') } })}{' '}
      {isApiError(failure) && failure.code === 'BUSINESS_RULE' && <ManageAccess />}
    </Alert>
  );

  if (unsafe) {
    return (
      <AuthFrame
        key="unsafe"
        title={t('agents.consent.unsafeTitle')}
        subtitle={t('agents.consent.unsafe')}
        focusTitle
      >
        <ManageAccess />
      </AuthFrame>
    );
  }
  if (answer?.leaving) {
    return (
      <AuthFrame
        key="leaving"
        title={t(answer.approve ? 'agents.consent.approved' : 'agents.consent.refused')}
        subtitle={t('agents.consent.leaving')}
        focusTitle
      />
    );
  }
  if (blocked === 'gone') {
    return (
      <AuthFrame
        key="gone"
        title={t('agents.consent.goneTitle')}
        subtitle={t('agents.consent.gone')}
        focusTitle
      >
        <Button component={Link} to="/" variant="default" fullWidth>
          {t('agents.consent.home')}
        </Button>
      </AuthFrame>
    );
  }
  if (blocked) {
    return (
      <AuthFrame
        key="blocked"
        title={t('agents.consent.blockedTitle')}
        subtitle={t(blocked === 'viewer' ? 'agents.consent.viewer' : 'agents.consent.noAccess')}
        focusTitle
      >
        {blockOf(failure) === null && problem}
        <Button
          variant="default"
          fullWidth
          loading={answer !== null}
          onClick={() => void respond(false)}
        >
          {t('agents.consent.refuseAndReturn')}
        </Button>
        <SignedInAs />
      </AuthFrame>
    );
  }
  if (request.isError) {
    return (
      <AuthFrame
        key="error"
        title={t('agents.consent.errorTitle')}
        subtitle={errorMessage(request.error)}
        focusTitle
      >
        <Button fullWidth onClick={() => void request.refetch()}>
          {t('actions.retry')}
        </Button>
      </AuthFrame>
    );
  }
  if (!request.data) {
    return (
      <AuthFrame key="pending" title={t('agents.consent.title')}>
        <Center role="status">
          <Loader aria-label={t('app.loading')} />
        </Center>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame key="ask" title={t('agents.consent.title')} focusTitle>
      <Asker request={request.data} />
      <Details request={request.data} />
      <Text size="sm">{t('agents.consent.caution')}</Text>
      {problem}
      <div className={classes.answers}>
        {([false, true] as const).map((approve) => (
          <Button
            key={String(approve)}
            variant="default"
            size="md"
            loading={answer?.approve === approve}
            disabled={answer !== null}
            onClick={() => void respond(approve)}
          >
            {t(approve ? 'agents.consent.approve' : 'agents.consent.refuse')}
          </Button>
        ))}
      </div>
      <SignedInAs />
    </AuthFrame>
  );
}

function Asker({ request }: { request: OAuthRequest }) {
  return (
    <div className={classes.asker}>
      <strong className={classes.host}>{request.client_host}</strong>
      <Text size="sm" c="dimmed">
        {t('agents.consent.unverified', { name: request.client_name })}
      </Text>
    </div>
  );
}

function Details({ request }: { request: OAuthRequest }) {
  const writes = request.scopes.includes('finance:write');
  const rows = [
    [t('agents.consent.space'), request.workspace.name],
    [t('agents.consent.can'), t(writes ? 'agents.consent.canWrite' : 'agents.consent.canRead')],
    [t('agents.consent.howLong'), t('agents.consent.idle', { count: request.idle_days })],
    [t('agents.consent.returnsTo'), returnName(request.redirect_host)],
  ];
  return (
    <dl className={classes.details}>
      {rows.map(([term, value]) => (
        <div key={term}>
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Quem tem mais de uma conta confere em qual delas está antes de responder. */
function SignedInAs() {
  const { user } = useSession();
  const { pathname, search } = useLocation();
  return (
    <Text size="sm" c="dimmed" ta="center">
      {t('agents.consent.signedInAs', { email: user?.email ?? '' })}{' '}
      <Anchor component={Link} to={addAccountPath('/entrar', pathname + search)} inherit>
        {t('accountsHere.useOther')}
      </Anchor>
    </Text>
  );
}

const ManageAccess = () => (
  <Anchor component={Link} to="/configuracoes/agentes" inherit>
    {t('agents.settingsLink')}
  </Anchor>
);

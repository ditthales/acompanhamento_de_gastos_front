import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { db } from '@/test/db';
import { apiUrl } from '@/test/handlers';
import { SEED } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import { DISMISS_MS } from '../components/VerifyEmailBanner';
import { formatCountdown } from '../hooks/useCountdown';
import { createSessionStore, type SessionStore } from '../session-store';

const TOKEN = 'confirma-ana';
const ana = () => db.users.find((u) => u.id === SEED.user)!;

let store: SessionStore;
beforeEach(() => {
  ana().email_verified_at = null;
  db.emailVerifications = { [TOKEN]: SEED.user };
});
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  localStorage.clear();
  vi.restoreAllMocks();
});

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  return {
    user: userEvent.setup(),
    ...render(
      <StrictMode>
        <App sessionStore={store} />
      </StrictMode>,
    ),
  };
}

function countPosts(path: string) {
  const spy = { calls: 0 };
  server.events.on('request:start', ({ request }) => {
    if (request.method === 'POST' && request.url === apiUrl(path)) spy.calls += 1;
  });
  return spy;
}

const rateLimited = (path: string, seconds: number) =>
  server.use(
    http.post(apiUrl(path), () =>
      HttpResponse.json(
        { error: { code: 'RATE_LIMITED', message: 'Muitas requisições.' } },
        { status: 429, headers: { 'Retry-After': String(seconds) } },
      ),
    ),
  );

describe('/confirmar-email (FE-113)', () => {
  it('confirma ao abrir, sem login, com uma chamada só no StrictMode', async () => {
    db.auth.signedIn = false;
    const verify = countPosts('/v1/auth/email/verify');
    const { container } = renderAt(`/confirmar-email#token=${TOKEN}`);
    const title = await screen.findByRole('heading', { name: 'E-mail confirmado' });
    await waitFor(() => expect(title).toHaveFocus());
    expect(ana().email_verified_at).not.toBeNull();
    expect(verify.calls).toBe(1);
    expect(window.location.href).not.toContain(TOKEN);
    expect(await screen.findByRole('link', { name: 'Entrar' })).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('já confirmado: o mesmo link continua dando certo', async () => {
    ana().email_verified_at = '2026-12-01T12:00:00Z';
    renderAt(`/confirmar-email#token=${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'E-mail confirmado' })).toBeVisible();
    expect(await screen.findByRole('link', { name: 'Abrir o app' })).toBeVisible();
  });

  it('logado: ao abrir o app depois, o aviso não aparece', async () => {
    const { user } = renderAt(`/confirmar-email#token=${TOKEN}`);
    await screen.findByRole('heading', { name: 'E-mail confirmado' });
    await user.click(await screen.findByRole('link', { name: 'Abrir o app' }));
    await waitFor(() => expect(window.location.pathname).toMatch(/^\/ciclos\//));
    expect(screen.queryByText(/^Confirme seu e-mail/)).not.toBeInTheDocument();
  });

  it('link vencido, logado: reenvia dali mesmo', async () => {
    const resend = countPosts('/v1/me/email/resend');
    const { user, container } = renderAt('/confirmar-email#token=vencido');
    expect(await screen.findByRole('heading', { name: 'Este link não vale mais' })).toBeVisible();
    await user.click(await screen.findByRole('button', { name: 'Pedir outro link' }));
    expect(
      await screen.findByText('Link enviado para ana@exemplo.com. Olhe também o spam.'),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: /^Reenviar em (1:00|0:5\d)$/ })).toBeDisabled();
    expect(resend.calls).toBe(1);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('link vencido, sem login: entra e chega onde dá para reenviar', async () => {
    db.auth.signedIn = false;
    renderAt('/confirmar-email#token=vencido');
    await screen.findByRole('heading', { name: 'Este link não vale mais' });
    expect(
      await screen.findByRole('link', { name: 'Entrar para pedir outro link' }),
    ).toHaveAttribute('href', '/entrar?next=%2Fconfiguracoes');
  });

  it('sem token na URL: não chama a API', async () => {
    const verify = countPosts('/v1/auth/email/verify');
    renderAt('/confirmar-email');
    expect(await screen.findByRole('heading', { name: 'Abra o link do e-mail' })).toBeVisible();
    expect(verify.calls).toBe(0);
  });

  it('erro de rede: tenta de novo com o mesmo link', async () => {
    server.use(
      http.post(apiUrl('/v1/auth/email/verify'), () => HttpResponse.error(), { once: true }),
    );
    const { user } = renderAt(`/confirmar-email#token=${TOKEN}`);
    await screen.findByRole('heading', { name: 'Não deu para confirmar agora' });
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('heading', { name: 'E-mail confirmado' })).toBeVisible();
  });

  it('429: mostra quando dá para tentar de novo', async () => {
    rateLimited('/v1/auth/email/verify', 45);
    renderAt(`/confirmar-email#token=${TOKEN}`);
    expect(
      await screen.findByRole('button', { name: /^Tente de novo em 0:4\d\.$/ }),
    ).toBeDisabled();
  });
});

describe('Aviso no topo (FE-113)', () => {
  const findBanner = () => screen.findByRole('region', { name: 'Confirmação do e-mail' });
  const queryBanner = () => screen.queryByRole('region', { name: 'Confirmação do e-mail' });

  it('some ao voltar para a aba depois de confirmar em outra', async () => {
    const { container } = renderAt('/pessoas');
    expect(await findBanner()).toHaveTextContent('Confirme seu e-mail (ana@exemplo.com).');
    expect(await axe(container)).toHaveNoViolations();

    ana().email_verified_at = '2026-12-23T12:00:00Z';
    act(() => void window.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(queryBanner()).not.toBeInTheDocument());
  });

  it('dispensar esconde por 7 dias', async () => {
    const { user, unmount } = renderAt('/pessoas');
    await user.click(
      within(await findBanner()).getByRole('button', { name: 'Dispensar por 7 dias' }),
    );
    expect(queryBanner()).not.toBeInTheDocument();
    unmount();
    store.stop();

    const later = Date.now() + DISMISS_MS;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(later - 60_000);
    const { unmount: close } = renderAt('/pessoas');
    await screen.findByRole('heading', { name: 'Pessoas', level: 1 });
    expect(queryBanner()).not.toBeInTheDocument();
    close();
    store.stop();

    clock.mockReturnValue(later + 60_000);
    renderAt('/pessoas');
    expect(await findBanner()).toBeVisible();
  });

  it('429 ao reenviar: mostra quando dá para pedir de novo', async () => {
    rateLimited('/v1/me/email/resend', 42);
    const { user } = renderAt('/pessoas');
    const banner = await findBanner();
    await user.click(within(banner).getByRole('button', { name: 'Reenviar' }));
    expect(await screen.findByText('Dá para reenviar em 0:42.')).toBeVisible();
    expect(within(banner).getByRole('button', { name: /^Reenviar em 0:4\d$/ })).toBeDisabled();
  });

  it('não aparece para quem já confirmou', async () => {
    ana().email_verified_at = '2026-12-01T12:00:00Z';
    renderAt('/pessoas');
    await screen.findByRole('heading', { name: 'Pessoas', level: 1 });
    expect(queryBanner()).not.toBeInTheDocument();
  });
});

describe('Perfil (FE-113)', () => {
  it('diz se o e-mail está confirmado e reenvia', async () => {
    const { user } = renderAt('/configuracoes');
    const profile = await screen.findByRole('form', { name: 'Perfil' });
    expect(within(profile).getByText('E-mail não confirmado.')).toBeVisible();
    await user.click(within(profile).getByRole('button', { name: 'Reenviar o link' }));
    expect(await screen.findByText(/^Link enviado para ana@exemplo\.com/)).toBeVisible();

    ana().email_verified_at = '2026-12-23T12:00:00Z';
    act(() => void window.dispatchEvent(new Event('visibilitychange')));
    expect(await within(profile).findByText('E-mail confirmado.')).toBeVisible();
    expect(within(profile).queryByRole('button', { name: /^Reenviar/ })).not.toBeInTheDocument();
  });
});

it('a contagem mostra horas quando o limite do dia acabou', () => {
  expect([59, 75, 3700].map(formatCountdown)).toEqual(['0:59', '1:15', '1:01:40']);
});

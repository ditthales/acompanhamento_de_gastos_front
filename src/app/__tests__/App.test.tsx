import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { apiUrl, MOCK_WS } from '@/test/handlers';
import { db, setCycles } from '@/test/db';
import { makeCycle } from '@/test/factories';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import { App } from '../App';

const CLOSED = 'e4000000-0000-4000-8000-000000000001';
const OPEN = 'e4000000-0000-4000-8000-000000000002';
const PLANNED = 'e4000000-0000-4000-8000-000000000003';

let store: SessionStore;
afterEach(() => store.stop());

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} />);
  return { user, ...utils };
}

const cycleSelect = () => screen.findByRole('combobox', { name: 'Ciclo' });
const mainNav = () => screen.getByRole('navigation', { name: 'Menu principal' });

async function expectPath(path: string) {
  await waitFor(() => expect(window.location.pathname).toBe(path));
}

describe('rota /', () => {
  it('redireciona para o ciclo atual (open_cycle_id)', async () => {
    renderAt('/');
    await expectPath(`/ciclos/${OPEN}`);
    expect(await screen.findByRole('heading', { name: 'dez-26-jan-27' })).toBeVisible();
    const select = await cycleSelect();
    await waitFor(() => expect(select).toHaveValue('dez-26-jan-27'));
  });

  it('sem nenhum ciclo vai para o onboarding', async () => {
    setCycles([]);
    renderAt('/');
    await expectPath('/bem-vindo');
  });

  it('com ciclos e sem ciclo atual vai para /ciclos', async () => {
    setCycles([
      makeCycle({
        id: CLOSED,
        label: 'nov-dez-26',
        reference_month: '2026-11-01',
        status: 'closed',
      }),
      makeCycle({ id: PLANNED, label: 'jan-fev-27', reference_month: '2027-01-01' }),
    ]);
    renderAt('/');
    await expectPath('/ciclos');
    expect(await screen.findByRole('heading', { name: 'Ciclos' })).toBeVisible();
  });

  it('anônimo vai para /entrar', async () => {
    db.auth.signedIn = false;
    renderAt('/');
    await expectPath('/entrar');
  });
});

/** A barra de baixo só aparece no celular; o jsdom tem 1024 px, então ela fica escondida. */
const bottomNav = () =>
  screen
    .getAllByRole('navigation', { hidden: true })
    .find((nav) => nav.getAttribute('aria-label') === 'Menu')!;

describe('moldura', () => {
  it('mostra o menu com todas as seções e passa no axe', async () => {
    const { container } = renderAt(`/ciclos/${OPEN}`);
    expect(await screen.findByRole('heading', { name: 'dez-26-jan-27' })).toBeVisible();

    const links = within(mainNav())
      .getAllByRole('link')
      .map((a) => a.textContent);
    expect(links).toEqual([
      'Painel',
      'Lançamentos',
      'Prestações',
      'Pré-pagos',
      'Reservas',
      'Pessoas',
      'Ciclos',
      'Comparar',
      'Cadastros',
      'Configurações',
    ]);
    expect(within(mainNav()).getByRole('link', { name: 'Painel' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(mainNav()).getByRole('link', { name: 'Lançamentos' })).toHaveAttribute(
      'href',
      `/ciclos/${OPEN}/lancamentos`,
    );
    const bottom = bottomNav();
    expect(
      within(bottom)
        .getAllByRole('link', { hidden: true })
        .map((a) => a.textContent),
    ).toEqual(['Painel', 'Lançamentos', 'Prestações', 'Pré-pagos']);
    expect(within(bottom).getByRole('button', { name: 'Mais', hidden: true })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('no celular, "Mais" tem o que não está na barra, na ordem do menu (FE-168)', async () => {
    const { user } = renderAt('/pre-pagos');
    await screen.findByRole('heading', { name: 'Pré-pagos', level: 1 });
    const more = within(bottomNav()).getByRole('button', { name: 'Mais', hidden: true });
    const tab = within(bottomNav()).getByRole('link', { name: 'Pré-pagos', hidden: true });
    expect(tab).toHaveAttribute('aria-current', 'page');
    expect(more).not.toHaveAttribute('data-active');

    await user.click(more);
    const items = await screen.findAllByRole('menuitem', { hidden: true });
    expect(items.map((item) => item.textContent)).toEqual([
      'Atualizar',
      'Reservas',
      'Pessoas',
      'Ciclos',
      'Comparar',
      'Cadastros',
      'Configurações',
    ]);

    await user.click(screen.getByRole('menuitem', { name: 'Pessoas', hidden: true }));
    await screen.findByRole('heading', { name: 'Pessoas', level: 1, hidden: true });
    expect(tab).not.toHaveAttribute('aria-current');
    expect(more).toHaveAttribute('data-active');
  });

  it('mostra "não encontrado" com link para o início numa rota desconhecida', async () => {
    renderAt('/rota-que-nao-existe');
    expect(await screen.findByRole('heading', { name: 'Página não encontrada.' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Voltar para o início' })).toHaveAttribute('href', '/');
  });

  it('ciclo inexistente mostra "Ciclo não encontrado"', async () => {
    renderAt('/ciclos/e4000000-0000-4000-8000-000000000099');
    expect(await screen.findByRole('heading', { name: 'Ciclo não encontrado.' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ver todos os ciclos' })).toHaveAttribute(
      'href',
      '/ciclos',
    );
  });

  it('nas telas sem ciclo o seletor mantém o último ciclo aberto', async () => {
    const { user } = renderAt(`/ciclos/${PLANNED}`);
    const select = await cycleSelect();
    await waitFor(() => expect(select).toHaveValue('jan-fev-27'));
    await user.click(within(mainNav()).getByRole('link', { name: 'Prestações' }));
    await expectPath('/prestacoes');
    expect(await screen.findByRole('heading', { name: 'Prestações' })).toBeVisible();
    expect(await cycleSelect()).toHaveValue('jan-fev-27');
    expect(within(mainNav()).getByRole('link', { name: 'Painel' })).toHaveAttribute(
      'href',
      `/ciclos/${PLANNED}`,
    );
  });
});

describe('seletor de ciclo', () => {
  it('mostra os quatro selos', async () => {
    const REOPENED = 'e4000000-0000-4000-8000-000000000000';
    setCycles([
      makeCycle({ id: REOPENED, label: 'out-nov-26', reference_month: '2026-10-01' }),
      makeCycle({
        id: CLOSED,
        label: 'nov-dez-26',
        reference_month: '2026-11-01',
        status: 'closed',
      }),
      makeCycle({
        id: OPEN,
        label: 'dez-26-jan-27',
        reference_month: '2026-12-01',
        status: 'open',
      }),
      makeCycle({ id: PLANNED, label: 'jan-fev-27', reference_month: '2027-01-01' }),
    ]);
    const { user } = renderAt(`/ciclos/${OPEN}`);
    await user.click(await cycleSelect());
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([
      'jan-fev-27Planejado',
      'dez-26-jan-27Atual',
      'nov-dez-26Fechado',
      'out-nov-26Reaberto',
    ]);
  });

  it('sem ciclo atual, todo planned é Planejado', async () => {
    setCycles([
      makeCycle({ id: CLOSED, label: 'out-nov-26', reference_month: '2026-10-01' }),
      makeCycle({ id: PLANNED, label: 'jan-fev-27', reference_month: '2027-01-01' }),
    ]);
    const { user } = renderAt(`/ciclos/${CLOSED}`);
    await user.click(await cycleSelect());
    const options = await screen.findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([
      'jan-fev-27Planejado',
      'out-nov-26Planejado',
    ]);
  });

  it('setas vão para previous_id/next_id e ficam desabilitadas nas pontas', async () => {
    const { user } = renderAt(`/ciclos/${OPEN}`);
    const previous = await screen.findByRole('button', { name: 'Ciclo anterior' });
    const next = screen.getByRole('button', { name: 'Próximo ciclo' });
    await waitFor(() => expect(next).toBeEnabled());

    await user.click(next);
    await expectPath(`/ciclos/${PLANNED}`);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Próximo ciclo' })).toBeDisabled(),
    );
    await waitFor(async () => expect(await cycleSelect()).toHaveValue('jan-fev-27'));

    await user.click(previous);
    await expectPath(`/ciclos/${OPEN}`);
    await user.click(previous);
    await expectPath(`/ciclos/${CLOSED}`);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Ciclo anterior' })).toBeDisabled(),
    );
    expect(screen.getByRole('button', { name: 'Próximo ciclo' })).toBeEnabled();
  });

  it('trocar de ciclo mantém a sub-tela', async () => {
    const { user } = renderAt(`/ciclos/${OPEN}/lancamentos`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Lançamentos' })).toBeVisible();

    await user.click(await cycleSelect());
    await user.click(await screen.findByRole('option', { name: /jan-fev-27/ }));
    await expectPath(`/ciclos/${PLANNED}/lancamentos`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Lançamentos' })).toBeVisible();
  });

  it('pede no máximo 24 ciclos', async () => {
    let limit: string | null = null;
    server.use(
      http.get(apiUrl(`/v1/workspaces/${MOCK_WS}/cycles`), ({ request }) => {
        limit = new URL(request.url).searchParams.get('limit');
        return HttpResponse.json({ items: [] });
      }),
    );
    renderAt(`/ciclos/${OPEN}`);
    await waitFor(() => expect(limit).toBe('24'));
  });
});

describe('ciclo fechado', () => {
  it('mostra a faixa e desabilita "+ Lançamento"', async () => {
    renderAt(`/ciclos/${CLOSED}`);
    expect(await screen.findByText('Ciclo fechado, somente leitura')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Novo lançamento' })).toBeDisabled();
  });

  it('ciclo aberto não tem faixa e "+ Lançamento" abre o formulário', async () => {
    const { user } = renderAt(`/ciclos/${OPEN}`);
    const button = await screen.findByRole('button', { name: 'Novo lançamento' });
    await waitFor(() => expect(button).toBeEnabled());
    expect(screen.queryByText('Ciclo fechado, somente leitura')).not.toBeInTheDocument();

    await user.click(button);
    expect(await screen.findByRole('dialog', { name: 'Novo lançamento' })).toBeVisible();
  });

  it('Reabrir confirma, chama a API e remove a faixa', async () => {
    const { user } = renderAt(`/ciclos/${CLOSED}`);
    await user.click(await screen.findByRole('button', { name: 'Reabrir' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reabrir nov-dez-26?' });
    expect(within(dialog).getByText(/volta a aceitar edições/)).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Reabrir ciclo' }));
    await waitFor(() =>
      expect(screen.queryByText('Ciclo fechado, somente leitura')).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Novo lançamento' })).toBeEnabled(),
    );
  });

  it('Cancelar na confirmação não reabre', async () => {
    let calls = 0;
    server.use(
      http.post(apiUrl(`/v1/workspaces/${MOCK_WS}/cycles/:id/reopen`), () => {
        calls += 1;
        return HttpResponse.json({});
      }),
    );
    const { user } = renderAt(`/ciclos/${CLOSED}`);
    await user.click(await screen.findByRole('button', { name: 'Reabrir' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reabrir nov-dez-26?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByText('Ciclo fechado, somente leitura')).toBeVisible();
    expect(calls).toBe(0);
  });
});

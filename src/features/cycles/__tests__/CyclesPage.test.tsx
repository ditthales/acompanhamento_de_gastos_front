import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { keys } from '@/api/keys';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { formatMoney } from '@/lib/money';
import { db, setCycles, workspacesOf } from '@/test/db';
import { makeCycle } from '@/test/factories';
import { apiUrl, wsUrl } from '@/test/handlers';
import { cycleSummary } from '@/test/handlers/cycle-views';
import { mockMe, SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  vi.restoreAllMocks();
});

async function renderCycles() {
  window.history.replaceState(null, '', '/ciclos');
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient: QueryClient = createQueryClient();
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={queryClient} />);
  await screen.findByRole('heading', { name: 'Ciclos', level: 1 });
  await screen.findByRole('table', { name: 'Ciclos' });
  return { user, queryClient, ...utils };
}

/** Grava as chamadas a `/cycles` (método, caminho, query e corpo). */
function spyCycles() {
  const calls: { method: string; path: string; search: string; body: unknown }[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (!url.pathname.includes('/cycles')) return;
    const entry = {
      method: request.method,
      path: url.pathname,
      search: url.search,
      body: undefined as unknown,
    };
    calls.push(entry);
    void request
      .clone()
      .text()
      .then((text) => (entry.body = text ? (JSON.parse(text) as unknown) : undefined));
  });
  return calls;
}

/** Abre o menu da linha e escolhe uma ação ("Editar", "Fechar ciclo"…). */
async function openRowAction(user: UserEvent, label: string, action: string) {
  await user.click(within(row(label)).getByRole('button', { name: `Mais ações de ${label}` }));
  await user.click(await screen.findByRole('menuitem', { name: action }));
}

const bodyRows = () =>
  within(screen.getByRole('table', { name: 'Ciclos' }))
    .getAllByRole('row')
    .slice(1);
const row = (label: string) =>
  bodyRows().find((tr) => within(tr).queryByRole('link', { name: label }) !== null)!;

describe('Lista de ciclos (FE-030)', () => {
  it('mostra os ciclos do mais novo para o mais antigo, com período, selo e saldo', async () => {
    const { container } = await renderCycles();
    expect(bodyRows().map((tr) => within(tr).getAllByRole('link')[0]!.textContent)).toEqual([
      'jan-fev-27',
      'dez-26-jan-27',
      'nov-dez-26',
    ]);
    const open = row('dez-26-jan-27');
    expect(within(open).getByText('05/12/2026 – 04/01/2027')).toBeVisible();
    expect(within(open).getByText('Atual')).toBeVisible();
    expect(within(row('jan-fev-27')).getByText('Planejado')).toBeVisible();
    expect(within(row('nov-dez-26')).getByText('Fechado')).toBeVisible();
    const balance = cycleSummary(SEED_WS, SEED.cycles.open).projected_balance_cents;
    expect(balance).toBeLessThan(0);
    // `formatMoney` usa espaço não separável; o Testing Library normaliza só o texto da tela.
    const shown = await within(open).findByText(formatMoney(balance).replace(/\s/g, ' '));
    expect(shown).toBeVisible();
    expect(
      within(open).getByRole('link', { name: 'Abrir o painel de dez-26-jan-27' }),
    ).toHaveAttribute('href', `/ciclos/${SEED.cycles.open}`);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('cada status mostra só suas ações', async () => {
    const { user } = await renderCycles();
    const expected: Record<string, string[]> = {
      'jan-fev-27': ['Tornar atual', 'PDF do ciclo', 'Excluir ciclo'],
      'dez-26-jan-27': ['Fechar ciclo', 'PDF do ciclo'],
      'nov-dez-26': ['Reabrir', 'PDF do ciclo'],
    };
    for (const [label, actions] of Object.entries(expected)) {
      expect(
        within(row(label)).getByRole('link', { name: `Abrir o painel de ${label}` }),
      ).toBeVisible();
      await user.click(within(row(label)).getByRole('button', { name: `Mais ações de ${label}` }));
      const menu = await screen.findByRole('menu');
      expect(
        within(menu)
          .getAllByRole('menuitem')
          .map((i) => i.textContent),
      ).toEqual(['Editar', ...actions]);
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    }
  });

  it('ciclo reaberto (planejado anterior ao atual) oferece "Fechar de novo"', async () => {
    db.cycles.find((c) => c.id === SEED.cycles.closed)!.status = 'planned';
    const { user } = await renderCycles();
    expect(within(row('nov-dez-26')).getByText('Reaberto')).toBeVisible();
    await user.click(
      within(row('nov-dez-26')).getByRole('button', { name: 'Mais ações de nov-dez-26' }),
    );
    expect(await screen.findByRole('menuitem', { name: 'Fechar de novo' })).toBeVisible();
    expect(screen.queryByRole('menuitem', { name: 'Tornar atual' })).not.toBeInTheDocument();
  });

  it('viewer só tem "PDF do ciclo" no menu e não vê "Novo ciclo"', async () => {
    db.members.find((m) => m.workspace_id === SEED_WS && m.user_id === SEED.user)!.role = 'viewer';
    server.use(
      http.get(apiUrl('/v1/me'), () =>
        HttpResponse.json({
          ...mockMe,
          workspaces: workspacesOf(SEED.user),
          default_workspace_id: SEED_WS,
        }),
      ),
    );
    const { user } = await renderCycles();
    expect(
      within(row('dez-26-jan-27')).getByRole('link', { name: /Abrir o painel/ }),
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Mais ações de nov-dez-26' }));
    const items = await screen.findAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual(['PDF do ciclo']);
    await user.click(items[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'PDF do ciclo' });
    expect(within(dialog).getByText('nov-dez-26')).toBeVisible();
    expect(within(dialog).getByText('Fechado')).toBeVisible();
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Mais ações de nov-dez-26' })).toHaveFocus(),
    );
    expect(screen.queryByRole('button', { name: 'Novo ciclo' })).not.toBeInTheDocument();
  });

  it('ciclo sem itens tem saldo R$ 0,00', async () => {
    await renderCycles();
    expect(await within(row('jan-fev-27')).findByText('R$ 0,00')).toBeVisible();
  });

  it('edita nome e notas: o PATCH leva só o que mudou e a lista atualiza', async () => {
    const calls = spyCycles();
    const { user, queryClient } = await renderCycles();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await openRowAction(user, 'jan-fev-27', 'Editar');
    const dialog = await screen.findByRole('dialog', { name: 'Editar jan-fev-27' });
    const name = within(dialog).getByRole('textbox', { name: /Nome/ });
    await user.clear(name);
    await user.type(name, 'jan-fev-27 (férias)');
    await user.type(within(dialog).getByRole('textbox', { name: 'Notas' }), 'viagem');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Ciclo jan-fev-27 (férias) salvo.')).toBeVisible();
    const patch = calls.find((c) => c.method === 'PATCH')!;
    expect(patch.path).toBe(`/v1/workspaces/${SEED_WS}/cycles/${SEED.cycles.planned}`);
    expect(patch.body).toEqual({ label: 'jan-fev-27 (férias)', notes: 'viagem' });
    expect(await screen.findByRole('link', { name: 'jan-fev-27 (férias)' })).toBeVisible();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.cycles(SEED_WS) });
    expect(screen.queryByText(/ficaram? fora do novo período/)).not.toBeInTheDocument();
  });

  it('CYCLE_OVERLAP ao editar datas aparece nos campos de data', async () => {
    const { user } = await renderCycles();
    await openRowAction(user, 'jan-fev-27', 'Editar');
    const dialog = await screen.findByRole('dialog', { name: 'Editar jan-fev-27' });
    const start = within(dialog).getByLabelText(/Início/);
    await user.clear(start);
    await user.type(start, '2027-01-02');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    const errors = await within(dialog).findAllByText('Esse período se sobrepõe a outro ciclo.');
    expect(errors).toHaveLength(2);
    expect(start).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByLabelText(/Fim/)).toHaveAttribute('aria-invalid', 'true');
    expect(db.cycles.find((c) => c.id === SEED.cycles.planned)!.start_date).toBe('2027-01-05');
  });

  it('fim antes do início não envia', async () => {
    const calls = spyCycles();
    const { user } = await renderCycles();
    await openRowAction(user, 'jan-fev-27', 'Editar');
    const dialog = await screen.findByRole('dialog', { name: 'Editar jan-fev-27' });
    const end = within(dialog).getByLabelText(/Fim/);
    await user.clear(end);
    await user.type(end, '2027-01-01');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await within(dialog).findByText('O fim não pode ser antes do início.')).toBeVisible();
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('mudar datas com lançamentos fora do período mostra o aviso com o link', async () => {
    const { user } = await renderCycles();
    await openRowAction(user, 'dez-26-jan-27', 'Editar');
    const dialog = await screen.findByRole('dialog', { name: 'Editar dez-26-jan-27' });
    const end = within(dialog).getByLabelText(/Fim/);
    await user.clear(end);
    await user.type(end, '2026-12-10');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const outside = db.transactions.filter(
      (t) => t.cycle_id === SEED.cycles.open && t.occurred_on > '2026-12-10',
    ).length;
    expect(outside).toBeGreaterThan(1);
    expect(
      screen.getByText(
        `${outside} lançamentos ficaram fora do novo período de dez-26. Eles continuam no ciclo; mude a data deles se quiser.`,
      ),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ver lançamentos' })).toHaveAttribute(
      'href',
      `/ciclos/${SEED.cycles.open}/lancamentos`,
    );
  });

  describe('trocar o período pelo dia do salário (FE-118)', () => {
    /** Só um ciclo, no mês cheio, com as faturas do seed vencendo como o backend geraria. */
    const fullMonth = (label = 'dez-26') => {
      setCycles([
        makeCycle({
          id: SEED.cycles.open,
          label,
          reference_month: '2026-12-01',
          start_date: '2026-12-01',
          end_date: '2026-12-31',
          status: 'open',
        }),
      ]);
      for (const s of db.statements) s.due_date = '2026-12-12';
    };
    const NOTICE = /passa a vencer dentro do novo período/;

    async function openEdit(label: string) {
      const utils = await renderCycles();
      await openRowAction(utils.user, label, 'Editar');
      const dialog = await screen.findByRole('dialog', { name: `Editar ${label}` });
      const change = async (name: RegExp, value: string) => {
        const input = within(dialog).getByLabelText(name);
        await utils.user.clear(input);
        await utils.user.type(input, value);
      };
      return { ...utils, dialog, change };
    }

    it('trocar o início leva o fim e o nome, avisa e conta os vencimentos que mudaram', async () => {
      fullMonth();
      const calls = spyCycles();
      const { user, dialog, change, queryClient } = await openEdit('dez-26');
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
      expect(within(dialog).queryByText(NOTICE)).not.toBeInTheDocument();
      await change(/Início/, '2026-12-28');
      expect(within(dialog).getByLabelText(/Fim/)).toHaveValue('2027-01-27');
      expect(within(dialog).getByLabelText(/Nome/)).toHaveValue('dez-26-jan-27');
      expect(within(dialog).getByText(NOTICE)).toBeVisible();
      expect(await axe(within(dialog).getByRole('form'))).toHaveNoViolations();
      await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
      expect(
        await screen.findByText(/^Ciclo dez-26-jan-27 salvo\. \d+ vencimentos mudaram\.$/),
      ).toBeVisible();
      expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({
        label: 'dez-26-jan-27',
        start_date: '2026-12-28',
        end_date: '2027-01-27',
      });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.cycles(SEED_WS) });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['ws', SEED_WS, 'transactions'] });
    });

    it('fim escolhido e nome próprio ficam como o usuário deixou', async () => {
      fullMonth('férias');
      const { dialog, change } = await openEdit('férias');
      await change(/Fim/, '2027-01-20');
      await change(/Início/, '2026-12-28');
      expect(within(dialog).getByLabelText(/Fim/)).toHaveValue('2027-01-20');
      expect(within(dialog).getByLabelText(/Nome/)).toHaveValue('férias');
    });
  });

  it('ciclo fechado: datas travadas e o PATCH nunca leva datas', async () => {
    const calls = spyCycles();
    const { user } = await renderCycles();
    await openRowAction(user, 'nov-dez-26', 'Editar');
    const dialog = await screen.findByRole('dialog', { name: 'Editar nov-dez-26' });
    expect(within(dialog).getByLabelText(/Início/)).toBeDisabled();
    expect(within(dialog).getByLabelText(/Fim/)).toBeDisabled();
    expect(within(dialog).getByText(/Ciclo fechado: as datas não mudam/)).toBeVisible();
    await user.type(within(dialog).getByRole('textbox', { name: 'Notas' }), 'conferido');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await screen.findByText('Ciclo nov-dez-26 salvo.');
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ notes: 'conferido' });
  });

  it('"Carregar mais" pede os seguintes com to = mês anterior ao último exibido', async () => {
    const months = Array.from({ length: 30 }, (_, i) => {
      const date = new Date(Date.UTC(2024, 6 + i, 1));
      return date.toISOString().slice(0, 10);
    });
    setCycles(
      months.map((m, i) =>
        makeCycle({
          label: `c-${m.slice(0, 7)}`,
          reference_month: m,
          start_date: m,
          end_date: `${m.slice(0, 8)}28`,
          status: i === months.length - 1 ? 'open' : 'closed',
        }),
      ),
    );
    const calls = spyCycles();
    const { user } = await renderCycles();
    expect(bodyRows()).toHaveLength(24);
    // O 24º mais novo é 2025-01; o seguinte pede até 2024-12.
    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));
    await waitFor(() => expect(bodyRows()).toHaveLength(30));
    const list = calls.filter((c) => c.method === 'GET' && c.path.endsWith('/cycles'));
    expect(new URLSearchParams(list.at(-1)!.search).get('to')).toBe('2024-12-01');
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).not.toBeInTheDocument();
  });

  it('o saldo de cada linha vem do resumo; falha mostra "Indisponível"', async () => {
    server.use(
      http.get(wsUrl('/cycles/:id/summary'), () =>
        HttpResponse.json(
          { error: { code: 'FORBIDDEN', message: 'x', request_id: 'r1' } },
          { status: 403 },
        ),
      ),
    );
    await renderCycles();
    expect(await within(row('nov-dez-26')).findByText('Indisponível')).toBeVisible();
  });

  it('erro ao carregar mostra a mensagem e "Tentar de novo"', async () => {
    server.use(
      http.get(wsUrl('/cycles'), () =>
        HttpResponse.json(
          { error: { code: 'FORBIDDEN', message: 'x', request_id: 'r1' } },
          { status: 403 },
        ),
      ),
    );
    window.history.replaceState(null, '', '/ciclos');
    const hub = createChannelHub();
    store = createSessionStore({ createChannel: () => hub.channel() });
    render(<App sessionStore={store} queryClient={createQueryClient()} />);
    expect(await screen.findByText(/Não foi possível carregar os ciclos/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
  });
});

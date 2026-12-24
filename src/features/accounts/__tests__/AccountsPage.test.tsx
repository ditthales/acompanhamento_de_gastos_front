import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { keys } from '@/api/keys';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { notifications } from '@mantine/notifications';
import { http, HttpResponse } from 'msw';
import { apiUrl } from '@/test/handlers';
import { db, workspacesOf } from '@/test/db';
import { errorOnce } from '@/test/errors';
import { makeAccount, makePlan, mockId, makeRecurring } from '@/test/factories';
import { mockMe, SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  vi.restoreAllMocks();
  // Os avisos ficam num store global (até 3 na tela, o resto em fila): limpa entre os testes.
  notifications.clean();
  notifications.cleanQueue();
});

async function renderAccounts() {
  window.history.replaceState(null, '', '/cadastros/contas');
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient: QueryClient = createQueryClient();
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={queryClient} />);
  await screen.findByRole('heading', { name: 'Contas e cartões', level: 1 });
  await screen.findByRole('heading', { name: 'Cartões de crédito' });
  return { user, queryClient, ...utils };
}

/** Grava método, caminho e corpo das escritas em contas, e deixa os mocks responderem. */
function spyWrites() {
  const calls: { method: string; path: string; body: unknown }[] = [];
  server.events.on('request:start', ({ request }) => {
    const path = new URL(request.url).pathname;
    if (request.method === 'GET' || !path.includes('/accounts')) return;
    const entry = { method: request.method, path, body: undefined as unknown };
    calls.push(entry);
    void request
      .clone()
      .text()
      .then((text) => (entry.body = text ? (JSON.parse(text) as unknown) : undefined));
  });
  return calls;
}

const group = (name: string) => screen.getByRole('list', { name });

async function openNewForm(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Nova conta' }));
  return screen.findByRole('form', { name: 'Nova conta' });
}

describe('Contas e cartões (FE-020)', () => {
  it('lista agrupada por tipo, com cor, instituição e dias do cartão, sem violações de acessibilidade', async () => {
    const { container } = await renderAccounts();
    const cards = group('Cartões de crédito');
    const rows = within(cards).getAllByRole('listitem');
    expect(rows.map((r) => within(r).getAllByText(/^(Inter|Nubank)$/)[0]!.textContent)).toEqual([
      'Inter',
      'Nubank',
    ]);
    expect(within(rows[0]!).getByText('Banco Inter')).toBeVisible();
    expect(within(rows[0]!).getByText('Fecha dia 3, vence dia 10')).toBeVisible();
    expect(within(rows[0]!).getByText(/R\$\s8\.000,00/)).toBeVisible();
    expect(within(group('Contas')).getByText('Conta corrente')).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Empréstimos' })).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('tipo "Cartão" sem vencimento não salva', async () => {
    const calls = spyWrites();
    const { user } = await renderAccounts();
    const form = await openNewForm(user);
    await user.type(within(form).getByLabelText(/^Nome/), 'PicPay');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));

    expect(await within(form).findByText('Cartão precisa do dia de vencimento.')).toBeVisible();
    expect(calls).toEqual([]);
  });

  it('campos de cartão somem ao escolher "Conta corrente"; vencimento volta para empréstimo', async () => {
    const { user } = await renderAccounts();
    const form = await openNewForm(user);
    expect(within(form).getByLabelText(/^Dia de fechamento/)).toBeVisible();
    expect(within(form).getByLabelText(/^Dia de vencimento/)).toBeVisible();
    expect(within(form).getByLabelText(/^Limite/)).toBeVisible();

    await user.selectOptions(within(form).getByLabelText(/^Tipo/), 'Conta corrente');
    expect(within(form).queryByLabelText(/^Dia de fechamento/)).not.toBeInTheDocument();
    expect(within(form).queryByLabelText(/^Dia de vencimento/)).not.toBeInTheDocument();
    expect(within(form).queryByLabelText(/^Limite/)).not.toBeInTheDocument();

    await user.selectOptions(within(form).getByLabelText(/^Tipo/), 'Empréstimo');
    expect(within(form).getByLabelText(/^Dia de vencimento/)).toBeVisible();
    expect(within(form).getByText('Dia em que vencem as parcelas do empréstimo.')).toBeVisible();
    expect(within(form).queryByLabelText(/^Dia de fechamento/)).not.toBeInTheDocument();
  });

  it('criar cartão com ciclo aberto: POST no fim da lista, fatura nos ciclos aberto e planejado e ciclos invalidados', async () => {
    const calls = spyWrites();
    const { user, queryClient } = await renderAccounts();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const form = await openNewForm(user);
    await user.type(within(form).getByLabelText(/^Nome/), 'PicPay');
    await user.type(within(form).getByLabelText(/^Instituição/), 'PicPay');
    await user.type(within(form).getByLabelText(/^Dia de fechamento/), '1');
    await user.type(within(form).getByLabelText(/^Dia de vencimento/), '8');
    await user.type(within(form).getByLabelText(/^Limite/), '1500');
    await user.type(within(form).getByLabelText(/^Cor/), '#11c76f');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByText('PicPay criada.')).toBeVisible();
    await waitFor(() =>
      expect(within(group('Cartões de crédito')).getAllByRole('listitem')).toHaveLength(3),
    );
    expect(calls[0]).toMatchObject({ method: 'POST' });
    expect(calls[0]!.body).toEqual({
      name: 'PicPay',
      kind: 'credit_card',
      institution: 'PicPay',
      closing_day: 1,
      due_day: 8,
      credit_limit_cents: 150000,
      color: '#11C76F',
      sort_order: 4,
    });
    const id = db.accounts.find((a) => a.name === 'PicPay')!.id;
    const cycles = db.statements.filter((s) => s.account_id === id).map((s) => s.cycle_id);
    expect(cycles.sort()).toEqual([SEED.cycles.open, SEED.cycles.planned].sort());
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.cycles(SEED_WS) });
  });

  it('editar manda só o que mudou; nome repetido aparece no campo Nome', async () => {
    const calls = spyWrites();
    const { user } = await renderAccounts();
    await user.click(screen.getByRole('button', { name: 'Editar Nubank' }));
    const form = await screen.findByRole('form', { name: 'Editar Nubank' });
    const name = within(form).getByLabelText(/^Nome/);
    await user.clear(name);
    await user.type(name, 'inter');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await within(form).findByText('Já existe um item com esse nome.')).toBeVisible();

    await user.clear(name);
    await user.type(name, 'Nu');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Nu salva.')).toBeVisible();
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls.map((c) => c.body)).toEqual([{ name: 'inter' }, { name: 'Nu' }]);
  });

  it('trocar o tipo de uma conta com lançamentos explica "crie uma conta nova e arquive esta"', async () => {
    const { user } = await renderAccounts();
    await user.click(screen.getByRole('button', { name: 'Editar Nubank' }));
    const form = await screen.findByRole('form', { name: 'Editar Nubank' });
    await user.selectOptions(within(form).getByLabelText(/^Tipo/), 'Conta corrente');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await within(form).findByText(/Crie uma conta nova e arquive esta\./)).toBeVisible();
  });

  it('conta de uma receita recorrente não vira cartão (FE-125)', async () => {
    const account = makeAccount({ id: mockId('account', 9), name: 'Banco', kind: 'checking' });
    db.accounts.push({ ...account, workspace_id: SEED_WS });
    db.recurring.push({
      ...makeRecurring({ type: 'income', account_id: account.id }),
      workspace_id: SEED_WS,
    });
    const { user } = await renderAccounts();
    await user.click(screen.getByRole('button', { name: 'Editar Banco' }));
    const form = await screen.findByRole('form', { name: 'Editar Banco' });
    await user.selectOptions(within(form).getByLabelText(/^Tipo/), 'Cartão de crédito');
    const due = within(form).getByLabelText(/Dia de vencimento/);
    await user.clear(due);
    await user.type(due, '10');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await within(form).findByText(/recebe uma receita recorrente/)).toBeVisible();
  });

  it('arrastar chama PATCH com o novo sort_order dos itens afetados', async () => {
    db.accounts.push({
      ...makeAccount({ id: mockId('account', 9), name: 'Méliuz', sort_order: 4 }),
      workspace_id: SEED_WS,
    });
    const calls = spyWrites();
    const { user } = await renderAccounts();
    const cards = group('Cartões de crédito');
    await waitFor(() => expect(within(cards).getAllByRole('listitem')).toHaveLength(3));

    // O jsdom não tem layout: cada linha ganha uma caixa de 60 px, uma embaixo da outra.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      // eslint-disable-next-line testing-library/no-node-access -- simula o layout, não consulta a tela
      const li = this.closest('li');
      // eslint-disable-next-line testing-library/no-node-access
      const index = li?.parentElement ? Array.from(li.parentElement.children).indexOf(li) : 0;
      const top = index * 60;
      return {
        x: 0,
        y: top,
        top,
        left: 0,
        right: 600,
        bottom: top + 60,
        width: 600,
        height: 60,
        toJSON: () => ({}),
      };
    });

    // Méliuz (3º) sobe para o 1º lugar pelo teclado: espaço, seta para cima duas vezes, espaço.
    const handle = within(cards).getByRole('button', { name: 'Mover Méliuz' });
    handle.focus();
    // O sensor de teclado começa a ouvir as setas no tick seguinte ao espaço.
    const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    await user.keyboard(' ');
    await tick();
    await user.keyboard('{ArrowUp}');
    await tick();
    await user.keyboard('{ArrowUp}');
    await tick();
    await user.keyboard(' ');

    await waitFor(() => expect(calls).toHaveLength(4));
    expect(calls.every((c) => c.method === 'PATCH')).toBe(true);
    await waitFor(() =>
      expect(Object.fromEntries(calls.map((c) => [c.path.split('/').at(-1), c.body]))).toEqual({
        [mockId('account', 9)]: { sort_order: 1 },
        [SEED.accounts.inter]: { sort_order: 2 },
        [SEED.accounts.nubank]: { sort_order: 3 },
        // A ordem é global (blocos dos lançamentos): a conta corrente desce uma posição.
        [SEED.accounts.checking]: { sort_order: 4 },
      }),
    );
    await waitFor(() =>
      expect(
        within(cards)
          .getAllByRole('listitem')
          .map((r) => within(r).getAllByText(/^(Inter|Nubank|Méliuz)$/)[0]!.textContent),
      ).toEqual(['Méliuz', 'Inter', 'Nubank']),
    );
  });

  it('erro account_has_active_installments mostra a lista de bloqueios com links', async () => {
    db.plans.push({
      ...makePlan({
        id: mockId('plan', 7),
        description: 'Geladeira',
        account_id: SEED.accounts.inter,
      }),
      workspace_id: SEED_WS,
    });
    const { user } = await renderAccounts();
    errorOnce('DELETE', '/accounts/:id', 422, 'BUSINESS_RULE', [
      { issue: 'account_has_active_installments', installment_plan_ids: [mockId('plan', 7)] },
    ]);
    await user.click(screen.getByRole('button', { name: 'Arquivar Inter' }));
    const confirm = await screen.findByRole('dialog', { name: 'Arquivar Inter?' });
    expect(within(confirm).getByText(/o histórico continua/)).toBeVisible();
    await user.click(within(confirm).getByRole('button', { name: 'Arquivar' }));

    const dialog = await screen.findByRole('dialog', { name: 'Não dá para arquivar Inter' });
    expect(within(dialog).getByText('Parcelamentos em andamento')).toBeVisible();
    const link = await within(dialog).findByRole('link', { name: 'Geladeira' });
    expect(link).toHaveAttribute('href', `/prestacoes/${mockId('plan', 7)}`);
    expect(within(group('Cartões de crédito')).getByText('Inter')).toBeVisible();
  });

  it('arquivar some da lista; "Mostrar arquivados" mostra com "Restaurar"', async () => {
    db.plans = [];
    const { user } = await renderAccounts();
    await user.click(screen.getByRole('button', { name: 'Arquivar Nubank' }));
    const confirm = await screen.findByRole('dialog', { name: 'Arquivar Nubank?' });
    await user.click(within(confirm).getByRole('button', { name: 'Arquivar' }));
    expect(await screen.findByText('Nubank foi para os arquivados.')).toBeVisible();
    await waitFor(() =>
      expect(within(group('Cartões de crédito')).queryByText('Nubank')).not.toBeInTheDocument(),
    );

    await user.click(screen.getByRole('switch', { name: 'Mostrar arquivados' }));
    const cards = group('Cartões de crédito');
    expect(within(cards).getByText('Arquivado')).toBeVisible();
    expect(within(cards).queryByRole('button', { name: 'Editar Nubank' })).not.toBeInTheDocument();
    await user.click(within(cards).getByRole('button', { name: 'Restaurar Nubank' }));
    expect(await screen.findByText('Nubank voltou para a lista.')).toBeVisible();
    await waitFor(() =>
      expect(db.accounts.find((a) => a.name === 'Nubank')!.archived_at).toBeNull(),
    );
  });

  it('busca filtra por nome ou instituição, sem acentos', async () => {
    const { user } = await renderAccounts();
    await user.type(screen.getByRole('searchbox', { name: 'Buscar' }), 'banco inter');
    await waitFor(() => expect(screen.queryByText('Nubank')).not.toBeInTheDocument());
    expect(screen.getByText('Inter')).toBeVisible();
    expect(screen.getByText('Conta corrente')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Mover/ })).not.toBeInTheDocument();
  });

  it('viewer vê a lista sem botões de escrita', async () => {
    db.members.find((m) => m.workspace_id === SEED_WS && m.user_id === SEED.user)!.role = 'viewer';
    // Sem espaço próprio, o `default_workspace_id` do mock ficaria vazio: fixa o do seed.
    server.use(
      http.get(apiUrl('/v1/me'), () =>
        HttpResponse.json({
          ...mockMe,
          workspaces: workspacesOf(SEED.user),
          default_workspace_id: SEED_WS,
        }),
      ),
    );
    await renderAccounts();
    expect(screen.getByText('Você pode ver os cadastros, mas não editar.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Nova conta' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^(Editar|Arquivar|Mover)/ }),
    ).not.toBeInTheDocument();
  });
});

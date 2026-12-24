import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { QueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { keys } from '@/api/keys';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { makeRecurring } from '@/test/factories';
import { checklistItems } from '@/test/handlers/cycle-views';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  vi.restoreAllMocks();
  notifications.clean();
  notifications.cleanQueue();
});

const addTemplate = (overrides: Parameters<typeof makeRecurring>[0]) =>
  db.recurring.push({ ...makeRecurring(overrides), workspace_id: SEED_WS });

async function renderRecurring(queryClient: QueryClient = createQueryClient()) {
  window.history.replaceState(null, '', '/cadastros/recorrentes');
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={queryClient} />);
  await screen.findByRole('heading', { name: 'Itens recorrentes', level: 1 });
  await screen.findByRole('heading', { name: 'Despesas', level: 2 });
  return { user, queryClient, ...utils };
}

/** Grava método, caminho e corpo das escritas em recorrentes. */
function spyWrites() {
  const calls: { method: string; path: string; body: unknown }[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (request.method === 'GET' || !url.pathname.includes('/recurring-templates')) return;
    const entry = { method: request.method, path: url.pathname, body: undefined as unknown };
    calls.push(entry);
    void request
      .clone()
      .text()
      .then((text) => (entry.body = text ? (JSON.parse(text) as unknown) : undefined));
  });
  return calls;
}

const section = (name: 'Receitas' | 'Despesas') => screen.getByRole('region', { name });
const row = (name: string) =>
  screen.getAllByRole('listitem').find((li) => within(li).queryByText(name) !== null)!;

async function openNew(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Novo item' }));
  return screen.findByRole('form', { name: 'Novo item recorrente' });
}

describe('Itens recorrentes (FE-024)', () => {
  it('separa Receitas e Despesas com a soma mensal de cada', async () => {
    addTemplate({
      type: 'income',
      description: 'Salário',
      amount_cents: 900000,
      day_of_month: 5,
      category_id: null,
      counterparty_person_id: SEED.people.mother,
    });
    const { container } = await renderRecurring();
    const income = section('Receitas');
    expect(within(income).getByText('R$ 9.000,00 por mês')).toBeVisible();
    expect(within(income).getByText('Salário')).toBeVisible();
    expect(within(income).getByText('Pago por Mãe')).toBeVisible();
    const expense = section('Despesas');
    expect(within(expense).getByText('R$ 650,00 por mês')).toBeVisible();
    expect(within(expense).getByText('Condomínio')).toBeVisible();
    expect(within(expense).getByText('Conta corrente')).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('`is_active_now: false` mostra "Encerrado" só quando o fim passou; futuro mostra "Começa em"', async () => {
    addTemplate({
      description: 'Seguro',
      starts_on_month: '2025-01-01',
      ends_on_month: '2025-12-01',
    });
    addTemplate({ description: 'Academia', starts_on_month: '2030-03-01' });
    await renderRecurring();
    expect(within(row('Seguro')).getByText('Encerrado')).toBeVisible();
    expect(within(row('Academia')).getByText('Começa em mar/30')).toBeVisible();
    expect(within(row('Academia')).queryByText('Encerrado')).not.toBeInTheDocument();
    expect(within(row('Condomínio')).queryByText('Encerrado')).not.toBeInTheDocument();
    // Fora da soma: só os ativos agora contam.
    expect(within(section('Despesas')).getByText('R$ 650,00 por mês')).toBeVisible();
  });

  it('tipo Receita esconde o campo de divisão', async () => {
    const { user } = await renderRecurring();
    const form = await openNew(user);
    expect(within(form).getByPlaceholderText('Só meu')).toBeVisible();
    await user.click(within(form).getByRole('radio', { name: 'Receita' }));
    expect(within(form).queryByPlaceholderText('Só meu')).toBeNull();
    expect(within(form).getByText('Quem paga')).toBeVisible();
  });

  it('receita não oferece cartão, e trocar o tipo limpa o cartão escolhido (FE-125)', async () => {
    const calls = spyWrites();
    const { user } = await renderRecurring();
    const form = await openNew(user);
    const account = within(form).getByRole('combobox', { name: 'Conta' });
    await user.click(account);
    await user.click(await screen.findByRole('option', { name: 'Nubank' }));
    expect(account).toHaveValue('Nubank');

    await user.click(within(form).getByRole('radio', { name: 'Receita' }));
    expect(account).toHaveValue('');
    expect(within(form).getByText(/Cartão de crédito não recebe receita/)).toBeVisible();
    await user.click(account);
    expect(await screen.findByRole('option', { name: 'Conta corrente' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Nubank' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('option', { name: 'Conta corrente' }));
    await user.type(within(form).getByRole('textbox', { name: /Descrição/ }), 'Mesada');
    await user.type(within(form).getByRole('textbox', { name: /Valor por ciclo/ }), '100');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls[0]?.body).toBeDefined());
    expect(calls[0]!.body).toMatchObject({ type: 'income', account_id: SEED.accounts.checking });
  });

  it('receita antiga em cartão: mostra o cartão e o erro do servidor no campo (FE-125)', async () => {
    addTemplate({
      type: 'income',
      description: 'Mesada',
      account_id: SEED.accounts.nubank,
      category_id: null,
    });
    const { user } = await renderRecurring();
    await user.click(within(row('Mesada')).getByRole('button', { name: /Editar/ }));
    const form = await screen.findByRole('form', { name: 'Editar Mesada' });
    const account = within(form).getByRole('combobox', { name: 'Conta' });
    await waitFor(() => expect(account).toHaveValue('Nubank'));
    const amount = within(form).getByRole('textbox', { name: /Valor por ciclo/ });
    await user.clear(amount);
    await user.type(amount, '200');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(
      await within(form).findByText('Cartão de crédito não recebe receita. Escolha outra conta.'),
    ).toBeVisible();
    expect(account).toBeInvalid();
  });

  it('fim antes do início bloqueia', async () => {
    const calls = spyWrites();
    const { user } = await renderRecurring();
    const form = await openNew(user);
    await user.type(within(form).getByRole('textbox', { name: /Descrição/ }), 'Seguro');
    await user.type(within(form).getByRole('textbox', { name: /Valor por ciclo/ }), '120');
    const start = within(form).getByLabelText(/Começa em/);
    await user.clear(start);
    await user.type(start, '2027-06');
    await user.type(within(form).getByLabelText(/Termina em/), '2027-01');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await within(form).findByText('O fim não pode ser antes do início.')).toBeVisible();
    expect(calls).toHaveLength(0);
  });

  it('criar com a caixa desmarcada envia `apply_to_open_cycles: false`', async () => {
    const calls = spyWrites();
    const { user } = await renderRecurring();
    const form = await openNew(user);
    await user.type(within(form).getByRole('textbox', { name: /Descrição/ }), 'Internet');
    await user.type(within(form).getByRole('textbox', { name: /Valor por ciclo/ }), '99,90');
    const apply = within(form).getByRole('checkbox', {
      name: 'Lançar também no ciclo atual e nos planejados',
    });
    expect(apply).toBeChecked();
    await user.click(apply);
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    await waitFor(() =>
      expect(calls[0]!.body).toMatchObject({
        type: 'expense',
        description: 'Internet',
        amount_cents: 9990,
        apply_to_open_cycles: false,
      }),
    );
    expect(await screen.findByText('Internet cadastrado.')).toBeVisible();
    expect(db.transactions.some((t) => t.description === 'Internet')).toBe(false);
  });

  it('criar com a caixa marcada lança no ciclo atual: o item aparece no checklist', async () => {
    const queryClient = createQueryClient();
    queryClient.setQueryData(keys.checklist(SEED_WS, SEED.cycles.open), { items: [] });
    const { user } = await renderRecurring(queryClient);
    const form = await openNew(user);
    await user.type(within(form).getByRole('textbox', { name: /Descrição/ }), 'Faxina');
    await user.type(within(form).getByRole('textbox', { name: /Valor por ciclo/ }), '200');
    await user.type(within(form).getByRole('textbox', { name: /^Dia/ }), '15');
    const start = within(form).getByLabelText(/Começa em/);
    await user.clear(start);
    await user.type(start, '2026-12');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));

    expect(
      await screen.findByText(
        'Faxina cadastrado. 2 lançamento(s) criado(s) nos ciclos abertos ou planejados.',
      ),
    ).toBeVisible();
    const item = checklistItems(SEED_WS, SEED.cycles.open).find((i) => i.label === 'Faxina');
    expect(item).toMatchObject({ amount_cents: 20000, is_settled: false });
    expect(
      queryClient.getQueryState(keys.checklist(SEED_WS, SEED.cycles.open))?.isInvalidated,
    ).toBe(true);
  });

  it('editar o valor oferece "Atualizar também os lançamentos pendentes" e envia `apply_to_pending`', async () => {
    const calls = spyWrites();
    const { user } = await renderRecurring();
    await user.click(within(row('Condomínio')).getByRole('button', { name: 'Editar Condomínio' }));
    const form = await screen.findByRole('form', { name: 'Editar Condomínio' });
    const pendingLabel = 'Atualizar também os lançamentos pendentes';
    expect(within(form).queryByRole('checkbox', { name: pendingLabel })).toBeNull();
    const amount = within(form).getByRole('textbox', { name: /Valor por ciclo/ });
    await user.clear(amount);
    await user.type(amount, '700');
    const pending = within(form).getByRole('checkbox', { name: pendingLabel });
    expect(pending).not.toBeChecked();
    await user.click(pending);
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    await waitFor(() =>
      expect(calls[0]!.body).toEqual({ amount_cents: 70000, apply_to_pending: true }),
    );
    // O seed tem um Condomínio pendente no ciclo atual, gerado por este modelo.
    expect(
      await screen.findByText('Condomínio salvo. 1 lançamento(s) pendente(s) atualizado(s).'),
    ).toBeVisible();
  });

  it('arquivar pede confirmação, explica que os lançamentos ficam e chama `DELETE`', async () => {
    const calls = spyWrites();
    const { user } = await renderRecurring();
    await user.click(
      within(row('Condomínio')).getByRole('button', { name: 'Arquivar Condomínio' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Arquivar Condomínio?' });
    expect(within(dialog).getByText(/lançamentos já gerados continuam/)).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Arquivar' }));
    await waitFor(() => expect(calls.map((c) => c.method)).toEqual(['DELETE']));
    expect(
      await screen.findByText(
        'Condomínio foi para os arquivados. Os lançamentos já gerados continuam.',
      ),
    ).toBeVisible();
    expect(await screen.findByText(/Nada encontrado|Nenhuma despesa recorrente/)).toBeVisible();
  });
});

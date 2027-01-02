import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { notifications } from '@mantine/notifications';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { keys } from '@/api/keys';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db, workspacesOf } from '@/test/db';
import { makeRecurring, mockId } from '@/test/factories';
import { apiUrl } from '@/test/handlers';
import { checklistItems } from '@/test/handlers/cycle-views';
import { mockMe, SEED, SEED_WS } from '@/test/seed';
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

async function renderRecurring(queryClient: QueryClient = createQueryClient(), search = '') {
  window.history.replaceState(null, '', `/cadastros/recorrentes${search}`);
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

/** Divisão "Manual" com uma pessoa e o valor dela. */
async function addShare(
  user: ReturnType<typeof userEvent.setup>,
  form: HTMLElement,
  person: string,
  value: string,
) {
  await user.click(within(form).getByRole('radio', { name: 'Manual' }));
  await user.click(within(form).getByRole('button', { name: 'Adicionar pessoa' }));
  await user.click(within(form).getByRole('combobox', { name: 'Pessoa' }));
  await user.click(await screen.findByRole('option', { name: person }));
  await user.type(within(form).getByRole('textbox', { name: `Valor de ${person}` }), value);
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
    expect(within(form).getByRole('group', { name: 'Divisão' })).toBeVisible();
    await user.click(within(form).getByRole('radio', { name: 'Receita' }));
    expect(within(form).queryByRole('group', { name: 'Divisão' })).toBeNull();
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

  it('divisão manual: cria com as partes, mostra na lista e reabre com os mesmos valores (FE-128)', async () => {
    const calls = spyWrites();
    const { user } = await renderRecurring();
    const form = await openNew(user);
    await user.type(within(form).getByRole('textbox', { name: /Descrição/ }), 'Luz');
    await user.type(within(form).getByRole('textbox', { name: /Valor por ciclo/ }), '200');
    await addShare(user, form, 'Parceira', '80');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    await waitFor(() =>
      expect(calls[0]!.body).toMatchObject({
        shares: [{ person_id: SEED.people.partner, amount_cents: 8000 }],
      }),
    );
    expect(calls[0]!.body).not.toHaveProperty('split_rule_id');
    await waitFor(() => expect(row('Luz')).toHaveTextContent(/Parceira paga R\$\s80,00/));

    await user.click(within(row('Luz')).getByRole('button', { name: 'Editar Luz' }));
    const edit = await screen.findByRole('form', { name: 'Editar Luz' });
    expect(within(edit).getByRole('radio', { name: 'Manual' })).toBeChecked();
    expect(within(edit).getByRole('textbox', { name: 'Valor de Parceira' })).toHaveValue('80,00');

    // Só o dia muda: a divisão não vai no corpo.
    await user.type(within(edit).getByRole('textbox', { name: /^Dia/ }), '12');
    await user.click(within(edit).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls[1]?.body).toEqual({ day_of_month: 12 }));
  });

  it('trocar a divisão manual por regra e por "Só meu" manda o corpo certo (FE-128)', async () => {
    addTemplate({
      id: mockId('recurring', 60),
      description: 'Luz',
      amount_cents: 20000,
      shares: [{ person_id: SEED.people.partner, person_name: 'Parceira', amount_cents: 8000 }],
    });
    const calls = spyWrites();
    const { user } = await renderRecurring();
    const edit = async () => {
      await user.click(within(row('Luz')).getByRole('button', { name: 'Editar Luz' }));
      return screen.findByRole('form', { name: 'Editar Luz' });
    };

    let form = await edit();
    await user.click(within(form).getByRole('radio', { name: 'Usar regra' }));
    expect(within(form).getByRole('button', { name: 'Salvar' })).toBeDisabled();
    await user.click(within(form).getByRole('combobox', { name: 'Regra' }));
    await user.click(await screen.findByRole('option', { name: 'Casal proporcional à renda' }));
    expect(
      within(form).getByRole('checkbox', { name: 'Atualizar também os lançamentos pendentes' }),
    ).toBeVisible();
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls[0]?.body).toEqual({ split_rule_id: SEED.splitRule }));
    await waitFor(() => expect(row('Luz')).toHaveTextContent('Casal proporcional à renda'));

    form = await edit();
    await user.click(within(form).getByRole('radio', { name: 'Só meu' }));
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls[1]?.body).toEqual({ split_rule_id: null, shares: [] }));
  });

  it('valor menor que as partes mostra o erro e não salva; tudo de uma pessoa acompanha o valor (FE-128)', async () => {
    const mine = (id: number, description: string, share: number) =>
      addTemplate({
        id: mockId('recurring', id),
        description,
        amount_cents: 20000,
        shares: [{ person_id: SEED.people.mother, person_name: 'Mãe', amount_cents: share }],
      });
    mine(61, 'Luz', 8000);
    mine(62, 'Plano', 20000);
    const calls = spyWrites();
    const { user } = await renderRecurring();
    const open = async (name: string, value: string) => {
      await user.click(within(row(name)).getByRole('button', { name: `Editar ${name}` }));
      const form = await screen.findByRole('form', { name: `Editar ${name}` });
      const amount = within(form).getByRole('textbox', { name: /Valor por ciclo/ });
      await user.clear(amount);
      await user.type(amount, value);
      return form;
    };

    const luz = await open('Luz', '50');
    expect(within(luz).getByRole('alert')).toHaveTextContent('passam do valor a dividir');
    expect(within(luz).getByRole('button', { name: 'Salvar' })).toBeDisabled();
    await user.click(within(luz).getByRole('button', { name: 'Cancelar' }));

    const plano = await open('Plano', '250');
    await user.click(within(plano).getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(calls[0]?.body).toEqual({
        amount_cents: 25000,
        split_rule_id: null,
        shares: [{ person_id: SEED.people.mother, amount_cents: 25000 }],
      }),
    );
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

describe('De quanto em quanto tempo se repete (FE-188)', () => {
  const REPEAT = { name: 'Repete' };
  const DOMAIN = {
    id: mockId('recurring', 70),
    description: 'Domínio',
    amount_cents: 12000,
    day_of_month: null,
    interval_unit: 'year' as const,
    interval_count: 1,
    anchor_on: '2040-03-10',
    starts_on_month: '2040-03-01',
  };
  const fill = async (user: ReturnType<typeof userEvent.setup>, form: HTMLElement) => {
    await user.type(within(form).getByRole('textbox', { name: /Descrição/ }), 'Domínio');
    await user.type(within(form).getByRole('textbox', { name: /^Valor/ }), '120');
  };
  const save = (user: ReturnType<typeof userEvent.setup>, form: HTMLElement) =>
    user.click(within(form).getByRole('button', { name: 'Salvar' }));

  it('começa em "Todo mês" e, sem mexer, não manda o intervalo', async () => {
    const calls = spyWrites();
    const { user } = await renderRecurring();
    const form = await openNew(user);
    expect(within(form).getByRole('combobox', REPEAT)).toHaveDisplayValue('Todo mês');
    expect(within(form).queryByLabelText(/Próxima renovação/)).toBeNull();
    await fill(user, form);
    await save(user, form);
    await waitFor(() => expect(calls[0]?.body).toMatchObject({ day_of_month: null }));
    for (const key of ['interval_unit', 'interval_count', 'anchor_on']) {
      expect(calls[0]!.body).not.toHaveProperty(key);
    }
  });

  it.each([
    ['A cada 3 meses', 'month', 3],
    ['A cada 6 meses', 'month', 6],
    ['Todo ano', 'year', 1],
  ])('%s troca o dia pela próxima renovação', async (label, unit, count) => {
    const calls = spyWrites();
    const { user } = await renderRecurring();
    const form = await openNew(user);
    await fill(user, form);
    await user.selectOptions(within(form).getByRole('combobox', REPEAT), label);
    expect(within(form).queryByRole('textbox', { name: /^Dia/ })).toBeNull();
    expect(within(form).queryByLabelText(/Começa em/)).toBeNull();
    await user.type(within(form).getByLabelText(/Próxima renovação/), '2040-03-10');
    await save(user, form);

    await waitFor(() =>
      expect(calls[0]?.body).toMatchObject({
        interval_unit: unit,
        interval_count: count,
        anchor_on: '2040-03-10',
      }),
    );
    expect(calls[0]!.body).not.toHaveProperty('starts_on_month');
    await waitFor(() => expect(row('Domínio')).toHaveTextContent(`${label}Próxima: 10/03/2040`));
  });

  it('personalizado: de 2 em 2 anos, lançado no ciclo planejado que contém a data', async () => {
    const calls = spyWrites();
    const { user } = await renderRecurring();
    const form = await openNew(user);
    await fill(user, form);
    await user.selectOptions(within(form).getByRole('combobox', REPEAT), 'Personalizado');
    const every = within(form).getByRole('textbox', { name: /A cada/ });
    await user.clear(every);
    await user.type(every, '0');
    await save(user, form);
    expect(await within(form).findByText('Use um número de 1 a 999.')).toBeVisible();
    expect(within(form).getByText('Informe a data.')).toBeVisible();
    expect(calls).toHaveLength(0);

    await user.clear(every);
    await user.type(every, '2');
    await user.selectOptions(within(form).getByRole('combobox', { name: 'Período' }), 'anos');
    const planned = db.cycles.find((c) => c.status === 'planned')!;
    await user.type(within(form).getByLabelText(/Próxima renovação/), planned.end_date);
    await save(user, form);
    await waitFor(() =>
      expect(calls[0]?.body).toMatchObject({ interval_unit: 'year', interval_count: 2 }),
    );
    expect(await screen.findByText(/Domínio cadastrado. 1 lançamento/)).toBeVisible();
    expect(db.transactions.filter((tx) => tx.description === 'Domínio')).toEqual([
      expect.objectContaining({ cycle_id: planned.id, due_date: planned.end_date }),
    ]);
  });

  it('"A cada 1 mês" vale como mensal, com o dia e o mês da data', async () => {
    const calls = spyWrites();
    const { user } = await renderRecurring();
    const form = await openNew(user);
    await fill(user, form);
    await user.selectOptions(within(form).getByRole('combobox', REPEAT), 'Personalizado');
    const every = within(form).getByRole('textbox', { name: /A cada/ });
    await user.clear(every);
    await user.type(every, '1');
    await user.type(within(form).getByLabelText(/Próxima renovação/), '2040-03-10');
    await save(user, form);
    await waitFor(() =>
      expect(calls[0]?.body).toMatchObject({ day_of_month: 10, starts_on_month: '2040-03-01' }),
    );
    expect(calls[0]!.body).not.toHaveProperty('interval_unit');
  });

  it('editar: só a mudança vai no corpo, e mudar a data marca os pendentes', async () => {
    addTemplate(DOMAIN);
    const calls = spyWrites();
    const { user } = await renderRecurring();
    const edit = async () => {
      await user.click(screen.getByRole('button', { name: 'Editar Domínio' }));
      return screen.findByRole('form', { name: 'Editar Domínio' });
    };
    let form = await edit();
    expect(within(form).getByRole('combobox', REPEAT)).toHaveDisplayValue('Todo ano');
    expect(within(form).getByLabelText(/Próxima renovação/)).toHaveValue('2040-03-10');
    const amount = within(form).getByRole('textbox', { name: /Valor de cada vez/ });
    await user.clear(amount);
    await user.type(amount, '130');
    await save(user, form);
    await waitFor(() => expect(calls[0]?.body).toEqual({ amount_cents: 13000 }));
    await waitFor(() => expect(screen.queryByRole('form')).not.toBeInTheDocument());

    form = await edit();
    const next = within(form).getByLabelText(/Próxima renovação/);
    await user.clear(next);
    await user.type(next, '2040-04-15');
    expect(within(form).getByRole('checkbox', { name: /lançamentos pendentes/ })).toBeChecked();
    await save(user, form);
    await waitFor(() =>
      expect(calls[1]?.body).toEqual({
        anchor_on: '2040-04-15',
        apply_to_pending: true,
      }),
    );
    await waitFor(() => expect(screen.queryByRole('form')).not.toBeInTheDocument());

    form = await edit();
    await user.selectOptions(within(form).getByRole('combobox', REPEAT), 'Todo mês');
    await save(user, form);
    // De 1 ano para 1 mês: a quantidade não mudou, então só a unidade vai.
    await waitFor(() => expect(calls[2]?.body).toMatchObject({ interval_unit: 'month' }));
    expect(calls[2]!.body).not.toHaveProperty('anchor_on');
  });

  it('a média do que não é mensal fica fora do total do mês; encerrado esmaece', async () => {
    addTemplate(DOMAIN);
    addTemplate({
      ...DOMAIN,
      id: mockId('recurring', 71),
      description: 'Revista',
      anchor_on: '2020-03-10',
      starts_on_month: '2020-03-01',
      ends_on_month: '2022-03-01',
    });
    const { container } = await renderRecurring();
    const expenses = section('Despesas');
    expect(within(expenses).getByText('R$ 650,00 por mês')).toBeVisible();
    expect(
      within(expenses).getByText('mais R$ 10,00 por mês, em média, do que não é mensal'),
    ).toBeVisible();
    expect(within(row('Revista')).getByText('Encerrado')).toBeVisible();
    expect(within(row('Domínio')).queryByText('Encerrado')).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('Aberto pelo checklist, com `?editar=<id>` (FE-169)', () => {
  const CONDO = mockId('recurring', 1);
  // Com o formulário aberto, a lista atrás dele fica fora da árvore de acessibilidade.
  const highlighted = () => screen.queryByRole('listitem', { current: true, hidden: true });
  const open = (id: string) => renderRecurring(createQueryClient(), `?editar=${id}`);

  it('abre o formulário do item, destaca a linha e limpa a URL', async () => {
    const { user } = await open(CONDO);
    const form = await screen.findByRole('form', { name: 'Editar Condomínio' });
    expect(highlighted()).toHaveTextContent('Condomínio');
    await waitFor(() => expect(window.location.search).toBe(''));

    await user.click(within(form).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('form')).not.toBeInTheDocument());
    expect(highlighted()).toHaveTextContent('Condomínio');
  });

  it('abre também uma receita', async () => {
    addTemplate({
      id: mockId('recurring', 2),
      type: 'income',
      description: 'Salário',
      category_id: null,
    });
    await open(mockId('recurring', 2));
    expect(await screen.findByRole('form', { name: 'Editar Salário' })).toBeVisible();
  });

  it('arquivado aparece na lista, destacado e com o botão de restaurar, sem formulário', async () => {
    db.recurring.find((r) => r.id === CONDO)!.archived_at = '2026-12-10T12:00:00Z';
    await open(CONDO);
    expect(await screen.findByRole('button', { name: 'Restaurar Condomínio' })).toBeVisible();
    expect(highlighted()).toHaveTextContent('Condomínio');
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });

  it('id que não existe mostra a lista normal', async () => {
    await open(mockId('recurring', 99));
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(row('Condomínio')).toBeVisible();
    expect(highlighted()).toBeNull();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });

  it('viewer vê a linha destacada, sem formulário', async () => {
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
    await open(CONDO);
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(highlighted()).toHaveTextContent('Condomínio');
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });
});

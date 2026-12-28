import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { formatMoney } from '@/lib/money';
import type { ChecklistItem } from '@/features/cycles/types';
import type { PersonItem } from '../hooks/useChecklist';
import { closeAndCarry } from '@/test/carryovers';
import { db, workspacesOf } from '@/test/db';
import { makeTransaction, mockId } from '@/test/factories';
import { apiUrl, wsUrl } from '@/test/handlers';
import { cycleSummary } from '@/test/handlers/cycle-views';
import { mockMe, SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
});

const INTER = mockId('statement', 1);
const CONDO = db.transactions.find((t) => t.description === 'Condomínio')!.id;

async function renderDashboard(cycleId: string = SEED.cycles.open, search = '') {
  window.history.replaceState(null, '', `/ciclos/${cycleId}${search}`);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient: QueryClient = createQueryClient();
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={queryClient} />);
  const section = await screen.findByRole('region', { name: 'Checklist' });
  await within(section).findByRole('list', { name: 'Despesas' });
  return { user, queryClient, section, ...utils };
}

/** O texto como aparece na tela (o Testing Library normaliza o espaço não separável). */
const money = (cents: number) => formatMoney(cents).replace(/\s/g, ' ');

/** Grava método e caminho das chamadas de `settle`, com o corpo. */
function spySettle() {
  const calls: { method: string; path: string; body: unknown }[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (!url.pathname.endsWith('/settle')) return;
    const entry = { method: request.method, path: url.pathname, body: undefined as unknown };
    calls.push(entry);
    void request
      .clone()
      .text()
      .then((text) => (entry.body = text ? (JSON.parse(text) as unknown) : undefined));
  });
  return calls;
}

const column = (section: HTMLElement, name: 'Despesas' | 'Receitas') =>
  within(section).getByRole('list', { name });
const itemOf = (section: HTMLElement, label: string) =>
  within(section)
    .getAllByRole('listitem')
    .find((li) => within(li).queryByText(label) !== null)!;

/** Abre o menu da linha e escolhe a ação. */
async function chooseOption(user: UserEvent, section: HTMLElement, label: string, action: string) {
  await user.click(within(section).getByRole('button', { name: `Opções de ${label}` }));
  await user.click(await screen.findByRole('menuitem', { name: action }));
}

describe('Painel: Checklist (FE-041)', () => {
  it('duas colunas, pendentes primeiro; o pendente bate com o Resumo', async () => {
    const { section, container } = await renderDashboard();
    const summary = cycleSummary(SEED_WS, SEED.cycles.open);
    const expenses = within(column(section, 'Despesas')).getAllByRole('listitem');
    expect(
      expenses.map(
        (li) => within(li).getByText(/^(Inter|Nubank|Condomínio|Pagar a Bruno)$/).textContent,
      ),
    ).toEqual(['Condomínio', 'Inter', 'Nubank', 'Pagar a Bruno']);
    const incomes = within(column(section, 'Receitas')).getAllByRole('listitem');
    // Salário já recebido vai para o fim.
    expect(within(incomes.at(-1)!).getByText('Salário')).toBeVisible();
    expect(
      within(section).getByText(`Falta pagar ${money(summary.pending_expense_cents)}`),
    ).toBeVisible();
    expect(
      within(section).getByText(`Falta receber ${money(summary.pending_income_cents)}`),
    ).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('marcar fatura chama statements/{id}/settle; marcar conta chama transactions/{id}/settle', async () => {
    const calls = spySettle();
    const { user, section } = await renderDashboard();
    await user.click(within(section).getByRole('checkbox', { name: 'Marcar Inter como pago' }));
    expect(await screen.findByText('Inter pago')).toBeVisible();
    await user.click(
      within(section).getByRole('checkbox', { name: 'Marcar Condomínio como pago' }),
    );
    expect(await screen.findByText('Condomínio pago')).toBeVisible();
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      `POST /v1/workspaces/${SEED_WS}/statements/${INTER}/settle`,
      `POST /v1/workspaces/${SEED_WS}/transactions/${CONDO}/settle`,
    ]);
    expect(calls[0]!.body).toBeUndefined();
    // O resumo acompanha, sem recarregar a página.
    const summary = screen.getByRole('region', { name: 'Resumo do mês' });
    const after = cycleSummary(SEED_WS, SEED.cycles.open);
    expect(await within(summary).findByText(money(after.pending_expense_cents))).toBeVisible();
    expect(within(section).getByRole('checkbox', { name: 'Marcar Inter como pago' })).toBeChecked();
  });

  it('receivable tem link para o extrato, já no ciclo', async () => {
    const { section } = await renderDashboard();
    const partner = itemOf(section, 'Parceira');
    expect(within(partner).getByRole('link', { name: 'Parceira' })).toHaveAttribute(
      'href',
      `/pessoas/${SEED.people.partner}?ciclo=${SEED.cycles.open}`,
    );
    expect(partner).toHaveTextContent(money(9600));
  });

  it('erro 409 reverte a caixa e mostra a mensagem', async () => {
    server.use(
      http.post(wsUrl('/statements/:id/settle'), () =>
        HttpResponse.json(
          { error: { code: 'CYCLE_CLOSED', message: 'x', request_id: 'r1' } },
          { status: 409 },
        ),
      ),
    );
    const { user, section } = await renderDashboard();
    const box = within(section).getByRole('checkbox', { name: 'Marcar Inter como pago' });
    await user.click(box);
    expect(
      await screen.findByText('Este ciclo está fechado. Reabra o ciclo para editar.'),
    ).toBeVisible();
    await waitFor(() => expect(box).not.toBeChecked());
    expect(db.statements.find((s) => s.id === INTER)!.settled_at).toBeNull();
  });

  it('"Desfazer" no toast chama o DELETE …/settle', async () => {
    const calls = spySettle();
    const { user, section } = await renderDashboard();
    await user.click(within(section).getByRole('checkbox', { name: 'Marcar Inter como pago' }));
    expect(await screen.findByText('Inter pago')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toMatchObject({
      method: 'DELETE',
      path: `/v1/workspaces/${SEED_WS}/statements/${INTER}/settle`,
    });
    await waitFor(() => expect(db.statements.find((s) => s.id === INTER)!.settled_at).toBeNull());
    await waitFor(() =>
      expect(
        within(section).getByRole('checkbox', { name: 'Marcar Inter como pago' }),
      ).not.toBeChecked(),
    );
  });

  it('item com vencimento passado e não pago aparece como vencido', async () => {
    db.statements.find((s) => s.id === INTER)!.due_date = '2020-01-10';
    db.statements.find((s) => s.id === mockId('statement', 2))!.due_date = '2099-01-12';
    const { section } = await renderDashboard();
    expect(within(itemOf(section, 'Inter')).getByText('venceu 10/01/2020 · vencido')).toBeVisible();
    expect(within(itemOf(section, 'Nubank')).getByText('vence 12/01/2099')).toBeVisible();
  });

  it('"Pagar outro valor" envia settled_amount_cents', async () => {
    const calls = spySettle();
    const { user, section } = await renderDashboard();
    await chooseOption(user, section, 'Inter', 'Pagar outro valor');
    const dialog = await screen.findByRole('dialog', { name: 'Pagar a fatura Inter' });
    const amount = within(dialog).getByRole('textbox', { name: /Total pago até agora/ });
    await user.clear(amount);
    await user.type(amount, '200');
    await user.click(within(dialog).getByRole('button', { name: 'Registrar pagamento' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    await waitFor(() => expect(calls[0]!.body).toEqual({ settled_amount_cents: 20000 }));
    // Pago em parte: continua pendente, com o que falta em destaque e o total embaixo (FE-080).
    await waitFor(() =>
      expect(itemOf(section, 'Inter')).toHaveTextContent(
        `faltam ${money(6350)} de ${money(26350)}`,
      ),
    );
    expect(
      within(section).getByRole('checkbox', { name: 'Marcar Inter como pago' }),
    ).not.toBeChecked();
  });

  it('"Só pendentes" fica na URL e pede pending_only=true', async () => {
    const searches: string[] = [];
    server.events.on('request:start', ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith('/checklist')) searches.push(url.search);
    });
    const { user, section } = await renderDashboard();
    await user.click(within(section).getByRole('switch', { name: 'Só pendentes' }));
    await waitFor(() => expect(window.location.search).toBe('?pendentes=1'));
    await waitFor(() => expect(searches).toContain('?pending_only=true'));
    await waitFor(() =>
      expect(within(column(section, 'Receitas')).queryByText('Salário')).not.toBeInTheDocument(),
    );
  });

  it('ciclo fechado: caixas desabilitadas e sem o menu de opções', async () => {
    db.cycles.find((c) => c.id === SEED.cycles.open)!.status = 'closed';
    const { section } = await renderDashboard();
    for (const box of within(section).getAllByRole('checkbox')) expect(box).toBeDisabled();
    expect(within(section).queryByRole('button', { name: /^Opções de/ })).toBeNull();
  });
});

describe('Ajustar data só neste ciclo (FE-119)', () => {
  /** Grava os `PATCH`: caminho e corpo. */
  function spyPatches() {
    const calls: { path: string; body: unknown }[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.method !== 'PATCH') return;
      const { pathname } = new URL(request.url);
      void request
        .clone()
        .json()
        .then((body: unknown) => calls.push({ path: pathname, body }));
    });
    return calls;
  }
  const setDate = async (user: UserEvent, dialog: HTMLElement, label: RegExp, value: string) => {
    const input = within(dialog).getByLabelText(label);
    await user.clear(input);
    await user.type(input, value);
  };

  it('fatura: muda o vencimento, deixa de estar vencida e mostra "data ajustada"', async () => {
    db.statements.find((s) => s.id === INTER)!.due_date = '2020-01-10';
    db.statements.find((s) => s.id === INTER)!.closing_date = '2020-01-03';
    const calls = spyPatches();
    const { user, section } = await renderDashboard();
    await chooseOption(user, section, 'Inter', 'Ajustar datas');
    const dialog = await screen.findByRole('dialog', { name: 'Ajustar data de Inter' });
    expect(await within(dialog).findByLabelText('Fechamento')).toHaveValue('2020-01-03');
    expect(within(dialog).getByText(/Vale só para este ciclo/)).toBeVisible();
    expect(within(dialog).queryByRole('button', { name: /Voltar/ })).toBeNull();
    expect(await axe(dialog)).toHaveNoViolations();
    await setDate(user, dialog, /Vencimento/, '2099-01-11');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Data de Inter ajustada neste ciclo.')).toBeVisible();
    expect(calls).toEqual([
      {
        path: `/v1/workspaces/${SEED_WS}/statements/${INTER}`,
        body: { due_date: '2099-01-11' },
      },
    ]);
    expect(
      await within(itemOf(section, 'Inter')).findByText('vence 11/01/2099 · data ajustada'),
    ).toBeVisible();
  });

  it('fatura: vencimento antes do fechamento mostra o erro e não envia', async () => {
    const calls = spyPatches();
    const { user, section } = await renderDashboard();
    await chooseOption(user, section, 'Inter', 'Ajustar datas');
    const dialog = await screen.findByRole('dialog', { name: 'Ajustar data de Inter' });
    await within(dialog).findByLabelText('Fechamento');
    await setDate(user, dialog, /Vencimento/, '2027-01-02');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(
      await within(dialog).findByText('O vencimento precisa ser depois do fechamento.'),
    ).toBeVisible();
    expect(calls).toEqual([]);
  });

  it('fatura ajustada volta às datas do cartão', async () => {
    db.statements.find((s) => s.id === INTER)!.custom_dates = true;
    const calls = spyPatches();
    const { user, section } = await renderDashboard();
    await chooseOption(user, section, 'Inter', 'Ajustar datas');
    await user.click(await screen.findByRole('button', { name: 'Voltar às datas do cartão' }));
    expect(await screen.findByText('Inter voltou à data do cadastro.')).toBeVisible();
    expect(calls[0]!.body).toEqual({ custom_dates: false });
    await waitFor(() => expect(itemOf(section, 'Inter')).not.toHaveTextContent('data ajustada'));
  });

  it('salário e conta têm uma data só; a do salário é o recebimento', async () => {
    const salary = db.transactions.find((t) => t.description === 'Salário')!;
    Object.assign(salary, {
      settled_at: null,
      is_settled: false,
      recurring_template_id: db.recurring[0]!.id,
    });
    const calls = spyPatches();
    const { user, section } = await renderDashboard();
    await chooseOption(user, section, 'Salário', 'Ajustar data');
    const dialog = await screen.findByRole('dialog', { name: 'Ajustar data de Salário' });
    expect(within(dialog).queryByLabelText('Fechamento')).toBeNull();
    await setDate(user, dialog, /Recebimento/, '2099-12-24');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(
      await within(itemOf(section, 'Salário')).findByText('vence 24/12/2099 · data ajustada'),
    ).toBeVisible();
    expect(calls).toEqual([
      {
        path: `/v1/workspaces/${SEED_WS}/transactions/${salary.id}`,
        body: { due_date: '2099-12-24' },
      },
    ]);

    await chooseOption(user, section, 'Salário', 'Ajustar data');
    await user.click(await screen.findByRole('button', { name: 'Voltar à data do cadastro' }));
    await waitFor(() => expect(itemOf(section, 'Salário')).not.toHaveTextContent('data ajustada'));
  });
});

describe('Mudar valor de um recorrente só neste ciclo (FE-132)', () => {
  const patches = () => {
    const bodies: unknown[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.method !== 'PATCH') return;
      void request
        .clone()
        .json()
        .then((body: unknown) => bodies.push(body));
    });
    return bodies;
  };
  const condo = () => db.transactions.find((t) => t.id === CONDO)!;
  const splitWithPartner = (cents: number) =>
    Object.assign(condo(), {
      shares: [{ person_id: SEED.people.partner, person_name: 'Parceira', amount_cents: cents }],
      my_amount_cents: condo().amount_cents - cents,
    });
  async function open(user: UserEvent, section: HTMLElement) {
    await chooseOption(user, section, 'Condomínio', 'Mudar valor neste ciclo');
    const dialog = await screen.findByRole('dialog', { name: 'Mudar valor de Condomínio' });
    const amount = await within(dialog).findByRole('textbox', { name: /Valor neste ciclo/ });
    return { dialog, amount };
  }

  it('muda só o item, mostra "valor ajustado", e voltar ao cadastro desfaz', async () => {
    const bodies = patches();
    const { user, section } = await renderDashboard();
    const { dialog, amount } = await open(user, section);
    expect(amount).toHaveValue('650,00');
    expect(within(dialog).getByText(/No cadastro: R\$\s650,00/)).toBeVisible();
    expect(within(dialog).queryByRole('button', { name: /Voltar/ })).toBeNull();
    expect(within(dialog).queryByRole('group', { name: 'Divisão' })).toBeNull();
    expect(await axe(dialog)).toHaveNoViolations();
    await user.clear(amount);
    await user.type(amount, '687,40');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Valor de Condomínio mudado neste ciclo.')).toBeVisible();
    await waitFor(() => expect(itemOf(section, 'Condomínio')).toHaveTextContent(money(68740)));
    expect(itemOf(section, 'Condomínio')).toHaveTextContent('valor ajustado');
    expect(db.recurring[0]!.amount_cents).toBe(65000);

    const again = await open(user, section);
    await user.click(
      within(again.dialog).getByRole('button', { name: 'Voltar ao valor do cadastro' }),
    );
    expect(await screen.findByText('Condomínio voltou ao valor do cadastro.')).toBeVisible();
    await waitFor(() => expect(itemOf(section, 'Condomínio')).toHaveTextContent(money(65000)));
    expect(itemOf(section, 'Condomínio')).not.toHaveTextContent('valor ajustado');
    expect(bodies).toEqual([{ amount_cents: 68740 }, { custom_amount: false }]);
  });

  it('dividido à mão: valor menor que as partes mostra o erro, e dá para ajustar junto', async () => {
    splitWithPartner(30000);
    const bodies = patches();
    const { user, section } = await renderDashboard();
    const { dialog, amount } = await open(user, section);
    await user.clear(amount);
    await user.type(amount, '200');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(within(dialog).getByText(/passam do valor/)).toBeVisible();
    expect(amount).toHaveValue('200');
    expect(bodies).toEqual([]);

    const part = within(dialog).getByRole('textbox', { name: 'Valor de Parceira' });
    await user.clear(part);
    await user.type(part, '80');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(itemOf(section, 'Condomínio')).toHaveTextContent(money(20000)));
    expect(bodies).toEqual([
      {
        amount_cents: 20000,
        split_rule_id: null,
        shares: [{ person_id: SEED.people.partner, amount_cents: 8000 }],
      },
    ]);
    expect(condo().my_amount_cents).toBe(12000);
  });

  it('salvar sem mudar não envia nada; vazio pede o valor', async () => {
    const bodies = patches();
    const { user, section } = await renderDashboard();
    const { dialog, amount } = await open(user, section);
    await user.clear(amount);
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(amount).toBeInvalid();
    await user.type(amount, '650');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodies).toEqual([]);
  });

  it('fatura e lançamento avulso não têm a opção', async () => {
    condo().recurring_template_id = null;
    const { user, section } = await renderDashboard();
    for (const label of ['Condomínio', 'Inter']) {
      await user.click(within(section).getByRole('button', { name: `Opções de ${label}` }));
      expect(await screen.findByRole('menuitem', { name: /Ajustar data/ })).toBeVisible();
      expect(screen.queryByRole('menuitem', { name: 'Mudar valor neste ciclo' })).toBeNull();
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    }
  });
});

describe('Checklist separa "pagar a" de "receber de" (FE-080)', () => {
  const BRUNO = 'Marcar o que você deve a Bruno como pago';
  const payBox = (section: HTMLElement) => within(section).findByRole('checkbox', { name: BRUNO });

  it('o que eu devo entra nas despesas como "Pagar a", com link para o extrato', async () => {
    const { section } = await renderDashboard();
    const li = within(column(section, 'Despesas'))
      .getAllByRole('listitem')
      .find((item) => within(item).queryByRole('link', { name: 'Pagar a Bruno' }) !== null)!;
    expect(li).toHaveTextContent(`Pagar a Bruno${money(3000)}`);
    expect(within(li).getByRole('link')).toHaveAttribute(
      'href',
      `/pessoas/${SEED.people.friend}?ciclo=${SEED.cycles.open}`,
    );
    // O que ele já pagou é outro item, nas receitas, marcado.
    expect(
      within(column(section, 'Receitas')).getByRole('checkbox', {
        name: 'Marcar Bruno como recebido',
      }),
    ).toBeChecked();
  });

  it('a caixa abre o acerto como "Paguei a", com o valor; salvar marca o item e tira do que falta', async () => {
    const before = cycleSummary(SEED_WS, SEED.cycles.open).pending_expense_cents;
    const { user, section } = await renderDashboard();
    await user.click(await payBox(section));
    const dialog = await screen.findByRole('dialog', { name: 'Registrar acerto' });
    expect(window.location.search).toBe(
      `?dialog=acerto&person=${SEED.people.friend}&cycle=${SEED.cycles.open}&direction=paid&amount=3000`,
    );
    expect(await within(dialog).findByRole('radio', { name: 'Paguei a Bruno' })).toBeChecked();
    expect(
      within(dialog).getByRole<HTMLInputElement>('textbox', { name: /^Valor/ }).value,
    ).toContain('30,00');
    const submit = within(dialog).getByRole('button', { name: 'Registrar acerto' });
    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);
    await waitFor(() => expect(db.settlements.at(-1)!.amount_cents).toBe(-3000));
    await waitFor(() =>
      expect(within(section).getByRole('checkbox', { name: BRUNO })).toBeChecked(),
    );
    expect(window.location.search).toBe('');
    const summary = screen.getByRole('region', { name: 'Resumo do mês' });
    expect(await within(summary).findByText(money(before - 3000))).toBeVisible();
  });

  it('trocar a pessoa no acerto tira o valor que era do saldo anterior', async () => {
    const { user, section } = await renderDashboard();
    await user.click(await payBox(section));
    const dialog = await screen.findByRole('dialog', { name: 'Registrar acerto' });
    const picker = within(dialog).getByRole('combobox', { name: /Pessoa/ });
    await user.click(picker);
    await user.click(await screen.findByRole('option', { name: 'Parceira' }));
    expect(within(dialog).getByRole('textbox', { name: /^Valor/ })).toHaveValue('');
    expect(await within(dialog).findByRole('radio', { name: 'Recebi de Parceira' })).toBeChecked();
  });

  it('receita com pagador entra no item da pessoa, com o vencimento, e não solta (FE-127)', async () => {
    db.transactions.push({
      ...makeTransaction({
        id: mockId('transaction', 127),
        type: 'income',
        description: 'Reembolso',
        cycle_id: SEED.cycles.open,
        account_id: null,
        amount_cents: 20000,
        my_amount_cents: 20000,
        due_date: '2026-12-20',
        settled_at: null,
        is_settled: false,
        counterparty_person_id: SEED.people.partner,
      }),
      workspace_id: SEED_WS,
    });
    const { section, container } = await renderDashboard();
    const incomes = column(section, 'Receitas');
    expect(within(incomes).queryByText(/Reembolso/)).toBeNull();
    const partner = itemOf(section, 'Parceira');
    expect(partner).toHaveTextContent(money(29600));
    expect(partner).toHaveTextContent('20/12/2026');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('sentido e valor inválidos na URL são ignorados', async () => {
    window.history.replaceState(null, '', '/');
    await renderDashboard(
      SEED.cycles.open,
      `?dialog=acerto&person=${SEED.people.partner}&cycle=${SEED.cycles.open}&direction=x&amount=-5`,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Registrar acerto' });
    expect(await within(dialog).findByRole('radio', { name: 'Recebi de Parceira' })).toBeChecked();
    expect(within(dialog).getByRole('textbox', { name: /^Valor/ })).toHaveValue('');
  });

  it('pending_cents menor que amount_cents mostra os dois, e o cabeçalho soma o que falta', async () => {
    serveChecklist({ expenses: [payable({ amount_cents: 10000, pending_cents: 6000 })] });
    const { section } = await renderDashboard();
    expect(within(column(section, 'Despesas')).getByRole('listitem')).toHaveTextContent(
      `faltam ${money(6000)} de ${money(10000)}`,
    );
    expect(within(section).getByText(`Falta pagar ${money(6000)}`)).toBeVisible();
  });

  it('item_kind desconhecido vira uma linha simples, sem caixa para marcar', async () => {
    const unknown = { ...payable({}), item_kind: 'algo_novo', label: 'Viagem' };
    serveChecklist({ expenses: [unknown as unknown as ChecklistItem] });
    const { section } = await renderDashboard();
    const li = within(column(section, 'Despesas')).getByRole('listitem');
    expect(within(li).getByText('Viagem')).toBeVisible();
    expect(within(li).getByRole('checkbox')).toBeDisabled();
  });

  it('ciclo fechado: a caixa de "Pagar a" fica desabilitada', async () => {
    db.cycles.find((c) => c.id === SEED.cycles.open)!.status = 'closed';
    const { section } = await renderDashboard();
    expect(await payBox(section)).toBeDisabled();
  });

  it('viewer: a caixa de "Pagar a" fica desabilitada', async () => {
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
    const { section } = await renderDashboard();
    expect(await payBox(section)).toBeDisabled();
  });
});

describe('Fatura paga em parte (FE-085)', () => {
  const statement = () => db.statements.find((s) => s.id === INTER)!;
  /** Inter soma R$ 263,50 no seed. */
  const payInAdvance = (cents: number) => {
    statement().settled_at = '2026-12-20T12:00:00Z';
    statement().settled_amount_cents = cents;
  };
  const inter = (section: HTMLElement) =>
    within(section).getByRole('checkbox', { name: 'Marcar Inter como pago' });
  const settlePath = `/v1/workspaces/${SEED_WS}/statements/${INTER}/settle`;

  it('os três estados: em aberto, em parte (intermediário) e paga', async () => {
    let view = await renderDashboard();
    expect(inter(view.section)).not.toBeChecked();
    expect(inter(view.section)).not.toHaveAttribute('aria-checked');
    view.unmount();
    store.stop();

    payInAdvance(4000);
    view = await renderDashboard();
    expect(inter(view.section)).toHaveAttribute('aria-checked', 'mixed');
    expect(inter(view.section)).toBePartiallyChecked();
    const li = itemOf(view.section, 'Inter');
    expect(li).toHaveTextContent(`Pago ${money(4000)}`);
    expect(li).toHaveTextContent(`faltam ${money(22350)} de ${money(26350)}`);
    expect(await axe(view.container)).toHaveNoViolations();
    view.unmount();
    store.stop();

    payInAdvance(26350);
    view = await renderDashboard();
    expect(inter(view.section)).toBeChecked();
    expect(inter(view.section)).not.toHaveAttribute('aria-checked', 'mixed');
  });

  it('marcar completa sem corpo, e "Desfazer" volta ao que estava pago', async () => {
    payInAdvance(4000);
    const calls = spySettle();
    const { user, section } = await renderDashboard();
    await user.click(inter(section));
    expect(await screen.findByText('Inter pago')).toBeVisible();
    expect(calls).toEqual([{ method: 'POST', path: settlePath, body: undefined }]);
    expect(statement().settled_amount_cents).toBe(26350);

    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    await waitFor(() => expect(statement().settled_amount_cents).toBe(4000));
    expect(calls.slice(1)).toEqual([
      { method: 'DELETE', path: settlePath, body: undefined },
      { method: 'POST', path: settlePath, body: { settled_amount_cents: 4000 } },
    ]);
    await waitFor(() => expect(inter(section)).toBePartiallyChecked());
  });

  it('"Pagar outro valor" vem com o total já pago e envia o novo total', async () => {
    payInAdvance(4000);
    const calls = spySettle();
    const { user, section } = await renderDashboard();
    await chooseOption(user, section, 'Inter', 'Pagar outro valor');
    const dialog = await screen.findByRole('dialog', { name: 'Pagar a fatura Inter' });
    const field = within(dialog).getByRole('textbox', { name: /Total pago até agora/ });
    expect(field).toHaveValue('40,00');
    const effect = within(dialog).getByRole('status');
    await user.clear(field);
    await user.type(field, '300');
    expect(effect).toHaveTextContent(/^Passa do valor da fatura/);
    await user.clear(field);
    await user.type(field, '100');
    expect(effect).toHaveTextContent(`Faltam ${money(16350)} para completar a fatura.`);
    expect(await axe(dialog)).toHaveNoViolations();
    await user.click(within(dialog).getByRole('button', { name: 'Registrar pagamento' }));
    expect(
      await screen.findByText(
        (text) =>
          text.replace(/\s/g, ' ') === `Inter: ${money(10000)} pagos, faltam ${money(16350)}`,
      ),
    ).toBeVisible();
    expect(calls).toEqual([
      { method: 'POST', path: settlePath, body: { settled_amount_cents: 10000 } },
    ]);
  });

  it('total zerado apaga o pagamento; sem nada pago, zero não é aceito', async () => {
    payInAdvance(4000);
    const calls = spySettle();
    const { user, section } = await renderDashboard();
    const open = async () => {
      await chooseOption(user, section, 'Inter', 'Pagar outro valor');
      const dialog = await screen.findByRole('dialog', { name: 'Pagar a fatura Inter' });
      const field = within(dialog).getByRole('textbox', { name: /Total pago até agora/ });
      await user.clear(field);
      await user.type(field, '0');
      return within(dialog).getByRole('button', { name: 'Registrar pagamento' });
    };
    await user.click(await open());
    await waitFor(() => expect(statement().settled_at).toBeNull());
    expect(calls.map((c) => c.method)).toEqual(['DELETE']);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(inter(section)).not.toBePartiallyChecked());
    expect(await open()).toBeDisabled();
  });

  it('desmarcar a fatura paga pede confirmação antes de apagar o valor', async () => {
    payInAdvance(26350);
    const calls = spySettle();
    const { user, section } = await renderDashboard();
    await user.click(inter(section));
    let dialog = await screen.findByRole('dialog', { name: 'Desmarcar a fatura Inter?' });
    expect(dialog).toHaveTextContent(`O pagamento registrado de ${money(26350)} será apagado`);
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls).toEqual([]);
    expect(inter(section)).toBeChecked();

    await user.click(inter(section));
    dialog = await screen.findByRole('dialog', { name: 'Desmarcar a fatura Inter?' });
    await user.click(within(dialog).getByRole('button', { name: 'Desmarcar' }));
    await waitFor(() => expect(statement().settled_at).toBeNull());
    expect(calls.map((c) => c.method)).toEqual(['DELETE']);
  });

  it('compra nova depois de paga devolve a fatura para "em parte"', async () => {
    const { user, section, queryClient } = await renderDashboard();
    await user.click(inter(section));
    await screen.findByText('Inter pago');
    db.transactions.push({
      ...makeTransaction({
        id: mockId('transaction', 80),
        cycle_id: SEED.cycles.open,
        account_id: SEED.accounts.inter,
        amount_cents: 6000,
      }),
      workspace_id: SEED_WS,
    });
    await queryClient.invalidateQueries();
    await waitFor(() => expect(inter(section)).toBePartiallyChecked());
    expect(itemOf(section, 'Inter')).toHaveTextContent(`faltam ${money(6000)} de ${money(32350)}`);
  });

  it('mostra o que veio da fatura anterior e o que passou para a próxima', async () => {
    db.carryovers.push({
      workspace_id: SEED_WS,
      from_cycle_id: SEED.cycles.closed,
      to_cycle_id: SEED.cycles.open,
      person_id: null,
      account_id: SEED.accounts.inter,
      amount_cents: 6000,
    });
    const { section, unmount } = await renderDashboard();
    const li = itemOf(section, 'Inter');
    expect(li).toHaveTextContent(`Inclui ${money(6000)} da fatura anterior`);
    expect(li).toHaveTextContent(money(32350));
    expect(itemOf(section, 'Nubank')).not.toHaveTextContent(/fatura anterior/);
    unmount();
    store.stop();

    payInAdvance(4000);
    closeAndCarry(
      SEED_WS,
      db.cycles.find((c) => c.id === SEED.cycles.open)!,
      '2027-01-10T12:00:00Z',
    );
    const view = await renderDashboard();
    expect(itemOf(view.section, 'Inter')).toHaveTextContent(
      `${money(28350)} passaram para a próxima fatura`,
    );
  });
});

/** Um item `payable` do Bruno, como o BE-110 devolve. */
function payable(overrides: Partial<PersonItem>): ChecklistItem {
  return {
    item_kind: 'payable',
    item_id: SEED.people.friend,
    label: 'Bruno',
    type: 'expense',
    due_date: null,
    amount_cents: 3000,
    pending_cents: 3000,
    is_settled: false,
    owed_cents: 0,
    settled_cents: 3000,
    received_cents: 3000,
    agreed_cents: null,
    deferred_cents: 0,
    carried_in_cents: 0,
    forecast_in_cents: 0,
    ...overrides,
  };
}

function serveChecklist({ expenses }: { expenses: ChecklistItem[] }) {
  server.use(
    http.get(wsUrl('/cycles/:id/checklist'), () => HttpResponse.json({ expenses, incomes: [] })),
  );
}

describe('Painel: excluir parcelamento pelo checklist (FE-138)', () => {
  const PLAN = mockId('plan', 1);
  const add = (settled: boolean) =>
    db.transactions.push({
      ...makeTransaction({
        id: mockId('transaction', 106),
        cycle_id: SEED.cycles.open,
        account_id: SEED.accounts.checking,
        description: 'Notebook',
        amount_cents: 28063,
        occurred_on: '2026-12-05',
        settled_at: settled ? '2026-12-06T12:00:00Z' : null,
        is_settled: settled,
        installment_plan_id: PLAN,
        installment_number: 6,
        installments_count: 12,
      }),
      workspace_id: SEED_WS,
    });

  it('os três pontinhos da parcela excluem o parcelamento, e o item some', async () => {
    add(false);
    const { user, section } = await renderDashboard();
    await chooseOption(user, section, 'Notebook', 'Excluir parcelamento');
    const dialog = await screen.findByRole('dialog', { name: 'Excluir Notebook?' });
    await within(dialog).findByText(/a parcela já lançada some/);
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));

    expect(await screen.findByText('Notebook excluído.')).toBeVisible();
    await waitFor(() => expect(within(section).queryByText('Notebook')).toBeNull());
    expect(db.plans.some((p) => p.id === PLAN)).toBe(false);
    expect(window.location.pathname).toBe(`/ciclos/${SEED.cycles.open}`);
  });

  it('na parcela já paga, o menu só tem a exclusão', async () => {
    add(true);
    const { user, section } = await renderDashboard();
    await user.click(within(section).getByRole('button', { name: 'Opções de Notebook' }));
    const items = await screen.findAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual(['Excluir parcelamento']);
  });

  it('item que não é parcela não tem a opção', async () => {
    const { user, section } = await renderDashboard();
    await user.click(within(section).getByRole('button', { name: 'Opções de Condomínio' }));
    await screen.findByRole('menuitem', { name: 'Ajustar data' });
    expect(screen.queryByRole('menuitem', { name: 'Excluir parcelamento' })).toBeNull();
  });
});

describe('Painel: abrir o item pelo nome (FE-169)', () => {
  const add = (id: number, overrides: Partial<Parameters<typeof makeTransaction>[0]>) =>
    db.transactions.push({
      ...makeTransaction({
        id: mockId('transaction', id),
        cycle_id: SEED.cycles.open,
        account_id: SEED.accounts.checking,
        amount_cents: 10000,
        occurred_on: '2026-12-05',
        settled_at: null,
        is_settled: false,
        ...overrides,
      }),
      workspace_id: SEED_WS,
    });

  it('o recorrente abre o formulário dele, e voltar traz de volta ao checklist', async () => {
    const { user, section } = await renderDashboard();
    await user.click(within(section).getByRole('link', { name: 'Condomínio' }));

    expect(await screen.findByRole('form', { name: 'Editar Condomínio' })).toBeVisible();
    expect(window.location.pathname).toBe('/cadastros/recorrentes');
    await waitFor(() => expect(window.location.search).toBe(''));

    window.history.back();
    expect(await screen.findByRole('region', { name: 'Checklist' })).toBeVisible();
    expect(window.location.pathname).toBe(`/ciclos/${SEED.cycles.open}`);
  });

  it('a parcela leva ao parcelamento, e o lançamento avulso não é link', async () => {
    add(107, {
      description: 'Notebook',
      installment_plan_id: mockId('plan', 1),
      installment_number: 6,
      installments_count: 12,
    });
    add(108, { description: 'Presente' });
    const { section } = await renderDashboard();
    expect(within(section).getByRole('link', { name: 'Notebook' })).toHaveAttribute(
      'href',
      `/prestacoes/${mockId('plan', 1)}`,
    );
    expect(within(section).getByText('Presente')).toBeVisible();
    expect(within(section).queryByRole('link', { name: 'Presente' })).toBeNull();
  });
});

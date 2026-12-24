import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db, workspacesOf } from '@/test/db';
import { errorOnce } from '@/test/errors';
import { makeAccount, makePlan } from '@/test/factories';
import { apiUrl, wsUrl } from '@/test/handlers';
import { mockMe, SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;

beforeEach(() => {
  db.plans = [];
});

afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  notifications.clean();
  notifications.cleanQueue();
});

async function renderAccounts() {
  window.history.replaceState(null, '', '/cadastros/contas');
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  await screen.findByRole('heading', { name: 'Cartões de crédito' });
  return { user, ...utils };
}

function spyWrites() {
  const calls: { call: string; body: Record<string, unknown> }[] = [];
  server.events.on('request:start', ({ request }) => {
    const resource = new URL(request.url).pathname.split(`${SEED_WS}/`)[1];
    if (request.method === 'GET' || !resource) return;
    const entry = {
      call: `${request.method} ${resource.split('/')[0]}`,
      body: {} as Record<string, unknown>,
    };
    calls.push(entry);
    void request
      .clone()
      .json()
      .then((body) => (entry.body = body as Record<string, unknown>));
  });
  return calls;
}

const addLoan = (archived = false) => {
  const account = makeAccount({
    name: 'Banco Exemplo',
    kind: 'loan',
    closing_day: null,
    due_day: 15,
    credit_limit_cents: null,
    archived_at: archived ? '2026-12-01T10:00:00Z' : null,
  });
  db.accounts.push({ ...account, workspace_id: SEED_WS });
  return account;
};

async function openNewLoan(user: UserEvent) {
  await user.click(screen.getByRole('button', { name: 'Nova conta' }));
  const form = await screen.findByRole('form', { name: 'Nova conta' });
  await user.type(within(form).getByLabelText(/^Nome/), 'Banco Exemplo');
  await user.selectOptions(within(form).getByLabelText(/^Tipo/), 'Empréstimo');
  await within(form).findByRole('group', { name: 'Parcelas do empréstimo' });
  return form;
}

async function fill(user: UserEvent, form: HTMLElement, count = '12', next = '6') {
  await user.type(await within(form).findByLabelText(/^Valor da parcela/), '350');
  await user.type(within(form).getByLabelText(/^Número de parcelas/), count);
  await user.type(within(form).getByLabelText(/^Próxima parcela/), next);
}

const save = (user: UserEvent, form: HTMLElement) =>
  user.click(within(form).getByRole('button', { name: 'Salvar' }));

describe('Empréstimo entra nas despesas (FE-124)', () => {
  it('conta nova cria também o parcelamento, e a parcela cai no ciclo atual', async () => {
    const calls = spyWrites();
    const { user, container } = await renderAccounts();
    const open = db.cycles.find((c) => c.status === 'open')!;
    const form = await openNewLoan(user);
    expect(within(form).getByText(new RegExp(`no ciclo ${open.label}`))).toBeVisible();
    await fill(user, form);
    expect(within(form).getByText(/^Parcela 6 de 12 em/)).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
    await save(user, form);

    const loans = await screen.findByRole('list', { name: 'Empréstimos' });
    expect(await within(loans).findByText(/Parcela 6 de 12, R\$\s350,00 por mês/)).toBeVisible();
    expect(within(loans).queryByText(/não entra nas despesas/)).not.toBeInTheDocument();
    expect(calls.map((c) => c.call)).toEqual(['POST accounts', 'POST installment-plans']);
    const account = db.accounts.find((a) => a.name === 'Banco Exemplo')!;
    expect(calls[1]!.body).toMatchObject({
      description: 'Banco Exemplo',
      account_id: account.id,
      installment_amount_cents: 35000,
      installments_count: 12,
      current_installment: 6,
      current_reference_month: open.reference_month,
    });
    expect(
      db.transactions.find((t) => t.account_id === account.id && t.cycle_id === open.id),
    ).toMatchObject({ type: 'expense', amount_cents: 35000 });
  });

  it('desmarcado, avisa que fica fora das despesas e cria só a conta', async () => {
    const calls = spyWrites();
    const { user } = await renderAccounts();
    const form = await openNewLoan(user);
    await user.click(within(form).getByLabelText('Informar as parcelas agora'));
    expect(within(form).queryByLabelText(/^Valor da parcela/)).not.toBeInTheDocument();
    expect(
      within(form).getByText('Sem as parcelas, este empréstimo não entra nas despesas.'),
    ).toBeVisible();
    await save(user, form);
    expect(await screen.findByText('Sem parcelas: não entra nas despesas')).toBeVisible();
    expect(calls.map((c) => c.call)).toEqual(['POST accounts']);
  });

  it('parcelas vazias ou próxima parcela maior que o total não enviam nada', async () => {
    const calls = spyWrites();
    const { user } = await renderAccounts();
    const form = await openNewLoan(user);
    await save(user, form);
    expect(await within(form).findByText('Informe um valor maior que zero.')).toBeVisible();
    expect(within(form).getByText('Use de 1 a 480 parcelas.')).toBeVisible();
    expect(within(form).getByText('Informe a parcela.')).toBeVisible();
    await fill(user, form, '12', '13');
    await save(user, form);
    expect(await within(form).findByText('A parcela não pode passar de 12.')).toBeVisible();
    expect(calls).toEqual([]);
  });

  it('se o parcelamento falha, salvar de novo não repete a conta', async () => {
    const calls = spyWrites();
    const { user } = await renderAccounts();
    const form = await openNewLoan(user);
    await fill(user, form);
    errorOnce('POST', '/installment-plans', 500, 'INTERNAL');
    await save(user, form);
    expect(await within(form).findByRole('alert')).toHaveTextContent(
      /A conta foi salva, mas as parcelas não/,
    );
    await save(user, form);
    await waitFor(() => expect(form).not.toBeInTheDocument());
    expect(calls.map((c) => c.call)).toEqual([
      'POST accounts',
      'POST installment-plans',
      'POST installment-plans',
    ]);
    expect(calls[2]!.body.id).toBe(calls[1]!.body.id);
    expect(db.accounts.filter((a) => a.name === 'Banco Exemplo')).toHaveLength(1);
  });

  it('parcelamento que já tinha sido gravado conta como salvo', async () => {
    const { user } = await renderAccounts();
    const form = await openNewLoan(user);
    await fill(user, form);
    server.use(
      http.post(wsUrl('/installment-plans'), () =>
        HttpResponse.json(
          { error: { code: 'DUPLICATE_ID', message: 'x', request_id: 'r1' } },
          { status: 409 },
        ),
      ),
    );
    await save(user, form);
    await waitFor(() => expect(form).not.toBeInTheDocument());
  });

  it('conta que já existia sem parcelas: aviso, botão e só o parcelamento é criado', async () => {
    addLoan();
    const calls = spyWrites();
    const { user } = await renderAccounts();
    await user.click(
      await screen.findByRole('button', { name: 'Informar parcelas de Banco Exemplo' }),
    );
    const form = await screen.findByRole('form', { name: 'Editar Banco Exemplo' });
    await fill(user, form);
    await save(user, form);
    expect(await screen.findByText(/Parcela 6 de 12/)).toBeVisible();
    expect(screen.queryByText('Sem parcelas: não entra nas despesas')).not.toBeInTheDocument();
    expect(calls.map((c) => c.call)).toEqual(['POST installment-plans']);
  });

  it('pelo lápis, renomear não obriga a informar as parcelas', async () => {
    addLoan();
    const calls = spyWrites();
    const { user } = await renderAccounts();
    await user.click(await screen.findByRole('button', { name: 'Editar Banco Exemplo' }));
    const form = await screen.findByRole('form', { name: 'Editar Banco Exemplo' });
    expect(await within(form).findByLabelText('Informar as parcelas agora')).not.toBeChecked();
    await user.type(within(form).getByLabelText(/^Nome/), ' 2');
    await save(user, form);
    await waitFor(() => expect(calls.map((c) => c.call)).toEqual(['PATCH accounts']));
  });

  it('com parcelamento cancelado ou conta arquivada, não há aviso nem seção', async () => {
    const account = addLoan();
    db.plans.push({
      ...makePlan({ account_id: account.id, cancelled_at: '2026-12-02T10:00:00Z' }),
      workspace_id: SEED_WS,
    });
    const { user } = await renderAccounts();
    await user.click(await screen.findByRole('button', { name: 'Editar Banco Exemplo' }));
    await screen.findByRole('form', { name: 'Editar Banco Exemplo' });
    expect(screen.queryByText('Parcelas do empréstimo')).not.toBeInTheDocument();
    expect(screen.queryByText('Sem parcelas: não entra nas despesas')).not.toBeInTheDocument();
  });

  it('viewer vê o aviso, sem o botão', async () => {
    addLoan();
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
    await renderAccounts();
    expect(await screen.findByText('Sem parcelas: não entra nas despesas')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Informar parcelas/ })).not.toBeInTheDocument();
  });
});

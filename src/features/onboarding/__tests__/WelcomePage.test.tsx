import { notifications } from '@mantine/notifications';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { addMonths, todayIn } from '@/lib/dates';
import { readPreference } from '@/lib/storage';
import { db } from '@/test/db';
import { makeAccount, makePerson, makeRecurring } from '@/test/factories';
import { wsUrl } from '@/test/handlers';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;

/** Conta recém-criada: só "eu" e as categorias padrão. */
beforeEach(() => {
  db.cycles = [];
  db.accounts = [];
  db.people = db.people.filter((p) => p.is_self);
  db.splitRules = [];
  db.recurring = [];
  db.transactions = [];
  db.statements = [];
  db.settlements = [];
  db.plans = [];
});

afterEach(() => {
  store.stop();
  localStorage.clear();
  server.events.removeAllListeners();
  notifications.clean();
  notifications.cleanQueue();
});

function renderAt(path = '/bem-vindo') {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  return { user, ...render(<App sessionStore={store} queryClient={createQueryClient()} />) };
}

const TITLES = {
  accounts: 'Quais cartões e contas você usa?',
  people: 'Com quem você divide gastos?',
  split: 'Como vocês dividem?',
  recurring: 'O que se repete todo mês?',
  cycle: 'Quando começa o seu primeiro ciclo?',
};
const step = (id: keyof typeof TITLES) =>
  screen.findByRole('heading', { level: 2, name: TITLES[id] });
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const click = async (user: UserEvent, name: string | RegExp) => user.click(await button(name));
const input = (name: string | RegExp) => screen.findByRole('textbox', { name });

/** Corpos dos `POST` por recurso (`accounts`, `cycles`…). */
function spyPosts() {
  const posts: { resource: string; body: Record<string, unknown> }[] = [];
  server.events.on('request:start', ({ request }) => {
    const resource = new URL(request.url).pathname.split(`${SEED_WS}/`)[1];
    if (request.method !== 'POST' || !resource) return;
    void request
      .clone()
      .json()
      .then((body) => posts.push({ resource, body: body as Record<string, unknown> }));
  });
  return posts;
}

const addPerson = (name = 'Parceira') =>
  db.people.push({ ...makePerson({ name }), workspace_id: SEED_WS });

async function skipTo(user: UserEvent, last: 'people' | 'recurring' | 'cycle') {
  await step('accounts');
  await click(user, 'Pular este passo');
  await step('people');
  if (last === 'people') return;
  await click(user, 'Pular este passo');
  await step('recurring');
  if (last === 'recurring') return;
  await click(user, 'Pular este passo');
  await step('cycle');
}

describe('Primeiro acesso (FE-014)', () => {
  it('sugestão "Nubank" preenche nome e cor do cartão', async () => {
    const { user, container } = renderAt();
    await step('accounts');
    expect(await axe(container)).toHaveNoViolations();
    await click(user, 'Nubank');
    const form = await screen.findByRole('form', { name: 'Nova conta' });
    expect(within(form).getByRole('textbox', { name: /Nome/ })).toHaveValue('Nubank');
    expect(within(form).getByRole('textbox', { name: /Cor/ })).toHaveValue('#820AD1');
    expect(within(form).getByRole('combobox', { name: 'Tipo' })).toHaveValue('credit_card');
    expect(within(form).queryByLabelText('Limite')).not.toBeInTheDocument();
  });

  it('cartão sem vencimento não avança e mostra o erro no campo', async () => {
    const posts = spyPosts();
    const { user } = renderAt();
    await click(user, 'Nubank');
    await click(user, 'Salvar');
    expect(await screen.findByRole('textbox', { name: /vencimento/ })).toBeInvalid();
    expect(posts).toHaveLength(0);
    // Com o formulário aberto não dá para seguir e perder o que foi digitado.
    expect(screen.queryByRole('button', { name: /Continuar|Pular/ })).not.toBeInTheDocument();
  });

  it('empréstimo cadastrado aqui vira despesa do primeiro ciclo (FE-124)', async () => {
    const posts = spyPosts();
    const { user } = renderAt();
    await click(user, 'Empréstimo');
    await user.type(await input(/^Valor da parcela/), '350');
    await user.type(await input(/^Número de parcelas/), '12');
    await user.type(await input(/^Próxima parcela/), '6');
    await click(user, 'Salvar');
    const list = await screen.findByRole('list', { name: 'Contas cadastradas' });
    expect(await within(list).findByText(/Parcela 6 de 12, R\$\s350,00 por mês/)).toBeVisible();
    expect(posts.map((p) => p.resource)).toEqual(['accounts', 'installment-plans']);
    await click(user, 'Continuar');
    await click(user, 'Pular este passo');
    await click(user, 'Pular este passo');
    await click(user, 'Criar ciclo');
    await waitFor(() => expect(db.cycles).toHaveLength(1));
    // A parcela informada é a do mês do ciclo criado, então o servidor a lança nele (BE-052).
    expect(posts[1]!.body).toMatchObject({
      current_installment: 6,
      current_reference_month: posts[2]!.body.reference_month,
    });
  });

  it('o passo Divisão só aparece se houver pessoa cadastrada', async () => {
    const { user, unmount } = renderAt();
    await skipTo(user, 'recurring');
    const nav = screen.getByRole('navigation', { name: 'Passos' });
    expect(within(nav).queryByRole('button', { name: /Divisão/ })).not.toBeInTheDocument();
    unmount();
    store.stop();
    localStorage.clear();

    addPerson();
    renderAt();
    const again = await screen.findByRole('navigation', { name: 'Passos' });
    expect(within(again).getByRole('button', { name: /Divisão/ })).toBeVisible();
  });

  it('renda 9.000 e 6.000 mostram 60% e 40%', async () => {
    addPerson();
    db.accounts.push({ ...makeAccount(), workspace_id: SEED_WS });
    const { user, container } = renderAt();
    await step('split');
    await click(user, 'Proporcional à renda');
    await user.type(await input('Renda de Ana'), '9000');
    await user.type(await input('Renda de Parceira'), '6000');
    const form = screen.getByRole('form', { name: 'Nova regra de divisão' });
    await waitFor(() => expect(form).toHaveTextContent(/60%/));
    expect(form).toHaveTextContent(/40%/);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('o último passo calcula o rótulo dez-26-jan-27 para 05/12/2026 a 04/01/2027', async () => {
    const { user, container } = renderAt();
    await skipTo(user, 'cycle');
    fireEvent.change(screen.getByLabelText(/Início/), { target: { value: '2026-12-05' } });
    fireEvent.change(screen.getByLabelText(/Fim/), { target: { value: '2027-01-04' } });
    expect(await screen.findByText('dez-26-jan-27')).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('o período vem do dia do salário e mostra quando cada conta vence (FE-117)', async () => {
    db.recurring.push(
      {
        ...makeRecurring({
          type: 'income',
          description: 'Salário',
          amount_cents: 500000,
          day_of_month: 28,
          starts_on_month: '2026-01-01',
        }),
        workspace_id: SEED_WS,
      },
      {
        ...makeRecurring({
          type: 'expense',
          description: 'Aluguel',
          day_of_month: 10,
          account_id: null,
          starts_on_month: '2026-01-01',
        }),
        workspace_id: SEED_WS,
      },
    );
    const { user, container } = renderAt();
    await step('accounts');
    await click(user, 'Pular este passo');
    await step('people');
    await click(user, 'Pular este passo');
    await step('recurring');
    await click(user, 'Continuar');
    await step('cycle');

    expect(await input(/Dia do salário/)).toHaveValue('28');
    fireEvent.change(screen.getByLabelText(/Mês de referência/), { target: { value: '2026-12' } });
    expect(screen.getByLabelText(/Início/)).toHaveValue('2026-12-28');
    expect(screen.getByLabelText(/Fim/)).toHaveValue('2027-01-27');
    expect(screen.getByText('dez-26-jan-27')).toBeVisible();
    expect(
      screen.getByText('O salário de 28/12/2026 paga o que vence até 27/01/2027.'),
    ).toBeVisible();
    expect(screen.getByText('Aluguel')).toBeVisible();
    expect(screen.getByText('10/01')).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('dia do salário inválido mostra o erro no campo e não cria', async () => {
    const posts = spyPosts();
    const { user } = renderAt();
    await skipTo(user, 'cycle');
    const payday = await input(/Dia do salário/);
    await user.clear(payday);
    await user.type(payday, '32');
    await click(user, 'Criar ciclo');
    expect(await screen.findByText('Use um dia de 1 a 31.')).toBeVisible();
    expect(posts).toHaveLength(0);
  });

  it('pular tudo cria um ciclo vazio com status open e abre o painel', async () => {
    const posts = spyPosts();
    const { user } = renderAt();
    await skipTo(user, 'cycle');
    await click(user, 'Criar ciclo');
    await waitFor(() => expect(db.cycles).toHaveLength(1));
    await waitFor(() => expect(window.location.pathname).toBe(`/ciclos/${db.cycles[0]!.id}`));
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      resource: 'cycles',
      body: { status: 'open', reference_month: `${todayIn('America/Sao_Paulo').slice(0, 7)}-01` },
    });
    expect(await screen.findByText('Ciclo criado.')).toBeVisible();
  });

  it('do cadastro ao ciclo: 2 cartões, 1 pessoa, 1 regra e 2 recorrentes, sem sair da tela', async () => {
    const posts = spyPosts();
    const { user } = renderAt();
    await step('accounts');
    for (const [name, closing, due] of [
      ['Nubank', '4', '12'],
      ['Inter', '3', '10'],
    ] as const) {
      await click(user, name);
      await user.type(await input(/fechamento/), closing);
      await user.type(await input(/vencimento/), due);
      await click(user, 'Salvar');
      await waitFor(() => expect(screen.queryByRole('form')).not.toBeInTheDocument());
    }
    expect(
      within(screen.getByRole('list', { name: 'Contas cadastradas' })).getAllByRole('listitem'),
    ).toHaveLength(2);
    await click(user, 'Continuar');

    await step('people');
    await click(user, 'Parceira');
    await click(user, 'Salvar');
    await click(user, 'Continuar');

    await step('split');
    await click(user, 'Metade para cada um');
    await click(user, 'Salvar');
    await click(user, 'Continuar');

    await step('recurring');
    for (const [name, value] of [
      ['Salário', '9000'],
      ['Condomínio', '650'],
    ] as const) {
      await click(user, name);
      await user.type(await input(/^Valor/), value);
      await click(user, 'Salvar');
      await waitFor(() => expect(screen.queryByRole('form')).not.toBeInTheDocument());
    }
    await click(user, 'Continuar');

    await step('cycle');
    const month = todayIn('America/Sao_Paulo').slice(0, 7);
    const payday = await input(/Dia do salário/);
    expect(payday).toHaveValue('1');
    await user.clear(payday);
    await user.type(payday, '5');
    expect(screen.getByLabelText(/Início/)).toHaveValue(`${month}-05`);
    expect(screen.getByLabelText(/Fim/)).toHaveValue(
      `${addMonths(`${month}-01`, 1).slice(0, 7)}-04`,
    );
    await click(user, 'Criar ciclo');

    expect(await screen.findByText('Ciclo criado com 2 itens recorrentes.')).toBeVisible();
    await waitFor(() => expect(window.location.pathname).toBe(`/ciclos/${db.cycles[0]!.id}`));
    expect(posts.map((p) => p.resource)).toEqual([
      'accounts',
      'accounts',
      'people',
      'split-rules',
      'recurring-templates',
      'recurring-templates',
      'cycles',
    ]);
    expect(posts[0]!.body).toMatchObject({ institution: 'Nubank', closing_day: 4, due_day: 12 });
    expect((posts[3]!.body.participants as unknown[]).length).toBe(2);
    expect(posts[4]!.body).toMatchObject({
      type: 'income',
      starts_on_month: `${month}-01`,
      apply_to_open_cycles: false,
    });
  });

  it('recarregar retoma no primeiro passo vazio, sem voltar aos pulados', async () => {
    const view = renderAt();
    await step('accounts');
    await click(view.user, 'Pular este passo');
    await step('people');
    view.unmount();
    store.stop();

    const { unmount } = renderAt();
    await step('people');
    unmount();
    store.stop();

    addPerson();
    renderAt();
    await step('split');
  });

  it('mês anterior avisa que os recorrentes não entram', async () => {
    const { user } = renderAt();
    await skipTo(user, 'recurring');
    await click(user, 'Luz');
    await user.type(await input(/^Valor/), '120');
    await click(user, 'Salvar');
    await click(user, 'Continuar');
    await step('cycle');
    expect(screen.queryByText(/não entram neste ciclo/)).not.toBeInTheDocument();
    const previous = addMonths(`${todayIn('America/Sao_Paulo').slice(0, 7)}-01`, -1).slice(0, 7);
    fireEvent.change(screen.getByLabelText(/Mês de referência/), { target: { value: previous } });
    expect(await screen.findByText(/Os itens recorrentes começam em .* não entram/)).toBeVisible();
    expect(screen.getByLabelText(/Início/)).toHaveValue(`${previous}-01`);
  });

  it('erro ao criar o ciclo aparece no passo', async () => {
    server.use(
      http.post(wsUrl('/cycles'), () =>
        HttpResponse.json(
          { error: { code: 'OPEN_CYCLE_EXISTS', message: 'x', request_id: 'r1' } },
          { status: 409 },
        ),
      ),
    );
    const { user } = renderAt();
    await skipTo(user, 'cycle');
    await click(user, 'Criar ciclo');
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(window.location.pathname).toBe('/bem-vindo');
  });

  it('"Configurar depois" vai para /ciclos com aviso, e dá para continuar de lá', async () => {
    const { user } = renderAt();
    await step('accounts');
    await click(user, 'Configurar depois');
    await waitFor(() => expect(window.location.pathname).toBe('/ciclos'));
    expect(await screen.findByText(/continue a configuração pela tela de Ciclos/)).toBeVisible();
    await user.click(await screen.findByRole('link', { name: 'Continuar a configuração' }));
    await step('accounts');
  });

  it('depois de Sair, os passos pulados não existem mais', async () => {
    const { user } = renderAt();
    await skipTo(user, 'people');
    expect(readPreference(`onboarding-skipped:${SEED_WS}`)).toEqual(['accounts']);
    await click(user, 'Conta de Ana');
    await user.click(await screen.findByRole('menuitem', { name: 'Sair' }));
    await waitFor(() => expect(window.location.pathname).toBe('/entrar'));
    expect(readPreference(`onboarding-skipped:${SEED_WS}`)).toBeNull();
  });

  it('quem já tem ciclo vai para o painel', async () => {
    db.cycles.push({
      id: SEED.cycles.open,
      label: 'dez-26',
      reference_month: '2026-12-01',
      start_date: '2026-12-01',
      end_date: '2026-12-31',
      status: 'open',
      notes: null,
      created_at: '2026-12-01T10:00:00Z',
      closed_at: null,
      workspace_id: SEED_WS,
    });
    renderAt();
    await waitFor(() => expect(window.location.pathname).toBe(`/ciclos/${SEED.cycles.open}`));
  });
});

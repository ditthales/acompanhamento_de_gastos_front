import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { formatMoney as format } from '@/lib/money';
import { db, scoped } from '@/test/db';
import { makeCycle, makePerson, mockId } from '@/test/factories';
import { apiUrl } from '@/test/handlers';
import { personTotal } from '@/test/person-balances';
import { SEED, SEED_WS, SHARED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import type { DebtDetail } from '../types';

const CAIO = mockId('user', 40);
const CAIO_WS = mockId('workspace', 40);
const PERSON = SEED.people.partner;

const stores: SessionStore[] = [];
afterEach(() => stores.splice(0).forEach((store) => store.stop()));

/** Caio tem conta, um espaço próprio vazio e o cadastro ligado a uma pessoa do espaço da Ana. */
function guest(personId: string | null = PERSON) {
  db.users.push({ ...db.users[0]!, id: CAIO, email: 'caio@exemplo.com', display_name: 'Caio' });
  db.workspaces.push({
    id: CAIO_WS,
    name: 'Espaço do Caio',
    currency: 'BRL',
    created_at: '2026-12-01T12:00:00Z',
  });
  db.members.push({ workspace_id: CAIO_WS, user_id: CAIO, role: 'owner' });
  db.people.push(...scoped(CAIO_WS, [makePerson({ name: 'Caio', is_self: true })]));
  if (personId) db.personLinks.push({ person_id: personId, user_id: CAIO });
  db.auth = { signedIn: true, userId: CAIO };
}

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  const store = createSessionStore({ createChannel: () => hub.channel() });
  stores.push(store);
  return { user: userEvent.setup(), store, ...render(<App sessionStore={store} />) };
}

/** O espaço depois de "R$" não quebra; o `toHaveTextContent` compara com um comum. */
const formatMoney = (cents: number) => format(cents).replace(/\s/g, ' ');
const path = () => window.location.pathname;
const total = () =>
  screen.findByText(/^(Você deve|Tudo em dia|.+ te deve)/, { selector: 'p, p > span:only-child' });

/** Uma resposta pronta, para os saldos que o cenário da Ana não tem. */
function answer(detail: Partial<DebtDetail>) {
  const body: DebtDetail = {
    person_id: PERSON,
    owner_name: 'Ana',
    workspace_name: 'Minhas finanças',
    total_balance_cents: 0,
    cycles: [],
    ...detail,
  };
  server.use(http.get(apiUrl('/v1/debts/:id'), () => HttpResponse.json(body)));
}

const cycle = (n: number, extra: Partial<DebtDetail['cycles'][number]> = {}) => ({
  cycle_id: mockId('cycle', 100 + n),
  label: `ciclo ${n}`,
  reference_month: `2026-${String(n).padStart(2, '0')}-01`,
  status: 'open' as const,
  owed_cents: 0,
  owed_to_me_cents: 0,
  paid_cents: 0,
  received_cents: 0,
  carried_in_cents: 0,
  carried_out_cents: 0,
  balance_cents: 0,
  ...extra,
});
const item = (extra: Partial<NonNullable<DebtDetail['items']>[number]>) => ({
  kind: 'share' as const,
  occurred_on: '2026-12-10',
  description: 'Mercado',
  amount_cents: 1000,
  is_paid: false,
  installment_number: null,
  installments_count: null,
  ...extra,
});

describe('/o-que-devo (FE-143)', () => {
  it('mostra o mesmo saldo do extrato da dona, sem o total de nenhuma compra', async () => {
    guest();
    const cents = personTotal(SEED_WS, PERSON);
    expect(cents).toBeGreaterThan(0);
    const { container } = renderAt('/o-que-devo');

    expect(await screen.findByRole('heading', { name: 'Sua conta com Ana' })).toBeVisible();
    expect(await total()).toHaveTextContent(`Você deve ${formatMoney(cents)} a Ana`);
    expect(screen.getByText(/^Só Ana registra pagamentos/)).toBeVisible();

    const list = await screen.findByRole('list', { name: 'Você paga a Ana' });
    const shares = db.transactions.filter(
      (t) => t.cycle_id === SEED.cycles.open && t.shares.some((s) => s.person_id === PERSON),
    );
    expect(shares.length).toBeGreaterThan(0);
    for (const t of shares) {
      expect(within(list).getAllByText(new RegExp(t.description))[0]).toBeVisible();
      const mine = t.shares.find((s) => s.person_id === PERSON)!.amount_cents;
      if (mine !== t.amount_cents) {
        expect(container).not.toHaveTextContent(formatMoney(t.amount_cents));
      }
    }
    expect(await axe(container)).toHaveNoViolations();
  });

  it('em dia', async () => {
    guest();
    answer({ total_balance_cents: 0 });
    renderAt('/o-que-devo');
    expect(await total()).toHaveTextContent('Tudo em dia');
    expect(screen.getByRole('heading', { name: 'Nada dividido ainda' })).toBeVisible();
  });

  it('a dona é quem deve: "Ana te deve"', async () => {
    guest();
    answer({
      total_balance_cents: -3000,
      cycles: [cycle(12, { owed_to_me_cents: 3000, balance_cents: -3000 })],
      items: [item({ kind: 'paid_by_me', description: 'Jantar', amount_cents: -3000 })],
    });
    renderAt('/o-que-devo');
    expect(await total()).toHaveTextContent(`Ana te deve ${formatMoney(3000)}`);
    const list = await screen.findByRole('list', { name: 'Ana paga a você' });
    expect(within(list).getByRole('listitem')).toHaveTextContent(`Jantar`);
    expect(within(list).getByRole('listitem')).toHaveTextContent(formatMoney(3000));
  });

  it('ciclo com o que veio de antes, parcela, pagamento e o que passou para o próximo', async () => {
    guest();
    answer({
      total_balance_cents: 0,
      cycles: [
        cycle(12, {
          owed_cents: 10000,
          paid_cents: 4000,
          carried_in_cents: 2500,
          carried_out_cents: 8500,
        }),
      ],
      items: [
        item({ kind: 'carried_in', occurred_on: null, description: 'nov-26', amount_cents: 2500 }),
        item({
          description: 'Geladeira',
          amount_cents: 10000,
          installment_number: 3,
          installments_count: 12,
        }),
        item({ kind: 'payment', description: null, amount_cents: -4000, is_paid: true }),
        item({
          kind: 'carried_out',
          occurred_on: null,
          description: 'jan-27',
          amount_cents: -8500,
        }),
      ],
    });
    renderAt('/o-que-devo');
    const mine = await screen.findByRole('list', { name: 'Você paga a Ana' });
    expect(within(mine).getByText('3 de 12')).toBeVisible();
    const payments = screen.getByRole('list', { name: 'Pagamentos' });
    expect(within(payments).getByRole('listitem')).toHaveTextContent(
      `Você pagou a Ana 10/12 ${formatMoney(4000)}`,
    );
    const terms = screen.getAllByRole('term').map((el) => el.textContent);
    const values = screen.getAllByRole('definition').map((el) => el.textContent);
    expect(terms.map((term, i) => `${term}: ${values[i]!.replace(/\s/g, ' ')}`)).toEqual([
      `Veio de nov-26: ${formatMoney(2500)}`,
      `Sua parte neste ciclo: ${formatMoney(10000)}`,
      `Você já pagou: ${formatMoney(-4000)}`,
      `Passou para jan-27: ${formatMoney(-8500)}`,
      `Tudo em dia: ${formatMoney(0)}`,
    ]);
  });

  it('várias contas: primeiro a lista, e cada uma abre a sua', async () => {
    guest();
    const other = makePerson({ name: 'Caio' });
    db.people.push(...scoped(SHARED_WS, [other]));
    db.personLinks.push({ person_id: other.id, user_id: CAIO });
    const { user } = renderAt('/o-que-devo');
    const list = await screen.findByRole('list', { name: 'O que devo' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    await user.click(within(list).getByRole('link', { name: /Minhas finanças/ }));
    await waitFor(() => expect(path()).toBe(`/o-que-devo/${PERSON}`));
    expect(await screen.findByRole('heading', { name: 'Sua conta com Ana' })).toBeVisible();
    await user.click(await screen.findByRole('link', { name: 'O que devo' }));
    expect(await screen.findByRole('list', { name: 'O que devo' })).toBeVisible();
  });

  it('perdeu o acesso: explica', async () => {
    guest(null);
    renderAt(`/o-que-devo/${PERSON}`);
    expect(
      await screen.findByRole('heading', { name: 'Nenhuma conta para mostrar' }),
    ).toBeVisible();
    expect(screen.getByText(/pode ter tirado o acesso/)).toBeVisible();
  });

  it('perdeu o acesso com a tela aberta: abrir outro ciclo explica', async () => {
    guest();
    const { user } = renderAt('/o-que-devo');
    await screen.findByRole('list', { name: 'Você paga a Ana' });
    db.personLinks = [];
    const cycles = within(screen.getByRole('list', { name: 'Sua conta por ciclo' }));
    await user.click(cycles.getAllByRole('button', { expanded: false })[0]!);
    expect(
      await screen.findByRole('heading', { name: 'Nenhuma conta para mostrar' }),
    ).toBeVisible();
  });
});

describe('app reduzido (FE-143, D-039)', () => {
  it('abre direto na conta, sem menu, ciclos nem busca', async () => {
    guest();
    renderAt('/');
    await waitFor(() => expect(path()).toBe('/o-que-devo'));
    await total();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Buscar/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Conta de Caio' })).toBeVisible();
  });

  it.each([`/ciclos/${SEED.cycles.open}`, '/pessoas', '/configuracoes/membros', '/nao-existe'])(
    'endereço do app inteiro (%s) leva à conta',
    async (url) => {
      guest();
      renderAt(url);
      await waitFor(() => expect(path()).toBe('/o-que-devo'));
    },
  );

  it('nas configurações, só o que é da pessoa', async () => {
    guest();
    renderAt('/configuracoes');
    expect(await screen.findByRole('heading', { name: 'Senha' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Membros' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Seus dados' })).not.toBeInTheDocument();
  });

  it('quer usar para si: começa o espaço próprio, e dá para voltar', async () => {
    guest();
    const { user } = renderAt('/o-que-devo');
    await user.click(await screen.findByRole('link', { name: 'Organizar meus gastos' }));
    await waitFor(() => expect(path()).toBe('/bem-vindo'));
    await user.click(await screen.findByRole('button', { name: 'Voltar para o que devo' }));
    await waitFor(() => expect(path()).toBe('/o-que-devo'));
  });

  it('com algo no espaço próprio: o app inteiro, com "O que devo" no menu', async () => {
    guest();
    db.cycles.push(
      ...scoped(CAIO_WS, [makeCycle({ id: mockId('cycle', 140), label: 'dez', status: 'open' })]),
    );
    const { user } = renderAt('/');
    await waitFor(() => expect(path()).toMatch(/^\/ciclos\//));
    const menu = await screen.findByRole('navigation', { name: 'Menu principal' });
    await user.click(await within(menu).findByRole('link', { name: 'O que devo' }));
    await waitFor(() => expect(path()).toBe('/o-que-devo'));
    expect(await total()).toBeVisible();
  });

  it('sem conta com ninguém: o menu não muda', async () => {
    renderAt('/pessoas');
    const menu = await screen.findByRole('navigation', { name: 'Menu principal' });
    expect(within(menu).getByRole('link', { name: 'Pessoas' })).toBeVisible();
    expect(within(menu).queryByRole('link', { name: 'O que devo' })).not.toBeInTheDocument();
  });

  it('o servidor sem /v1/debts: o app inteiro continua', async () => {
    server.use(
      http.get(apiUrl('/v1/debts'), () =>
        HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'x' } }, { status: 404 }),
      ),
    );
    guest();
    renderAt('/');
    await waitFor(() => expect(path()).toBe('/bem-vindo'));
  });
});

describe('de quem são os números (FE-143)', () => {
  it('outro membro vê de quem é a "minha parte", até dizer que entendeu', async () => {
    guest(null);
    db.members.push({ workspace_id: SEED_WS, user_id: CAIO, role: 'editor' });
    db.users.at(-1)!.default_workspace_id = SEED_WS;
    const { user } = renderAt('/pessoas');
    const note = await screen.findByRole('region', { name: 'De quem são os números' });
    expect(note).toHaveTextContent('do ponto de vista de Ana');
    await user.click(within(note).getByRole('button', { name: 'Entendi' }));
    expect(note).not.toBeInTheDocument();
  });

  it('a própria Ana não vê o aviso', async () => {
    renderAt('/pessoas');
    await screen.findByRole('heading', { name: 'Pessoas' });
    expect(screen.queryByRole('region', { name: 'De quem são os números' })).toBeNull();
  });
});

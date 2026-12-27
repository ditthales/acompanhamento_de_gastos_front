import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { formatMoney } from '@/lib/money';
import { db } from '@/test/db';
import { makeTransaction, mockId } from '@/test/factories';
import { cycleStatements } from '@/test/handlers/cycle-views';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
});

async function renderList(search = '', cycleId: string = SEED.cycles.open) {
  window.history.replaceState(null, '', `/ciclos/${cycleId}/lancamentos${search}`);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  await screen.findByRole('heading', { level: 1, name: 'Lançamentos' });
  return { user, ...utils };
}

/** O texto como aparece na tela (o Testing Library normaliza o espaço não separável). */
const money = (cents: number) => formatMoney(cents).replace(/\s/g, ' ');

/** Grava a query string das chamadas a `GET …/transactions`. */
function spyList() {
  const searches: URLSearchParams[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname.endsWith('/transactions')) {
      searches.push(url.searchParams);
    }
  });
  return searches;
}

const groupNames = () =>
  screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);

const addTransaction = (overrides: Parameters<typeof makeTransaction>[0]) =>
  db.transactions.push({ ...makeTransaction(overrides), workspace_id: SEED_WS });

describe('Lista de lançamentos (FE-050)', () => {
  it('agrupa por conta respeitando sort_order, com "Sem conta" no fim', async () => {
    db.accounts.find((a) => a.id === SEED.accounts.nubank)!.sort_order = 0;
    addTransaction({ account_id: null, description: 'Feira', amount_cents: 3000 });
    const { container } = await renderList();

    await screen.findByRole('region', { name: 'Inter' });
    expect(groupNames()).toEqual(['Nubank', 'Inter', 'Conta corrente', 'Sem conta']);
    const noAccount = screen.getByRole('region', { name: 'Sem conta' });
    expect(within(noAccount).getByText('Feira')).toBeInTheDocument();

    expect(await axe(container)).toHaveNoViolations();
  });

  it('o total de cada cartão é igual ao valor da fatura, com vencimento e situação', async () => {
    await renderList();
    const statements = cycleStatements(SEED_WS, SEED.cycles.open);
    for (const statement of statements) {
      const group = await screen.findByRole('region', { name: statement.account_name });
      expect(within(group).getByRole('banner')).toHaveTextContent(money(statement.amount_cents));
      expect(group).toHaveTextContent('Em aberto');
    }
    expect(screen.getByRole('region', { name: 'Inter' })).toHaveTextContent(
      'Fatura vence 10/01/2027',
    );
  });

  it('parcela mostra 6/10 e estorno mostra o valor negativo em vermelho', async () => {
    addTransaction({
      description: 'Notebook',
      amount_cents: 35000,
      installment_plan_id: mockId('plan', 1),
      installment_number: 6,
      installments_count: 10,
    });
    addTransaction({ description: 'Estorno loja', amount_cents: -5000 });
    await renderList();

    const notebook = await screen.findByRole('link', { name: /Notebook/ });
    expect(notebook).toHaveTextContent('Parcela 6/10');
    const refund = within(screen.getByRole('link', { name: /Estorno loja/ })).getByText(
      money(-5000),
    );
    expect(refund).toHaveTextContent('-R$');
    expect(refund.style.getPropertyValue('color')).toBe('var(--mantine-color-red-8)');
  });

  it('mudar filtro atualiza a URL e refaz a consulta com os parâmetros certos', async () => {
    const searches = spyList();
    const { user } = await renderList();
    await screen.findByRole('region', { name: 'Inter' });

    await user.click(screen.getByRole('switch', { name: 'Só pendentes' }));
    await waitFor(() => expect(searches.at(-1)?.get('pending_only')).toBe('true'));
    expect(new URLSearchParams(window.location.search).get('pending_only')).toBe('true');

    await user.type(screen.getByRole('searchbox', { name: 'Buscar na descrição' }), 'cafe');
    await waitFor(() => expect(searches.at(-1)?.get('q')).toBe('cafe'));
    expect(new URLSearchParams(window.location.search).get('q')).toBe('cafe');
    expect(searches.at(-1)?.get('cycle_id')).toBe(SEED.cycles.open);
    expect(searches.at(-1)?.get('pending_only')).toBe('true');
  });

  it('filtros sobrevivem a recarregar a página', async () => {
    const searches = spyList();
    await renderList(`?type=expense&account_id=${SEED.accounts.inter}&installments=exclude`);

    await waitFor(() => expect(searches.length).toBeGreaterThan(0));
    const sent = searches.at(-1)!;
    expect(sent.get('type')).toBe('expense');
    expect(sent.getAll('account_id')).toEqual([SEED.accounts.inter]);
    expect(sent.get('installments')).toBe('exclude');
    expect(screen.getByRole('combobox', { name: 'Tipo' })).toHaveValue('Despesas');
    expect(screen.getByRole('combobox', { name: 'Parcelas' })).toHaveValue('Sem parcelas');
    expect(await screen.findByRole('region', { name: 'Inter' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Conta corrente' })).not.toBeInTheDocument();
  });

  it('"Carregar mais" usa next_cursor e acrescenta itens sem duplicar; totais vêm da resposta', async () => {
    for (let i = 0; i < 110; i++) {
      addTransaction({
        id: mockId('transaction', 1000 + i),
        description: `Compra ${i}`,
        amount_cents: 100,
        occurred_on: '2026-12-20',
        created_at: `2026-12-20T10:${String(i % 60).padStart(2, '0')}:00Z`,
      });
    }
    const searches = spyList();
    const { user } = await renderList();
    const inter = await screen.findByRole('region', { name: 'Inter' });
    const statement = cycleStatements(SEED_WS, SEED.cycles.open).find(
      (s) => s.account_name === 'Inter',
    )!;

    // 1ª página: 100 itens, mas o total do grupo e o rodapé já são do filtro inteiro.
    expect(screen.getAllByRole('listitem')).toHaveLength(100);
    expect(within(inter).getByRole('banner')).toHaveTextContent(money(statement.amount_cents));
    expect(screen.getByText('115 lançamentos')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(115));
    expect(searches.at(-1)?.get('cursor')).toBeTruthy();
    const ids = screen.getAllByRole('link', { name: /Compra/ }).map((l) => l.getAttribute('href'));
    expect(new Set(ids).size).toBe(ids.length);
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).not.toBeInTheDocument();
  });

  it('rodapé usa totals da resposta', async () => {
    await renderList();
    const all = db.transactions.filter(
      (t) => t.workspace_id === SEED_WS && t.cycle_id === SEED.cycles.open,
    );
    const sum = (type: 'expense' | 'income') =>
      all.filter((t) => t.type === type).reduce((total, t) => total + t.amount_cents, 0);
    expect(await screen.findByText(`${all.length} lançamentos`)).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toHaveTextContent(
      `Total: Entrou ${money(sum('income'))}·Saiu ${money(sum('expense'))}`,
    );
  });

  it('linha mostra minha parte e quem tem parte, e abre a edição', async () => {
    const { user } = await renderList();
    const dinner = await screen.findByRole('link', { name: /Jantar aniversário/ });
    expect(dinner).toHaveTextContent(`meu ${money(14400)}`);
    expect(dinner).toHaveTextContent('Partes de Parceira');

    await user.click(dinner);
    const params = new URLSearchParams(window.location.search);
    expect(params.get('dialog')).toBe('editar');
    expect(params.get('id')).toBe(mockId('transaction', 1));
  });

  it('visão "Lista" junta tudo por data, com a conta em cada linha', async () => {
    const { user } = await renderList();
    await screen.findByRole('region', { name: 'Inter' });

    await user.click(screen.getByRole('radio', { name: 'Lista' }));

    const list = await screen.findByRole('list', { name: 'Lançamentos do ciclo' });
    expect(window.location.search).toBe('?view=lista');
    const rows = within(list).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Uber mãe');
    expect(rows[0]).toHaveTextContent('Inter');
    expect(screen.queryByRole('region', { name: 'Inter' })).not.toBeInTheDocument();
  });

  it('Pagar marca a fatura como paga', async () => {
    const { user } = await renderList();
    const inter = await screen.findByRole('region', { name: 'Inter' });

    await user.click(within(inter).getByRole('button', { name: 'Pagar a fatura Inter' }));

    await waitFor(() => expect(inter).toHaveTextContent('Paga'));
    expect(within(inter).queryByRole('button', { name: /Pagar/ })).not.toBeInTheDocument();
    expect(db.statements.find((s) => s.id === mockId('statement', 1))!.settled_at).not.toBeNull();
  });

  it('ciclo fechado não tem Pagar', async () => {
    db.statements.push({
      ...db.statements[0]!,
      id: mockId('statement', 9),
      cycle_id: SEED.cycles.closed,
      account_id: SEED.accounts.nubank,
      account_name: 'Nubank',
    });
    await renderList('', SEED.cycles.closed);
    const nubank = await screen.findByRole('region', { name: 'Nubank' });
    expect(within(nubank).getByText('Em aberto')).toBeInTheDocument();
    expect(within(nubank).queryByRole('button', { name: /Pagar/ })).not.toBeInTheDocument();
  });

  it('sem lançamentos com os filtros, oferece limpar', async () => {
    const { user } = await renderList('?q=nada-disso');
    expect(
      await screen.findByRole('heading', { name: 'Nenhum lançamento com esses filtros' }),
    ).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Limpar filtros' }).at(-1)!);
    expect(await screen.findByRole('region', { name: 'Inter' })).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });
});

describe('Fatura paga em parte na lista por conta (FE-085)', () => {
  const inter = () => screen.findByRole('region', { name: 'Inter' });
  const carry = (cents: number, to: string = SEED.cycles.open) =>
    db.carryovers.push({
      workspace_id: SEED_WS,
      from_cycle_id: SEED.cycles.closed,
      to_cycle_id: to,
      person_id: null,
      account_id: SEED.accounts.inter,
      amount_cents: cents,
    });

  it('mostra quanto foi pago e quanto falta; "Completar" quita', async () => {
    const statement = db.statements.find((s) => s.id === mockId('statement', 1))!;
    statement.settled_at = '2026-12-20T12:00:00Z';
    statement.settled_amount_cents = 4000;
    const { user, container } = await renderList();
    const group = await inter();
    await waitFor(() => expect(group).toHaveTextContent('Paga em parte'));
    expect(group).toHaveTextContent(`Pago ${money(4000)} · faltam ${money(22350)}`);
    expect(await axe(container)).toHaveNoViolations();
    await user.click(
      within(group).getByRole('button', { name: 'Completar o pagamento da fatura Inter' }),
    );
    await waitFor(() => expect(within(group).getByText('Paga')).toBeVisible());
    expect(statement.settled_amount_cents).toBe(26350);
    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    await waitFor(() => expect(statement.settled_amount_cents).toBe(4000));
  });

  it('o resto da fatura anterior tem linha própria e entra no total do grupo', async () => {
    carry(6000);
    const { unmount } = await renderList();
    let group = await inter();
    await waitFor(() =>
      expect(group).toHaveTextContent(`Inclui ${money(6000)} da fatura anterior`),
    );
    const amount = cycleStatements(SEED_WS, SEED.cycles.open)[0]!.amount_cents;
    expect(amount).toBe(32350);
    expect(within(group).getByRole('banner')).toHaveTextContent(money(amount));
    unmount();
    store.stop();

    // Com um filtro que esconde compras, o total é só do que está na lista.
    await renderList('?q=uber');
    group = await inter();
    await waitFor(() => expect(group).toHaveTextContent('Em aberto'));
    expect(group).not.toHaveTextContent(/fatura anterior/);
  });

  it('cartão só com o resto da fatura anterior aparece, mesmo sem compras no ciclo', async () => {
    carry(6000, SEED.cycles.planned);
    db.statements.push({
      ...db.statements[0]!,
      id: mockId('statement', 9),
      cycle_id: SEED.cycles.planned,
    });
    await renderList('', SEED.cycles.planned);
    const group = await inter();
    expect(within(group).getByRole('banner')).toHaveTextContent(money(6000));
    expect(group).toHaveTextContent('Nenhuma compra neste ciclo.');
  });
});

describe('Fatura fechada na lista por conta (FE-162)', () => {
  const statement = () => db.statements.find((s) => s.id === mockId('statement', 1))!;
  const close = () =>
    Object.assign(statement(), { closed_on: '2026-12-20', closed_amount_cents: 30000 });
  const inter = () => screen.findByRole('region', { name: 'Inter' });

  it('fecha pelo cabeçalho do cartão, e o total passa a ser o valor real', async () => {
    // Data prevista já passada, para o diálogo não depender do dia em que o teste roda.
    statement().closing_date = '2026-12-20';
    const { user, container } = await renderList();
    const group = await inter();
    await user.click(await within(group).findByRole('button', { name: 'Fechar a fatura Inter' }));
    const dialog = await screen.findByRole('dialog', { name: 'Fechar a fatura Inter' });
    const amount = await within(dialog).findByRole('textbox', { name: /Valor da fatura/ });
    await user.clear(amount);
    await user.type(amount, '300');
    const save = within(dialog).getByRole('button', { name: 'Fechar fatura' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);

    await waitFor(() => expect(within(group).getByText('Fechada')).toBeVisible());
    expect(within(group).getByText('A pagar')).toBeVisible();
    expect(group).toHaveTextContent(`${money(3650)} a mais que os lançamentos`);
    expect(within(group).getByRole('banner')).toHaveTextContent(money(30000));
    expect(
      within(group).getByRole('button', { name: 'Corrigir o fechamento da fatura Inter' }),
    ).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await axe(container)).toHaveNoViolations();
  });

  it('com um filtro que esconde compras, o total é só do que está na lista', async () => {
    close();
    await renderList('?q=uber');
    const group = await inter();
    await waitFor(() => expect(group).toHaveTextContent('Fechada'));
    expect(within(group).getByRole('banner')).toHaveTextContent(money(2350));
    expect(within(group).getByRole('banner')).not.toHaveTextContent(money(6000));
  });

  it('cartão fechado aparece mesmo sem compra no ciclo; ciclo fechado não tem o botão', async () => {
    db.statements.push({
      ...statement(),
      id: mockId('statement', 9),
      cycle_id: SEED.cycles.planned,
      closed_on: '2026-12-20',
      closed_amount_cents: 1500,
    });
    db.cycles.find((c) => c.id === SEED.cycles.planned)!.status = 'closed';
    await renderList('', SEED.cycles.planned);
    const group = await inter();
    expect(within(group).getByRole('banner')).toHaveTextContent(money(1500));
    expect(within(group).queryByRole('button', { name: /fechamento/ })).not.toBeInTheDocument();
  });
});

describe('Totais separam receita e despesa (FE-086)', () => {
  const checking = () => screen.findByRole('region', { name: 'Conta corrente' });
  const totalOf = (group: HTMLElement) => within(group).getByRole('banner');
  /** Deixa na conta corrente só os lançamentos dados, sem os do seed. */
  const onlyChecking = (...rows: Parameters<typeof makeTransaction>[0][]) => {
    db.transactions = db.transactions.filter((t) => t.account_id !== SEED.accounts.checking);
    rows.forEach((row, i) =>
      addTransaction({
        id: mockId('transaction', 80 + i),
        account_id: SEED.accounts.checking,
        cycle_id: SEED.cycles.open,
        shares: [],
        ...row,
      }),
    );
  };
  const salary = { type: 'income', amount_cents: 900000, my_amount_cents: 900000 } as const;
  const condo = { type: 'expense', amount_cents: 65000, my_amount_cents: 39000 } as const;

  it('conta com salário e condomínio mostra os dois valores, sem somar', async () => {
    onlyChecking(salary, condo);
    const { container } = await renderList();
    const group = await checking();
    expect(totalOf(group)).toHaveTextContent(`Entrou ${money(900000)}·Saiu ${money(65000)}`);
    expect(group).not.toHaveTextContent(money(965000));
    expect(await axe(container)).toHaveNoViolations();
  });

  it('só despesa ou só receita: um valor, e a receita com sinal de mais', async () => {
    onlyChecking(condo);
    const { unmount } = await renderList();
    expect(totalOf(await checking())).toHaveTextContent(
      new RegExp(`1 lançamento${money(65000).replace('$', '\\$')}$`),
    );
    unmount();
    store.stop();

    onlyChecking(salary);
    await renderList();
    const total = totalOf(await checking());
    expect(total).toHaveTextContent(`Entrou +${money(900000)}`);
    expect(total).not.toHaveTextContent('Saiu');
  });

  it('"Só meu" troca grupos e rodapé para a minha parte e fica na URL', async () => {
    onlyChecking(salary, condo);
    const { user } = await renderList(`?account_id=${SEED.accounts.checking}`);
    const group = await checking();
    await user.click(screen.getByRole('radio', { name: 'Só meu' }));
    expect(window.location.search).toContain('share=mine');
    expect(totalOf(group)).toHaveTextContent(`Entrou ${money(900000)}·Saiu ${money(39000)}`);
    expect(screen.getByRole('contentinfo')).toHaveTextContent(
      `Só meu: Entrou ${money(900000)}·Saiu ${money(39000)}`,
    );
    await user.click(screen.getByRole('radio', { name: 'Total' }));
    expect(window.location.search).not.toContain('share');
  });

  it('filtro por tipo deixa só um lado', async () => {
    onlyChecking(salary, condo);
    await renderList('?type=expense');
    const total = totalOf(await checking());
    expect(total).toHaveTextContent(money(65000));
    expect(total).not.toHaveTextContent(/Entrou|Saiu/);
    expect(screen.getByRole('contentinfo')).not.toHaveTextContent(/Entrou|Saiu/);
  });

  it('estorno maior que as despesas aparece com sinal de menos', async () => {
    onlyChecking(salary, condo, {
      type: 'expense',
      amount_cents: -70000,
      my_amount_cents: -70000,
    });
    await renderList();
    expect(totalOf(await checking())).toHaveTextContent(
      `Entrou ${money(900000)}·Saiu ${money(-5000)}`,
    );
  });
});

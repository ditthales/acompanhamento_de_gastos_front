import { screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { formatMoney } from '@/lib/money';
import { clearAppStorage } from '@/lib/storage';
import { db } from '@/test/db';
import { makeSplitRule, mockId } from '@/test/factories';
import { renderWithProviders } from '@/test/render';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { SplitEditor } from '../components/SplitEditor';
import {
  applySuggestion,
  localParts,
  MINE,
  rememberRule,
  splitError,
  toSplitBody,
  type SplitState,
} from '../lib/split-editor';

afterEach(() => server.events.removeAllListeners());

const MOTHER = SEED.people.mother;
const PARTNER = SEED.people.partner;

/** O editor dentro de um "formulário": mostra o corpo que sairia e trava o Salvar com erro. */
function Harness({
  amount,
  mode = 'create',
  allowManual,
  initial = MINE,
}: {
  amount: number;
  mode?: 'create' | 'edit';
  allowManual?: boolean;
  initial?: SplitState;
}) {
  const [state, setState] = useState(initial);
  return (
    <>
      <SplitEditor
        amountCents={amount}
        value={state}
        onChange={setState}
        allowManual={allowManual}
      />
      <output aria-label="Corpo">{JSON.stringify(toSplitBody(state, amount, mode))}</output>
      <button type="button" disabled={splitError(state, amount) !== null}>
        Salvar
      </button>
    </>
  );
}

const money = (cents: number) => formatMoney(cents).replace(/\s/g, ' ');
const body = () => JSON.parse(screen.getByRole('status', { name: 'Corpo' }).textContent) as unknown;
const legend = () =>
  within(screen.getByRole('list', { name: 'Quem paga' }))
    .getAllByRole('listitem')
    .map((li) => li.textContent.replace(/\s/g, ' '));

function spyRequests(match: (url: URL, method: string) => boolean) {
  const calls: URL[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (match(url, request.method)) calls.push(url);
  });
  return calls;
}

describe('Editor de divisão (FE-052)', () => {
  it('"Só meu" sai como {} na criação e como split_rule_id null e shares [] na edição', async () => {
    const { unmount } = renderWithProviders(<Harness amount={24000} />);
    expect(await screen.findByRole('radio', { name: 'Só meu' })).toBeChecked();
    expect(body()).toEqual({});
    expect(legend()).toEqual([`Você${money(24000)}`]);
    unmount();

    renderWithProviders(<Harness amount={24000} mode="edit" />);
    await screen.findByRole('radio', { name: 'Só meu' });
    expect(body()).toEqual({ split_rule_id: null, shares: [] });
  });

  it('modo regra chama preview com o valor atual e mostra as partes devolvidas', async () => {
    const previews = spyRequests((url) => url.pathname.endsWith('/preview'));
    const { user } = renderWithProviders(<Harness amount={24000} />);

    await user.click(await screen.findByRole('radio', { name: 'Usar regra' }));
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled();
    await user.click(screen.getByRole('combobox', { name: 'Regra' }));
    await user.click(await screen.findByRole('option', { name: 'Casal proporcional à renda' }));

    expect(body()).toEqual({ split_rule_id: SEED.splitRule });
    expect(await screen.findByText('Calculado pelo servidor.')).toBeInTheDocument();
    expect(previews.at(-1)?.searchParams.get('amount_cents')).toBe('24000');
    expect(legend()).toEqual([`Você${money(14400)}`, `Parceira${money(9600)}`]);
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeEnabled();
  });

  it('manual: R$ 100,00 com Parceira R$ 30,00 mostra Você R$ 70,00', async () => {
    const { user } = renderWithProviders(<Harness amount={10000} />);
    await user.click(await screen.findByRole('radio', { name: 'Manual' }));
    await user.click(screen.getByRole('button', { name: 'Adicionar pessoa' }));
    await user.click(screen.getByRole('combobox', { name: 'Pessoa' }));
    await user.click(await screen.findByRole('option', { name: 'Parceira' }));
    await user.type(screen.getByRole('textbox', { name: 'Valor de Parceira' }), '30');

    await waitFor(() => expect(legend()).toEqual([`Você${money(7000)}`, `Parceira${money(3000)}`]));
    expect(body()).toEqual({ shares: [{ person_id: PARTNER, amount_cents: 3000 }] });
  });

  it('manual em %: 25% de R$ 100,00 vira 2500 centavos', async () => {
    const { user } = renderWithProviders(<Harness amount={10000} />);
    await user.click(await screen.findByRole('radio', { name: 'Manual' }));
    await user.click(screen.getByRole('button', { name: 'Adicionar pessoa' }));
    await user.click(screen.getByRole('combobox', { name: 'Pessoa' }));
    await user.click(await screen.findByRole('option', { name: 'Mãe' }));
    await user.click(screen.getByRole('radio', { name: '%' }));
    await user.type(screen.getByRole('textbox', { name: 'Percentual de Mãe' }), '25');

    await waitFor(() =>
      expect(body()).toEqual({ shares: [{ person_id: MOTHER, amount_cents: 2500 }] }),
    );
  });

  it('"Tudo da Mãe" cria parte igual ao valor e Você R$ 0,00', async () => {
    const { user } = renderWithProviders(<Harness amount={2350} />);
    await user.click(await screen.findByRole('radio', { name: 'Manual' }));
    await user.click(screen.getByRole('button', { name: 'Tudo de…' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Tudo de Mãe' }));

    expect(legend()).toEqual([`Você${money(0)}`, `Mãe${money(2350)}`]);
    expect(body()).toEqual({ shares: [{ person_id: MOTHER, amount_cents: 2350 }] });
  });

  it('parte maior que o valor mostra erro e bloqueia', async () => {
    const { user } = renderWithProviders(<Harness amount={10000} />);
    await user.click(await screen.findByRole('radio', { name: 'Manual' }));
    await user.click(screen.getByRole('button', { name: 'Adicionar pessoa' }));
    await user.click(screen.getByRole('combobox', { name: 'Pessoa' }));
    await user.click(await screen.findByRole('option', { name: 'Parceira' }));
    await user.type(screen.getByRole('textbox', { name: 'Valor de Parceira' }), '150');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'As partes dos outros passam do valor do lançamento.',
    );
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled();
  });

  it('estorno divide com o mesmo sinal', async () => {
    const { user } = renderWithProviders(<Harness amount={-10000} />);
    await user.click(await screen.findByRole('radio', { name: 'Manual' }));
    await user.click(screen.getByRole('button', { name: 'Adicionar pessoa' }));
    await user.click(screen.getByRole('combobox', { name: 'Pessoa' }));
    await user.click(await screen.findByRole('option', { name: 'Parceira' }));
    await user.type(screen.getByRole('textbox', { name: 'Valor de Parceira' }), '30');

    await waitFor(() =>
      expect(body()).toEqual({ shares: [{ person_id: PARTNER, amount_cents: -3000 }] }),
    );
    expect(legend()).toEqual([`Você${money(-7000)}`, `Parceira${money(-3000)}`]);
  });

  it('sem Manual, "Tudo da Mãe" cria a regra "100% Mãe" uma vez só e a escolhe', async () => {
    const posts = spyRequests(
      (url, method) => method === 'POST' && url.pathname.endsWith('/split-rules'),
    );
    const { user } = renderWithProviders(<Harness amount={35000} allowManual={false} />);
    expect(screen.queryByRole('radio', { name: 'Manual' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('radio', { name: 'Usar regra' }));

    const menu = screen.getByRole('button', { name: 'Tudo de…' });
    await user.click(menu);
    const item = await screen.findByRole('menuitem', { name: 'Tudo de Mãe' });
    await user.dblClick(item);

    await waitFor(() => expect(body()).toHaveProperty('split_rule_id'));
    const created = db.splitRules.filter((r) => r.name === '100% Mãe');
    expect(created).toHaveLength(1);
    expect(posts).toHaveLength(1);
    expect(body()).toEqual({ split_rule_id: created[0]!.id });
    await waitFor(() => expect(legend()).toContain(`Mãe${money(35000)}`));
  });

  it('sem Manual, "Tudo da Mãe" reaproveita a regra que já existe', async () => {
    const existing = mockId('splitRule', 50);
    db.splitRules.push({
      ...makeSplitRule({
        id: existing,
        name: 'Só da mãe',
        method: 'percent',
        participants: [
          {
            person_id: MOTHER,
            person_name: 'Mãe',
            is_self: false,
            percent: 100,
            income_cents: null,
            ratio: 1,
          },
        ],
      }),
      workspace_id: SEED_WS,
    });
    const posts = spyRequests(
      (url, method) => method === 'POST' && url.pathname.endsWith('/split-rules'),
    );
    const { user } = renderWithProviders(<Harness amount={35000} allowManual={false} />);
    await user.click(await screen.findByRole('radio', { name: 'Usar regra' }));
    await user.click(screen.getByRole('button', { name: 'Tudo de…' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Tudo de Mãe' }));

    expect(body()).toEqual({ split_rule_id: existing });
    expect(posts).toHaveLength(0);
  });
});

describe('Sugestão de regra por categoria', () => {
  const rules = [makeSplitRule({ id: SEED.splitRule })];
  const mercado = mockId('category', 1);

  it('prévia de regra sem mim: eu fico com 0, e o centavo vai para uma das pessoas (BE-131)', () => {
    const half = (id: string, person_name: string) => ({
      person_id: id,
      person_name,
      is_self: false,
      percent: 50,
      income_cents: null,
      ratio: 0.5,
    });
    const rule = makeSplitRule({
      method: 'percent',
      participants: [half(PARTNER, 'Parceira'), half(MOTHER, 'Mãe')],
    });
    const parts = localParts({ ...MINE, mode: 'rule', ruleId: rule.id }, 1001, rule, 'Ana');
    expect(parts.map((p) => [p.person_name, p.amount_cents])).toEqual([
      ['Ana', 0],
      ['Parceira', 500],
      ['Mãe', 501],
    ]);
  });

  it('lembra a última regra da categoria e pré-seleciona se a divisão não foi mexida', () => {
    rememberRule(mercado, { ...MINE, mode: 'rule', ruleId: SEED.splitRule });
    expect(applySuggestion(MINE, mercado, rules)).toMatchObject({
      mode: 'rule',
      ruleId: SEED.splitRule,
    });
    const touched: SplitState = { ...MINE, touched: true };
    expect(applySuggestion(touched, mercado, rules)).toBe(touched);
    // Outra categoria sem regra lembrada: volta a "Só meu".
    expect(
      applySuggestion({ ...MINE, mode: 'rule', ruleId: 'x' }, mockId('category', 2), rules),
    ).toEqual(MINE);
  });

  it('depois de Sair, a preferência não existe mais', () => {
    rememberRule(mercado, { ...MINE, mode: 'rule', ruleId: SEED.splitRule });
    expect(localStorage.getItem('gastos:split-by-category')).not.toBeNull();
    clearAppStorage(); // o que o logout chama (FE-012)
    expect(localStorage.getItem('gastos:split-by-category')).toBeNull();
    expect(applySuggestion(MINE, mercado, rules)).toEqual(MINE);
  });
});

import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { formatMoney } from '@/lib/money';
import { readPreference } from '@/lib/storage';
import { db } from '@/test/db';
import { errorOnce } from '@/test/errors';
import { makeSplitRule, makeTransaction, mockId } from '@/test/factories';
import { checklistItems } from '@/test/handlers/cycle-views';
import { personCycleBalances } from '@/test/person-balances';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  notifications.clean();
  notifications.cleanQueue();
});

const { partner, mother } = SEED.people;
const { open } = SEED.cycles;
const money = (cents: number) => formatMoney(cents).replace(/\s+/g, ' ');
type User = ReturnType<typeof userEvent.setup>;

function openApp(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  render(<App sessionStore={store} queryClient={createQueryClient()} />);
  return { user };
}

async function openForm() {
  const { user } = openApp(`/ciclos/${open}?dialog=lancamento`);
  const dialog = await screen.findByRole('dialog', { name: 'Novo lançamento' });
  await waitFor(() =>
    expect(within(dialog).getByRole('combobox', { name: 'Ciclo' })).toHaveValue('dez-26-jan-27'),
  );
  return { user, dialog };
}

/** Grava os corpos dos `POST` e `PATCH` de lançamentos. */
function spyWrites() {
  const bodies: Record<string, unknown>[] = [];
  server.events.on('request:start', ({ request }) => {
    const { pathname } = new URL(request.url);
    if (!['POST', 'PATCH'].includes(request.method) || !pathname.includes('/transactions')) return;
    void request
      .clone()
      .json()
      .then((body) => bodies.push(body as Record<string, unknown>));
  });
  return bodies;
}

const text = (dialog: HTMLElement, name: string) => within(dialog).getByRole('textbox', { name });
const button = (dialog: HTMLElement, name: string) => within(dialog).getByRole('button', { name });
const account = (dialog: HTMLElement) => within(dialog).queryByRole('combobox', { name: 'Conta' });

async function pick(user: User, dialog: HTMLElement, label: string, option: string) {
  await user.click(await within(dialog).findByRole('combobox', { name: label }));
  await user.click(await screen.findByRole('option', { name: option }));
}
/** Abre "Mais opções" e espera a animação: até lá, os campos existem mas não são acessíveis. */
async function openMore(user: User, dialog: HTMLElement) {
  const more = button(dialog, 'Mais opções');
  if (more.getAttribute('aria-expanded') !== 'true') await user.click(more);
  await waitFor(() => expect(within(dialog).getByLabelText('Vencimento')).toBeVisible());
}
async function choosePayer(user: User, dialog: HTMLElement, name: string) {
  await openMore(user, dialog);
  await pick(user, dialog, 'Quem pagou', name);
}

describe('Quem pagou a despesa (FE-081)', () => {
  it('outra pessoa esconde a conta e o "Já pago"; voltar para "eu" devolve a conta', async () => {
    const { user, dialog } = await openForm();
    await pick(user, dialog, 'Conta', 'Conta corrente');
    await openMore(user, dialog);
    expect(within(dialog).getByRole('combobox', { name: 'Quem pagou' })).toHaveValue('Ana (eu)');
    expect(within(dialog).getByRole('checkbox', { name: 'Já pago' })).toBeVisible();

    await choosePayer(user, dialog, 'Parceira');
    expect(account(dialog)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('checkbox', { name: 'Já pago' })).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Será salvo como não pago.')).not.toBeInTheDocument();

    await choosePayer(user, dialog, 'Ana (eu)');
    expect(account(dialog)).toHaveValue('Conta corrente');
  });

  it('com outra pessoa pagando, o formulário segue acessível', async () => {
    const { user, dialog } = await openForm();
    await choosePayer(user, dialog, 'Parceira');
    expect(await axe(within(dialog).getByRole('form'))).toHaveNoViolations();
  });

  it('a frase acompanha valor, divisão e estorno', async () => {
    const { user, dialog } = await openForm();
    await choosePayer(user, dialog, 'Parceira');
    expect(
      within(dialog).getByText(
        'Paga por Parceira. Informe o valor para ver quanto você vai dever.',
      ),
    ).toBeVisible();
    await user.type(text(dialog, 'Valor'), '400');
    expect(await within(dialog).findByText(/Você vai dever/)).toHaveTextContent(
      `Você vai dever ${money(40000)} a Parceira.`,
    );

    await user.click(button(dialog, 'Dividir'));
    await user.click(await within(dialog).findByRole('radio', { name: 'Manual' }));
    await user.click(button(dialog, 'Adicionar pessoa'));
    // Só quem pagou pode ter parte, e já vem escolhida.
    expect(await within(dialog).findByRole('combobox', { name: 'Pessoa' })).toHaveValue('Parceira');
    expect(within(dialog).queryByRole('button', { name: 'Adicionar pessoa' })).toBeNull();
    await user.type(text(dialog, 'Valor de Parceira'), '200');
    await waitFor(() =>
      expect(within(dialog).getByText(/Você vai dever/)).toHaveTextContent(money(20000)),
    );

    await user.click(within(dialog).getByRole('checkbox', { name: 'É estorno' }));
    expect(within(dialog).getByText(/Sua dívida com Parceira/)).toHaveTextContent(
      `Sua dívida com Parceira diminui ${money(20000)}.`,
    );
  });

  it('com regra, a frase usa a prévia do servidor', async () => {
    const { user, dialog } = await openForm();
    await choosePayer(user, dialog, 'Parceira');
    await user.type(text(dialog, 'Valor'), '100');
    await user.click(button(dialog, 'Dividir'));
    await user.click(await within(dialog).findByRole('radio', { name: 'Usar regra' }));
    await pick(user, dialog, 'Regra', db.splitRules[0]!.name);
    await waitFor(() =>
      expect(within(dialog).getByText(/Você vai dever/)).toHaveTextContent(money(6000)),
    );
  });

  it('envia paid_by_person_id sem conta; vira dívida, fica fora do checklist e a última conta não muda', async () => {
    const bodies = spyWrites();
    const { user, dialog } = await openForm();
    await pick(user, dialog, 'Conta', 'Conta corrente');
    await user.type(text(dialog, 'Descrição'), 'Jantar fora');
    await user.type(text(dialog, 'Valor'), '400');
    await choosePayer(user, dialog, 'Parceira');
    await user.click(button(dialog, 'Salvar'));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ paid_by_person_id: partner, amount_cents: 40000 });
    expect(bodies[0]).not.toHaveProperty('account_id');
    expect(bodies[0]).not.toHaveProperty('settled');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(readPreference(`last-account:${SEED.user}:${SEED_WS}`)).toBeNull();

    const [balance] = personCycleBalances(SEED_WS, { personId: partner, cycleId: open });
    expect(balance).toMatchObject({ i_owe_cents: 40000, balance_cents: 9600 - 40000 });
    expect(checklistItems(SEED_WS, open).some((i) => i.label === 'Jantar fora')).toBe(false);
    // O painel por trás acompanha: agora sou eu que devo.
    expect(await screen.findByRole('link', { name: 'Pagar a Parceira' })).toBeVisible();
  });

  it('trocar para receita limpa quem pagou', async () => {
    const { user, dialog } = await openForm();
    await choosePayer(user, dialog, 'Parceira');
    await user.click(within(dialog).getByRole('radio', { name: 'Receita' }));
    expect(within(dialog).queryByRole('combobox', { name: 'Quem pagou' })).toBeNull();
    expect(account(dialog)).toBeVisible();
    await user.click(within(dialog).getByRole('radio', { name: 'Despesa' }));
    expect(within(dialog).getByRole('combobox', { name: 'Quem pagou' })).toHaveValue('Ana (eu)');
  });

  it('regra com terceira pessoa mostra o motivo e não deixa salvar', async () => {
    const rule = makeSplitRule({ id: mockId('splitRule', 7), name: 'Com a mãe' });
    rule.participants[1] = { ...rule.participants[1]!, person_id: mother, person_name: 'Mãe' };
    db.splitRules.push({ ...rule, workspace_id: SEED_WS });
    const bodies = spyWrites();
    const { user, dialog } = await openForm();
    await user.type(text(dialog, 'Descrição'), 'Jantar fora');
    await user.type(text(dialog, 'Valor'), '400');
    await user.click(button(dialog, 'Dividir'));
    await user.click(await within(dialog).findByRole('radio', { name: 'Usar regra' }));
    await pick(user, dialog, 'Regra', 'Com a mãe');
    await user.click(button(dialog, 'Esconder divisão'));
    // Escolher quem pagou reabre a divisão com o motivo.
    await choosePayer(user, dialog, 'Parceira');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Só você e Parceira podem dividir o que Parceira pagou. Esta divisão inclui Mãe.',
    );
    expect(within(dialog).queryByText(/Você vai dever/)).toBeNull();
    await user.click(button(dialog, 'Salvar'));
    expect(within(dialog).getByRole('alert')).toBeVisible();
    expect(bodies).toHaveLength(0);
  });

  it('recusa do servidor aparece no campo "Quem pagou"', async () => {
    const { user, dialog } = await openForm();
    await user.type(text(dialog, 'Descrição'), 'Jantar fora');
    await user.type(text(dialog, 'Valor'), '400');
    await choosePayer(user, dialog, 'Parceira');
    errorOnce('POST', '/transactions', 422, 'BUSINESS_RULE', [
      { field: 'account_id', issue: 'paid_by_with_account' },
    ]);
    await user.click(button(dialog, 'Salvar'));
    await waitFor(() =>
      expect(
        within(dialog).getByRole('combobox', { name: 'Quem pagou' }),
      ).toHaveAccessibleDescription('O que outra pessoa pagou não sai de uma conta sua.'),
    );
  });

  it('editar: um comum não mostra diferença; passar para outra pessoa manda só o que mudou', async () => {
    const bodies = spyWrites();
    const { user } = openApp(`/ciclos/${open}?dialog=editar&id=${mockId('transaction', 2)}`);
    const dialog = await screen.findByRole('dialog', { name: 'Editar lançamento' });
    await within(dialog).findByRole('textbox', { name: 'Descrição' });
    expect(button(dialog, 'Mais opções')).toHaveAttribute('aria-expanded', 'false');
    expect(within(dialog).queryByText(/dever/)).toBeNull();
    await choosePayer(user, dialog, 'Mãe');
    await user.click(button(dialog, 'Salvar'));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ account_id: null, paid_by_person_id: mother });
  });

  it('lançamento de recorrente não mostra "Quem pagou"', async () => {
    const { user } = openApp(`/ciclos/${open}?dialog=editar&id=${mockId('transaction', 3)}`);
    const dialog = await screen.findByRole('dialog', { name: 'Editar lançamento' });
    await within(dialog).findByRole('textbox', { name: 'Descrição' });
    await openMore(user, dialog);
    expect(within(dialog).queryByRole('combobox', { name: 'Quem pagou' })).toBeNull();
  });

  it('na lista, a linha diz quem pagou, fica em "Sem conta" e o selo não desmarca', async () => {
    db.transactions.push({
      ...makeTransaction({
        id: mockId('transaction', 80),
        account_id: null,
        description: 'Cinema',
        paid_by_person_id: partner,
        is_settled: true,
        settled_at: '2026-12-12T21:10:00Z',
      }),
      workspace_id: SEED_WS,
    });
    openApp(`/ciclos/${open}/lancamentos`);
    const group = await screen.findByRole('region', { name: 'Sem conta' });
    expect(await within(group).findByText('pago por Parceira')).toBeVisible();
    expect(within(group).getByText('Pago')).toBeVisible();
    expect(within(group).queryByRole('button', { name: /Pago/ })).toBeNull();
    expect(screen.getAllByText(/pago por/)).toHaveLength(1);
  });
});

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { formatMoney } from '@/lib/money';
import { db } from '@/test/db';
import { wsUrl } from '@/test/handlers';
import { bankBalance, cycleSummary, saveBankBalance } from '@/test/handlers/cycle-views';
import { asViewer } from '@/test/roles';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => store.stop());

const OPEN = SEED.cycles.open;
const money = (cents: number) => formatMoney(cents).replace(/\s/g, ' ');
const saved = () => bankBalance(SEED_WS, OPEN);
const projected = () => cycleSummary(SEED_WS, OPEN).projected_balance_cents;

/** Abre o painel, com um saldo já informado ou sem ele. */
async function renderDashboard({
  balance = null as number | null,
  cycleId = OPEN,
  search = '',
} = {}) {
  if (balance !== null) saveBankBalance(SEED_WS, cycleId, balance);
  window.history.replaceState(null, '', `/ciclos/${cycleId}${search}`);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  const checklist = await screen.findByRole('region', { name: 'Checklist' });
  const summary = screen.getByRole('region', { name: 'Resumo do mês' });
  await within(summary).findByText('A receber');
  await within(checklist).findByRole('heading', { name: 'Receitas' });
  return { user, checklist, summary, ...utils };
}

const row = () => screen.findByRole('group', { name: 'Saldo no banco' });

describe('Painel: saldo no banco (FE-161)', () => {
  it('sem saldo: a conta do resumo é a de antes; informar o põe na conta', async () => {
    const { user, summary, container } = await renderDashboard();
    const before = projected();
    expect(within(summary).queryByText('No banco')).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();

    await user.click(within(await row()).getByRole('button', { name: 'Informar saldo' }));
    const dialog = await screen.findByRole('dialog', { name: 'Saldo no banco' });
    await user.type(within(dialog).getByLabelText(/Quanto há agora/), '1000');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await within(await row()).findByText(money(100000))).toBeVisible();
    expect(within(summary).getByText('No banco')).toBeVisible();
    expect(within(summary).getByText(money(before + 100000))).toBeVisible();
    expect(await screen.findByText(`Saldo no banco: ${money(100000)}`)).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await axe(container)).toHaveNoViolations();
  });

  it('tirar e somar: mostra como fica, atualiza o resumo e desfaz', async () => {
    const { user, summary } = await renderDashboard({ balance: 100000 });
    const before = projected();
    await user.click(await screen.findByRole('button', { name: 'Tirar do saldo no banco' }));
    let dialog = await screen.findByRole('dialog', { name: 'Tirar do saldo no banco' });
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      `Saldo de agora: ${money(100000)}`,
    );
    await user.type(within(dialog).getByLabelText(/Quanto saiu/), '30+20');
    expect(within(dialog).getByRole('status')).toHaveTextContent(`O saldo fica em ${money(95000)}`);
    await user.click(within(dialog).getByRole('button', { name: 'Tirar' }));

    expect(await within(await row()).findByText(money(95000))).toBeVisible();
    expect(within(summary).getByText(money(before - 5000))).toBeVisible();

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    expect(await within(await row()).findByText(money(100000))).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Somar ao saldo no banco' }));
    dialog = await screen.findByRole('dialog', { name: 'Somar ao saldo no banco' });
    await user.type(within(dialog).getByLabelText(/Quanto entrou/), '10{Enter}');
    expect(await within(await row()).findByText(money(101000))).toBeVisible();
  });

  it('marcar um item no checklist move o saldo, e o projetado não muda', async () => {
    const { user, checklist, summary } = await renderDashboard({ balance: 100000 });
    const before = projected();
    await user.click(
      await within(checklist).findByRole('checkbox', { name: 'Marcar Condomínio como pago' }),
    );
    expect(await within(await row()).findByText(money(35000))).toBeVisible();
    expect(within(summary).getByText(money(before))).toBeVisible();
    // O salário já estava recebido: desmarcar tira o dinheiro da conta.
    const salary = db.transactions.find((t) => t.description === 'Salário' && t.cycle_id === OPEN)!;
    await user.click(
      within(checklist).getByRole('checkbox', { name: 'Marcar Salário como recebido' }),
    );
    expect(await within(await row()).findByText(money(35000 - salary.amount_cents))).toBeVisible();
    expect(projected()).toBe(before);
  });

  it('corrigir aceita negativo; parar de usar tira da conta e desfaz', async () => {
    const { user, summary } = await renderDashboard({ balance: 100000 });
    const options = () => screen.findByRole('button', { name: 'Opções do saldo no banco' });
    await user.click(await options());
    await user.click(await screen.findByRole('menuitem', { name: 'Corrigir saldo' }));
    const dialog = await screen.findByRole('dialog', { name: 'Saldo no banco' });
    const field = within(dialog).getByLabelText(/Quanto há agora/);
    await user.clear(field);
    await user.type(field, '-80{Enter}');
    expect(await within(await row()).findByText(money(-8000))).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(await options());
    await user.click(await screen.findByRole('menuitem', { name: 'Parar de usar' }));
    expect(await screen.findByRole('button', { name: 'Informar saldo' })).toBeVisible();
    expect(within(summary).queryByText('No banco')).not.toBeInTheDocument();
    await screen.findByText('O saldo no banco saiu da conta deste ciclo');
    // O aviso anterior ainda pode estar na tela, também com "Desfazer".
    const notice = screen
      .getAllByRole('alert')
      .find((alert) => within(alert).queryByText('O saldo no banco saiu da conta deste ciclo'))!;
    await user.click(within(notice).getByRole('button', { name: 'Desfazer' }));
    expect(await within(await row()).findByText(money(-8000))).toBeVisible();
  });

  it('valor vazio não salva, e o erro da API aparece no diálogo', async () => {
    const { user } = await renderDashboard({ balance: 100000 });
    await user.click(await screen.findByRole('button', { name: 'Tirar do saldo no banco' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Tirar' }));
    expect(within(dialog).getByText('Informe um valor.')).toBeVisible();
    expect(saved()).toBe(100000);

    server.use(
      http.post(wsUrl('/cycles/:id/bank-balance/adjust'), () =>
        HttpResponse.json(
          {
            error: {
              code: 'BUSINESS_RULE',
              message: 'x',
              request_id: 'r1',
              details: [{ issue: 'no_bank_balance' }],
            },
          },
          { status: 422 },
        ),
      ),
    );
    await user.type(within(dialog).getByLabelText(/Quanto saiu/), '10{Enter}');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'O saldo no banco não está mais informado.',
    );
  });

  it('"Só pendentes" mantém a linha', async () => {
    await renderDashboard({ balance: 100000, search: '?pendentes=1' });
    expect(within(await row()).getByText(money(100000))).toBeVisible();
  });

  it('planejado não mostra a linha; fechado com saldo mostra só o valor', async () => {
    const { checklist, unmount } = await renderDashboard({ cycleId: SEED.cycles.planned });
    expect(
      within(checklist).queryByRole('group', { name: 'Saldo no banco' }),
    ).not.toBeInTheDocument();
    unmount();
    store.stop();
    await renderDashboard({ cycleId: SEED.cycles.closed, balance: 4200 });
    expect(within(await row()).getByText(money(4200))).toBeVisible();
    expect(within(await row()).queryByRole('button')).not.toBeInTheDocument();
  });

  it('viewer vê o saldo e não muda', async () => {
    asViewer();
    await renderDashboard({ balance: 100000 });
    expect(within(await row()).getByText(money(100000))).toBeVisible();
    expect(within(await row()).queryByRole('button')).not.toBeInTheDocument();
  });
});

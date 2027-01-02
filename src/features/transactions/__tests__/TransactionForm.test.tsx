import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { clearAppStorage, readPreference, writePreference } from '@/lib/storage';
import { db } from '@/test/db';
import { mockId } from '@/test/factories';
import { wsUrl } from '@/test/handlers';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  clearAppStorage();
});

async function openForm(cycleId: string = SEED.cycles.open) {
  window.history.replaceState(null, '', `/ciclos/${cycleId}?dialog=lancamento`);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  render(<App sessionStore={store} queryClient={createQueryClient()} />);
  const dialog = await screen.findByRole('dialog', { name: 'Novo lançamento' });
  // O ciclo vem preenchido (o selecionado, depois a sugestão do servidor).
  await waitFor(() =>
    expect(within(dialog).getByRole('combobox', { name: 'Ciclo' })).toHaveValue('dez-26-jan-27'),
  );
  return { user, dialog };
}

/** Grava os corpos dos `POST …/transactions`. */
function spyCreate() {
  const bodies: Record<string, unknown>[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (request.method !== 'POST' || !url.pathname.endsWith('/transactions')) return;
    void request
      .clone()
      .json()
      .then((body) => bodies.push(body as Record<string, unknown>));
  });
  return bodies;
}

const field = (dialog: HTMLElement, name: string) => within(dialog).getByRole('textbox', { name });

async function chooseAccount(
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement,
  name: string,
) {
  await user.click(within(dialog).getByRole('combobox', { name: 'Conta' }));
  await user.click(await screen.findByRole('option', { name }));
}

async function setDate(user: ReturnType<typeof userEvent.setup>, input: HTMLElement, iso: string) {
  await user.clear(input);
  await user.type(input, iso);
}

describe('Novo lançamento (FE-051)', () => {
  it('dá para lançar só com o teclado: descrição, CF Enter, valor, Enter', async () => {
    const bodies = spyCreate();
    const { user, dialog } = await openForm();
    expect(await axe(within(dialog).getByRole('form'))).toHaveNoViolations();

    await user.click(field(dialog, 'Descrição'));
    await user.keyboard('Pizza');
    await user.tab();
    await user.keyboard('CF{Enter}');
    await user.tab();
    await user.keyboard('89,90{Enter}');

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      type: 'expense',
      description: 'Pizza',
      category_id: mockId('category', 7),
      amount_cents: 8990,
      cycle_id: SEED.cycles.open,
    });
    expect(bodies[0]!.id).toEqual(expect.any(String));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Novo lançamento' })).not.toBeInTheDocument(),
    );
  }, 15_000);

  it('valor =3367,51/12 envia amount_cents 28063', async () => {
    const bodies = spyCreate();
    const { user, dialog } = await openForm();
    await user.type(field(dialog, 'Descrição'), 'Notebook');
    await user.type(field(dialog, 'Valor'), '=3367,51/12');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]!.amount_cents).toBe(28063);
  });

  it('mudar a data chama suggest e atualiza o ciclo com o motivo', async () => {
    const suggests: URLSearchParams[] = [];
    server.events.on('request:start', ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith('/cycles/suggest')) suggests.push(url.searchParams);
    });
    const { user, dialog } = await openForm();
    await chooseAccount(user, dialog, 'Inter');
    await setDate(user, within(dialog).getByLabelText(/Data/), '2027-01-04');

    await waitFor(() => expect(suggests.at(-1)?.get('date')).toBe('2027-01-04'));
    expect(suggests.at(-1)?.get('account_id')).toBe(SEED.accounts.inter);
    expect(
      await within(dialog).findByText('Compra após o fechamento do cartão, vai para jan-fev-27.'),
    ).toBeInTheDocument();
    // O campo é preenchido por um efeito, um render depois do motivo.
    await waitFor(() =>
      expect(within(dialog).getByRole('combobox', { name: 'Ciclo' })).toHaveValue('jan-fev-27'),
    );
  });

  it('sem ciclo para a data, mostra "Criar ciclo" com o mês', async () => {
    const { user, dialog } = await openForm();
    await setDate(user, within(dialog).getByLabelText(/Data/), '2027-06-10');

    expect(await within(dialog).findByText('Não existe ciclo para jun/27.')).toBeInTheDocument();
    expect(within(dialog).getByRole('combobox', { name: 'Ciclo' })).toHaveValue('');
    await user.click(within(dialog).getByRole('button', { name: 'Criar ciclo' }));

    await waitFor(() => {
      const params = new URLSearchParams(window.location.search);
      expect(params.get('dialog')).toBe('novo-ciclo');
      expect(params.get('mes')).toBe('2027-06');
    });
  });

  it('conta cartão esconde "Já pago"; conta corrente avisa que será salvo como não pago', async () => {
    const { user, dialog } = await openForm();
    await user.click(within(dialog).getByRole('button', { name: 'Mais opções' }));
    await chooseAccount(user, dialog, 'Conta corrente');
    expect(within(dialog).getByRole('checkbox', { name: 'Já pago' })).toBeInTheDocument();
    expect(within(dialog).getByText('Será salvo como não pago.')).toBeInTheDocument();

    await chooseAccount(user, dialog, 'Inter');
    expect(within(dialog).queryByRole('checkbox', { name: 'Já pago' })).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Será salvo como não pago.')).not.toBeInTheDocument();
  });

  describe('começa como não pago (FE-187)', () => {
    it.each([
      ['Despesa', 'Já pago', 'Será salvo como não pago.'],
      ['Receita', 'Já recebido', 'Será salvo como não recebido.'],
    ])('%s sem vencimento envia settled false', async (type, checkbox, hint) => {
      const bodies = spyCreate();
      const { user, dialog } = await openForm();
      await user.click(within(dialog).getByRole('radio', { name: type }));
      await user.click(within(dialog).getByRole('button', { name: 'Mais opções' }));
      // A seção abre com animação: espera a caixa aparecer.
      expect(await within(dialog).findByRole('checkbox', { name: checkbox })).not.toBeChecked();
      expect(within(dialog).getByText(hint)).toBeInTheDocument();
      await user.type(field(dialog, 'Descrição'), 'Pix');
      await user.type(field(dialog, 'Valor'), '10');
      await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

      await waitFor(() => expect(bodies).toHaveLength(1));
      expect(bodies[0]!.settled).toBe(false);
    });

    it('"Já pago" vale só para aquele lançamento, não para o próximo', async () => {
      const bodies = spyCreate();
      const { user, dialog } = await openForm();
      await user.click(within(dialog).getByRole('button', { name: 'Mais opções' }));
      await user.click(await within(dialog).findByRole('checkbox', { name: 'Já pago' }));
      expect(within(dialog).queryByText('Será salvo como não pago.')).not.toBeInTheDocument();
      await user.type(field(dialog, 'Descrição'), 'Pix');
      await user.type(field(dialog, 'Valor'), '10');
      await user.click(within(dialog).getByRole('button', { name: 'Salvar e lançar outro' }));

      await waitFor(() => expect(bodies).toHaveLength(1));
      expect(bodies[0]!.settled).toBe(true);
      await waitFor(() => expect(field(dialog, 'Descrição')).toHaveValue(''));
      expect(within(dialog).getByRole('checkbox', { name: 'Já pago' })).not.toBeChecked();
    });

    it('no cartão, não envia settled', async () => {
      const bodies = spyCreate();
      const { user, dialog } = await openForm();
      await chooseAccount(user, dialog, 'Inter');
      await user.type(field(dialog, 'Descrição'), 'Mercado');
      await user.type(field(dialog, 'Valor'), '10');
      await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

      await waitFor(() => expect(bodies).toHaveLength(1));
      expect(bodies[0]).not.toHaveProperty('settled');
    });
  });

  it('cartão com a fatura já fechada avisa que a compra não muda o total (FE-162)', async () => {
    Object.assign(
      db.statements.find((s) => s.account_id === SEED.accounts.inter)!,
      {
        closed_on: '2026-12-29',
        closed_amount_cents: 30000,
      },
    );
    const { user, dialog } = await openForm();
    await chooseAccount(user, dialog, 'Inter');
    expect(await within(dialog).findByText(/^A fatura já fechou em R\$\s300,00\./)).toBeVisible();
    await chooseAccount(user, dialog, 'Nubank');
    await waitFor(() =>
      expect(within(dialog).queryByText(/A fatura já fechou/)).not.toBeInTheDocument(),
    );
  });

  it('receita esconde "Dividir" e "É estorno"', async () => {
    const { user, dialog } = await openForm();
    expect(within(dialog).getByRole('button', { name: 'Dividir' })).toBeInTheDocument();
    expect(within(dialog).getByRole('checkbox', { name: 'É estorno' })).toBeInTheDocument();

    await user.click(within(dialog).getByText('Receita'));

    expect(within(dialog).queryByRole('button', { name: 'Dividir' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('checkbox', { name: 'É estorno' })).not.toBeInTheDocument();
  });

  it('receita não oferece cartão, e a última conta usada continua lembrada (FE-125)', async () => {
    const bodies = spyCreate();
    const last = `last-account:${db.users[0]!.id}:${SEED_WS}`;
    writePreference(last, SEED.accounts.nubank);
    const { user, dialog } = await openForm();
    const account = within(dialog).getByRole('combobox', { name: 'Conta' });
    await waitFor(() => expect(account).toHaveValue('Nubank'));

    await user.click(within(dialog).getByText('Receita'));
    expect(account).toHaveValue('');
    expect(within(dialog).getByText('Cartão de crédito não recebe receita.')).toBeVisible();
    await user.click(account);
    expect(await screen.findByRole('option', { name: 'Conta corrente' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Nubank' })).not.toBeInTheDocument();

    await user.type(field(dialog, 'Descrição'), 'Bônus');
    await user.type(field(dialog, 'Valor'), '50');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ type: 'income' });
    expect(bodies[0]!.account_id ?? null).toBeNull();
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(readPreference(last)).toBe(SEED.accounts.nubank);
  });

  it('"É estorno" envia valor negativo', async () => {
    const bodies = spyCreate();
    const { user, dialog } = await openForm();
    await user.type(field(dialog, 'Descrição'), 'Estorno passagem');
    await user.type(field(dialog, 'Valor'), '350');
    await user.click(within(dialog).getByRole('checkbox', { name: 'É estorno' }));
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]!.amount_cents).toBe(-35000);
  });

  it('divisão por regra entra no corpo', async () => {
    const bodies = spyCreate();
    const { user, dialog } = await openForm();
    await user.type(field(dialog, 'Descrição'), 'Jantar');
    await user.type(field(dialog, 'Valor'), '240');
    await user.click(within(dialog).getByRole('button', { name: 'Dividir' }));
    await user.click(within(dialog).getByText('Usar regra'));
    await user.click(within(dialog).getByRole('combobox', { name: 'Regra' }));
    await user.click(await screen.findByRole('option', { name: 'Casal proporcional à renda' }));
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ split_rule_id: SEED.splitRule, amount_cents: 24000 });
    expect(bodies[0]).not.toHaveProperty('shares');
  });

  it('422 com details.field = "category_id" marca o campo Categoria', async () => {
    server.use(
      http.post(wsUrl('/transactions'), () =>
        HttpResponse.json(
          {
            error: {
              code: 'BUSINESS_RULE',
              message: 'Categoria de receita numa despesa.',
              details: [{ field: 'category_id', issue: 'category_scope_mismatch' }],
            },
          },
          { status: 422 },
        ),
      ),
    );
    const { user, dialog } = await openForm();
    await user.type(field(dialog, 'Descrição'), 'Teste');
    await user.type(field(dialog, 'Valor'), '10');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    const category = within(dialog).getByRole('textbox', { name: 'Categoria' });
    await waitFor(() => expect(category).toHaveAttribute('aria-invalid', 'true'));
  });

  it('ciclo fechado mostra o erro com "Reabrir"', async () => {
    server.use(
      http.post(wsUrl('/transactions'), () =>
        HttpResponse.json(
          { error: { code: 'CYCLE_CLOSED', message: 'Ciclo fechado.' } },
          { status: 409 },
        ),
      ),
    );
    const { user, dialog } = await openForm();
    await user.type(field(dialog, 'Descrição'), 'Teste');
    await user.type(field(dialog, 'Valor'), '10');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'O ciclo dez-26-jan-27 está fechado.',
    );
    expect(within(dialog).getByRole('button', { name: 'Reabrir dez-26-jan-27' })).toBeVisible();
  });

  it('Ctrl+Enter salva e mantém data, conta, categoria e ciclo', async () => {
    const bodies = spyCreate();
    const { user, dialog } = await openForm();
    await chooseAccount(user, dialog, 'Nubank');
    const date = within(dialog).getByLabelText(/Data/);
    await setDate(user, date, '2026-12-15');
    await user.type(field(dialog, 'Descrição'), 'Mercado');
    await user.type(within(dialog).getByRole('textbox', { name: 'Categoria' }), 'MC{Enter}');
    await user.type(field(dialog, 'Valor'), '120');
    await user.keyboard('{Control>}{Enter}{/Control}');

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      description: 'Mercado',
      occurred_on: '2026-12-15',
      account_id: SEED.accounts.nubank,
      category_id: mockId('category', 1),
      amount_cents: 12000,
    });
    // O diálogo continua aberto, com descrição e valor limpos.
    await waitFor(() => expect(field(dialog, 'Descrição')).toHaveValue(''));
    expect(field(dialog, 'Descrição')).toHaveFocus();
    expect(field(dialog, 'Valor')).toHaveValue('');
    expect(date).toHaveValue('2026-12-15');
    expect(within(dialog).getByRole('combobox', { name: 'Conta' })).toHaveValue('Nubank');
    expect(within(dialog).getByRole('textbox', { name: 'Categoria' })).toHaveValue('Mercado');
    expect(within(dialog).getByRole('combobox', { name: 'Ciclo' })).toHaveValue('dez-26-jan-27');

    // A conta fica lembrada para o próximo lançamento, e o logout apaga.
    const user0 = db.users[0]!.id;
    expect(readPreference(`last-account:${user0}:${SEED_WS}`)).toBe(SEED.accounts.nubank);
    clearAppStorage();
    expect(readPreference(`last-account:${user0}:${SEED_WS}`)).toBeNull();
  });

  describe('"Salvar e lançar outro" mantém a divisão (FE-170)', () => {
    type User = ReturnType<typeof userEvent.setup>;
    const saveAnother = async (user: User, dialog: HTMLElement) => {
      await user.click(within(dialog).getByRole('button', { name: 'Salvar e lançar outro' }));
      await waitFor(() => expect(field(dialog, 'Descrição')).toHaveValue(''));
    };
    const fill = async (user: User, dialog: HTMLElement, description: string, value: string) => {
      await user.type(field(dialog, 'Descrição'), description);
      await user.type(field(dialog, 'Valor'), value);
    };

    it('por regra, mesmo trocando a categoria', async () => {
      const bodies = spyCreate();
      const { user, dialog } = await openForm();
      await fill(user, dialog, 'Jantar', '240');
      await user.click(within(dialog).getByRole('button', { name: 'Dividir' }));
      await user.click(within(dialog).getByText('Usar regra'));
      await user.click(within(dialog).getByRole('combobox', { name: 'Regra' }));
      await user.click(await screen.findByRole('option', { name: 'Casal proporcional à renda' }));
      await saveAnother(user, dialog);

      expect(within(dialog).getByRole('combobox', { name: 'Regra' })).toHaveValue(
        'Casal proporcional à renda',
      );
      await user.type(within(dialog).getByRole('textbox', { name: 'Categoria' }), 'MC{Enter}');
      await fill(user, dialog, 'Mercado', '80');
      await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
      await waitFor(() => expect(bodies).toHaveLength(2));
      expect(bodies[1]).toMatchObject({
        description: 'Mercado',
        amount_cents: 8000,
        split_rule_id: SEED.splitRule,
      });
    }, 15_000);

    it('manual, com as mesmas pessoas e valores', async () => {
      const bodies = spyCreate();
      const { user, dialog } = await openForm();
      await fill(user, dialog, 'Jantar', '240');
      await user.click(within(dialog).getByRole('button', { name: 'Dividir' }));
      await user.click(within(dialog).getByRole('radio', { name: 'Manual' }));
      await user.click(within(dialog).getByRole('button', { name: 'Adicionar pessoa' }));
      await user.click(within(dialog).getByRole('combobox', { name: 'Pessoa' }));
      await user.click(await screen.findByRole('option', { name: 'Mãe' }));
      await user.type(within(dialog).getByRole('textbox', { name: 'Valor de Mãe' }), '50');
      await saveAnother(user, dialog);

      expect(within(dialog).getByRole('textbox', { name: 'Valor de Mãe' })).toHaveValue('50');
      // Ainda sem o valor do gasto, não mostra "Você -R$ 50,00".
      expect(within(dialog).queryByText(/-R\$/)).toBeNull();
      await fill(user, dialog, 'Mercado', '80');
      await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
      await waitFor(() => expect(bodies).toHaveLength(2));
      const shares = [{ person_id: SEED.people.mother, amount_cents: 5000 }];
      expect(bodies[0]).toMatchObject({ amount_cents: 24000, shares });
      expect(bodies[1]).toMatchObject({ amount_cents: 8000, shares });
    }, 15_000);

    it('sem divisão, o próximo também sai sem', async () => {
      const bodies = spyCreate();
      const { user, dialog } = await openForm();
      await fill(user, dialog, 'Pão', '10');
      await saveAnother(user, dialog);
      expect(within(dialog).queryByRole('radio', { name: 'Manual' })).toBeNull();
      await fill(user, dialog, 'Leite', '5');
      await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
      await waitFor(() => expect(bodies).toHaveLength(2));
      expect(bodies[1]).not.toHaveProperty('split_rule_id');
      expect(bodies[1]).not.toHaveProperty('shares');
    }, 15_000);
  });
});

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { notifications } from '@mantine/notifications';
import { http } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { makeTransaction, mockId } from '@/test/factories';
import { SEED, SEED_WS } from '@/test/seed';
import { wsUrl } from '@/test/handlers';
import { businessRule } from '@/test/handlers/shared';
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

const NOTEBOOK = mockId('plan', 1);
const SOFA = mockId('plan', 2);

/**
 * Parcelas do Notebook (12× de 280,63 desde jul/26): a 5ª no ciclo fechado (paga), a 6ª no atual
 * e a 7ª no planejado. Jul a out/26 ficam antes do app; fev/27 em diante, futuras.
 */
function seedNotebookInstallments() {
  const parcel = (n: number, cycleId: string, occurredOn: string, settled = false) => ({
    ...makeTransaction({
      id: mockId('transaction', 100 + n),
      cycle_id: cycleId,
      account_id: SEED.accounts.checking,
      category_id: mockId('category', 4),
      description: 'Notebook',
      amount_cents: 28063,
      occurred_on: occurredOn,
      settled_at: settled ? `${occurredOn}T12:00:00Z` : null,
      is_settled: settled,
      installment_plan_id: NOTEBOOK,
      installment_number: n,
      installments_count: 12,
    }),
    workspace_id: SEED_WS,
  });
  db.transactions.push(
    parcel(5, SEED.cycles.closed, '2026-11-05', true),
    parcel(6, SEED.cycles.open, '2026-12-05'),
    parcel(7, SEED.cycles.planned, '2027-01-05'),
  );
}

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  return { user, ...utils };
}

async function openPlan(id = NOTEBOOK, name = 'Notebook') {
  const utils = renderAt(`/prestacoes/${id}`);
  await screen.findByRole('heading', { level: 1, name });
  return utils;
}

/** Grava os corpos das chamadas a `…/installment-plans/{id}…` com o método dado. */
function spy(method: 'PATCH' | 'POST', suffix: string) {
  const bodies: Record<string, unknown>[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (request.method !== method || !url.pathname.endsWith(suffix)) return;
    void request
      .clone()
      .json()
      .then((body) => bodies.push(body as Record<string, unknown>));
  });
  return bodies;
}

const stub = (number: number) =>
  within(screen.getByRole('list', { name: 'Parcelas de Notebook' })).getAllByRole('listitem')[
    number - 1
  ]!;

const nbsp = (s: string | null | undefined) => s?.replace(/\u00a0/g, ' ');

describe('Detalhe do parcelamento (FE-062)', () => {
  it('cabeçalho com local, categoria, divisão e os números do mês; a linha do tempo mostra os três estados', async () => {
    seedNotebookInstallments();
    await openPlan();
    const facts = screen.getByRole('region', { name: 'Situação em dez/26' });
    expect(nbsp(facts.textContent)).toContain('6/12');
    expect(nbsp(facts.textContent)).toContain('R$ 1.683,78');
    expect(nbsp(facts.textContent)).toContain('jun/27');
    expect(screen.getByText('Inter')).toBeVisible();
    expect(screen.getByText('Só meu')).toBeVisible();
    expect(await screen.findByText('Compras')).toBeVisible();

    await screen.findByRole('list', { name: 'Parcelas de Notebook' });
    expect(
      within(screen.getByRole('list', { name: 'Parcelas de Notebook' })).getAllByRole('listitem'),
    ).toHaveLength(12);
    // Antes do app: jul/26, o 1º mês, ainda sem ciclo.
    expect(within(stub(1)).getByText('Antes do app')).toBeVisible();
    // Lançada, no ciclo fechado e paga.
    expect(within(stub(5)).getByText('Lançada')).toBeVisible();
    expect(within(stub(5)).getByText('paga')).toBeVisible();
    expect(await within(stub(5)).findByText('ciclo fechado, não muda')).toBeVisible();
    // Lançada no ciclo atual: link para o lançamento, pendente, marcada como o mês atual.
    const link = within(stub(6)).getByRole('link', { name: /Abrir o lançamento da parcela 6/ });
    expect(link).toHaveAttribute(
      'href',
      `/ciclos/${SEED.cycles.open}/lancamentos?dialog=editar&id=${mockId('transaction', 106)}`,
    );
    expect(within(stub(6)).getByText('pendente')).toBeVisible();
    expect(within(stub(6)).getByText('mês atual')).toBeVisible();
    // Futura: fev/27 ainda não tem ciclo.
    expect(within(stub(8)).getByText('Futura')).toBeVisible();

    expect(await axe(screen.getByRole('main'))).toHaveNoViolations();
  });

  it('a primeira parcela aparece com o valor dela; plano antigo mostra todas iguais', async () => {
    Object.assign(
      db.plans.find((p) => p.id === NOTEBOOK)!,
      {
        installment_amount_cents: 28062,
        first_installment_amount_cents: 28069,
      },
    );
    await openPlan();
    expect(nbsp(screen.getByText(/^1ª de/).textContent)).toBe('1ª de R$ 280,69 + 11 de R$ 280,62');
    expect(nbsp(stub(1).textContent)).toContain('R$ 280,69');
    expect(nbsp(stub(2).textContent)).toContain('R$ 280,62');
  });

  it('plano antigo: 12x do mesmo valor, sem o valor na parcela de ciclo fechado', async () => {
    seedNotebookInstallments();
    await openPlan();
    expect(nbsp(screen.getByText(/^12x de/).textContent)).toBe('12x de R$ 280,63');
    await waitFor(() => expect(nbsp(stub(6).textContent)).toContain('R$ 280,63'));
    expect(nbsp(stub(5).textContent)).not.toContain('R$');
  });

  it('editar envia só os campos mudados e mostra os contadores da resposta', async () => {
    seedNotebookInstallments();
    const bodies = spy('PATCH', `/installment-plans/${NOTEBOOK}`);
    const { user } = await openPlan();
    await user.click(screen.getByRole('button', { name: 'Editar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar parcelamento' });
    const form = await within(dialog).findByRole('form', { name: 'Editar parcelamento' });
    expect(
      within(form).getByText(
        'As parcelas dos ciclos abertos e planejados serão atualizadas. Ciclos fechados não mudam.',
      ),
    ).toBeVisible();
    const count = within(form).getByRole('textbox', { name: /Número de parcelas/ });
    expect(count).toHaveValue('12');
    await user.clear(count);
    await user.type(count, '6');
    await user.click(within(form).getByRole('button', { name: 'Salvar mudanças' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ installments_count: 6 });
    // A 6ª (dez/26) continua e é atualizada; a 7ª (jan/27) sai do intervalo.
    expect(
      await screen.findByText('Notebook salvo: 1 parcela atualizada, 0 criadas, 1 removida.'),
    ).toBeVisible();
    await waitFor(() =>
      expect(
        within(screen.getByRole('list', { name: 'Parcelas de Notebook' })).getAllByRole('listitem'),
      ).toHaveLength(6),
    );
  });

  it('divisão manual: aparece no detalhe e na edição, e só vai no corpo se mudar (FE-128)', async () => {
    seedNotebookInstallments();
    db.plans.find((p) => p.id === NOTEBOOK)!.shares = [
      { person_id: SEED.people.partner, person_name: 'Parceira', amount_cents: 10000 },
    ];
    const bodies = spy('PATCH', `/installment-plans/${NOTEBOOK}`);
    const { user } = await openPlan();
    expect(screen.getByText(/^Parceira paga R\$\s100,00 por parcela$/)).toBeVisible();
    const edit = async () => {
      await user.click(screen.getByRole('button', { name: 'Editar' }));
      return screen.findByRole('form', { name: 'Editar parcelamento' });
    };

    let form = await edit();
    expect(within(form).getByRole('textbox', { name: 'Valor de Parceira' })).toHaveValue('100,00');
    const name = within(form).getByRole('textbox', { name: /Descrição/ });
    await user.type(name, ' novo');
    await user.click(within(form).getByRole('button', { name: 'Salvar mudanças' }));
    await waitFor(() => expect(bodies[0]).toEqual({ description: 'Notebook novo' }));

    form = await edit();
    await user.click(within(form).getByRole('radio', { name: 'Só meu' }));
    await user.click(within(form).getByRole('button', { name: 'Salvar mudanças' }));
    await waitFor(() => expect(bodies[1]).toEqual({ split_rule_id: null, shares: [] }));
    await waitFor(() => expect(screen.queryByText(/Parceira paga/)).not.toBeInTheDocument());
  });

  it('"Já estou pagando" na edição vira `first_reference_month`: na 6 em dez/26 → 2026-07-01', async () => {
    const bodies = spy('PATCH', `/installment-plans/${SOFA}`);
    const { user } = await openPlan(SOFA, 'Sofá');
    await user.click(screen.getByRole('button', { name: 'Editar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar parcelamento' });
    const form = await within(dialog).findByRole('form');
    await user.click(within(form).getByRole('radio', { name: 'Já estou pagando' }));
    await user.type(within(form).getByRole('textbox', { name: 'Estou na parcela' }), '6');
    fireEvent.change(within(form).getByLabelText('em'), { target: { value: '2026-12' } });
    await user.click(within(form).getByRole('button', { name: 'Salvar mudanças' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ first_reference_month: '2026-07-01' });
  });

  it('mês inicial que repete o número de uma parcela de ciclo fechado mostra o erro do servidor (D-002)', async () => {
    seedNotebookInstallments();
    const { user } = await openPlan();
    await user.click(screen.getByRole('button', { name: 'Editar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar parcelamento' });
    const form = await within(dialog).findByRole('form');
    // Começar em ago/26 daria o número 5 à parcela de dez/26, mas a 5ª está no ciclo fechado.
    fireEvent.change(within(form).getByLabelText('Mês da 1ª parcela'), {
      target: { value: '2026-08' },
    });
    await user.click(within(form).getByRole('button', { name: 'Salvar mudanças' }));
    expect(
      await within(form).findByText(
        'A 5ª parcela já está num ciclo fechado. Reabra o ciclo ou escolha outro mês.',
      ),
    ).toBeVisible();
    expect(db.plans.find((p) => p.id === NOTEBOOK)!.first_reference_month).toBe('2026-07-01');
  });

  it('cancelar com o padrão envia o mês seguinte ao ciclo atual, mantém a parcela do mês e tira o Editar', async () => {
    seedNotebookInstallments();
    const bodies = spy('POST', `/installment-plans/${NOTEBOOK}/cancel`);
    const { user } = await openPlan();
    await user.click(screen.getByRole('button', { name: 'Quitar ou cancelar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Quitar ou cancelar Notebook' });
    expect(within(dialog).getByLabelText('A partir de')).toHaveValue('2027-01');
    await user.click(within(dialog).getByRole('button', { name: 'Quitar ou cancelar' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ effective_reference_month: '2027-01-01' });
    expect(await screen.findByText('Notebook cancelado: 1 parcela removida.')).toBeVisible();
    // A 6ª (dez/26) fica; a 7ª (jan/27) sai, e a linha do tempo a mostra como cancelada.
    const left = db.transactions.filter((t) => t.installment_plan_id === NOTEBOOK);
    expect(left.map((t) => t.installment_number).sort()).toEqual([5, 6]);

    expect(await screen.findByText(/^Cancelado em /)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Quitar ou cancelar' })).toBeNull();
    await waitFor(() => expect(within(stub(7)).getByText('Cancelada')).toBeVisible());
    expect(within(stub(8)).getByText('Cancelada')).toBeVisible();
  });

  it('mês de ciclo fechado sem a parcela aparece como "Ciclo fechado", não "Antes do app"', async () => {
    await openPlan();
    // O Notebook sem parcelas lançadas: nov/26 é o ciclo fechado; out/26 é de antes do app.
    await waitFor(() => expect(within(stub(5)).getByText('Ciclo fechado')).toBeVisible());
    expect(within(stub(4)).getByText('Antes do app')).toBeVisible();
  });

  it('"Registrar o valor pago na quitação" abre o lançamento com descrição, conta e categoria', async () => {
    const { user } = await openPlan();
    await user.click(screen.getByRole('button', { name: 'Quitar ou cancelar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Quitar ou cancelar Notebook' });
    await user.click(
      within(dialog).getByRole('checkbox', { name: /Registrar o valor pago na quitação/ }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Quitar ou cancelar' }));

    const entry = await screen.findByRole('dialog', { name: 'Novo lançamento' });
    expect(within(entry).getByRole('textbox', { name: 'Descrição' })).toHaveValue(
      'Quitação Notebook',
    );
    await waitFor(() =>
      expect(within(entry).getByRole('combobox', { name: 'Conta' })).toHaveValue('Inter'),
    );
    expect(within(entry).getByRole('textbox', { name: 'Categoria' })).toHaveValue('Compras');
  });

  describe('Excluir (FE-138)', () => {
    /** Só as parcelas de dez/26 (paga) e jan/27: nenhuma em ciclo fechado. */
    const seedWritable = () => {
      seedNotebookInstallments();
      db.transactions = db.transactions.filter(
        (tx) => !(tx.installment_plan_id === NOTEBOOK && tx.cycle_id === SEED.cycles.closed),
      );
      const paid = db.transactions.find((tx) => tx.installment_number === 6)!;
      Object.assign(paid, { is_settled: true, settled_at: '2026-12-06T12:00:00Z' });
    };
    const openDelete = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(screen.getByRole('button', { name: 'Excluir' }));
      return screen.findByRole('dialog', { name: 'Excluir Notebook?' });
    };

    it('diz o que some, exclui e volta para a lista sem o parcelamento', async () => {
      seedWritable();
      const { user } = await openPlan();
      const dialog = await openDelete(user);
      expect(await within(dialog).findByText(/as 2 parcelas já lançadas somem/)).toHaveTextContent(
        'Uma delas já está paga.',
      );
      expect(within(dialog).getByText('Não dá para desfazer.')).toBeVisible();
      expect(await axe(dialog)).toHaveNoViolations();
      await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));

      expect(await screen.findByText('Notebook excluído.')).toBeVisible();
      expect(await screen.findByRole('heading', { level: 1, name: 'Prestações' })).toBeVisible();
      expect(window.location.pathname).toBe('/prestacoes');
      await waitFor(() => expect(screen.queryByText('Notebook')).toBeNull());
      expect(db.transactions.filter((tx) => tx.installment_plan_id === NOTEBOOK)).toEqual([]);
    });

    it('"Voltar" não exclui', async () => {
      const { user } = await openPlan();
      const dialog = await openDelete(user);
      await user.click(within(dialog).getByRole('button', { name: 'Voltar' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(db.plans.some((p) => p.id === NOTEBOOK)).toBe(true);
    });

    it('com parcela em ciclo fechado, diz qual e não deixa excluir', async () => {
      seedNotebookInstallments();
      const { user } = await openPlan();
      const dialog = await openDelete(user);
      const label = db.cycles.find((c) => c.id === SEED.cycles.closed)!.label;
      expect(
        await within(dialog).findByText(
          `Notebook tem parcela em ciclo fechado, que não muda: ${label}.`,
        ),
      ).toBeVisible();
      expect(within(dialog).getByRole('link', { name: 'Ver ciclos' })).toHaveAttribute(
        'href',
        '/ciclos',
      );
      expect(within(dialog).getByRole('button', { name: 'Excluir' })).toBeDisabled();
    });

    it('recusa da API por ciclo fechado mostra os ciclos que ela mandou', async () => {
      seedWritable();
      const { user } = await openPlan();
      const dialog = await openDelete(user);
      await within(dialog).findByText(/somem dos ciclos/);
      server.use(
        http.delete(wsUrl('/installment-plans/:id'), () =>
          businessRule('installments_in_closed_cycles', {
            cycles: [{ id: SEED.cycles.closed, label: 'Outubro' }],
          }),
        ),
      );
      await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
      expect(await within(dialog).findByRole('alert')).toHaveTextContent('que não muda: Outubro.');
      expect(within(dialog).getByRole('button', { name: 'Excluir' })).toBeDisabled();
    });

    it('o cancelado também se exclui', async () => {
      db.plans.find((p) => p.id === NOTEBOOK)!.cancelled_at = '2026-12-10T12:00:00Z';
      const { user } = await openPlan();
      expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
      const dialog = await openDelete(user);
      expect(await within(dialog).findByText('O parcelamento some das Prestações.')).toBeVisible();
      await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
      await waitFor(() => expect(db.plans.some((p) => p.id === NOTEBOOK)).toBe(false));
    });
  });

  it('plano que não existe mostra "Parcelamento não encontrado"', async () => {
    renderAt(`/prestacoes/${mockId('plan', 99)}`);
    expect(await screen.findByText('Parcelamento não encontrado.')).toBeVisible();
    expect(
      within(screen.getByRole('main')).getByRole('link', { name: 'Prestações' }),
    ).toHaveAttribute('href', '/prestacoes');
  });
});

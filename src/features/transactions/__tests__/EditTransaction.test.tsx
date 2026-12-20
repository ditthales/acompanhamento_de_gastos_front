import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app/App';
import { keys } from '@/api/keys';
import { createQueryClient } from '@/api/query-client';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { makeTransaction, mockId } from '@/test/factories';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
});

const DINNER = mockId('transaction', 1);
const CONDO = mockId('transaction', 3);

async function openEdit(id: string) {
  window.history.replaceState(
    null,
    '',
    `/ciclos/${SEED.cycles.open}/lancamentos?dialog=editar&id=${id}`,
  );
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient = createQueryClient();
  const user = userEvent.setup();
  render(<App sessionStore={store} queryClient={queryClient} />);
  const dialog = await screen.findByRole('dialog', { name: 'Editar lançamento' });
  await within(dialog).findByRole('form');
  return { user, dialog, queryClient };
}

/** Grava método, caminho e corpo das escritas em `/transactions`. */
function spyWrites() {
  const calls: { method: string; path: string; body: unknown }[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (request.method === 'GET' || !url.pathname.includes('/transactions')) return;
    const entry = { method: request.method, path: url.pathname, body: undefined as unknown };
    calls.push(entry);
    void request
      .clone()
      .text()
      .then((text) => (entry.body = text ? (JSON.parse(text) as unknown) : undefined));
  });
  return calls;
}

const field = (dialog: HTMLElement, name: string) => within(dialog).getByRole('textbox', { name });

describe('Editar e excluir lançamento (FE-053)', () => {
  it('abre preenchido e o PATCH envia só os campos alterados', async () => {
    const calls = spyWrites();
    const { user, dialog } = await openEdit(DINNER);
    expect(field(dialog, 'Descrição')).toHaveValue('Jantar aniversário');
    expect(field(dialog, 'Valor')).toHaveValue('240,00');
    // A divisão por regra abre no modo "Usar regra".
    expect(within(dialog).getByRole('radio', { name: 'Usar regra' })).toBeChecked();

    await user.clear(field(dialog, 'Descrição'));
    await user.type(field(dialog, 'Descrição'), 'Jantar com amigos');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    await waitFor(() => expect(calls[0]!.body).toBeDefined());
    expect(calls[0]!.method).toBe('PATCH');
    expect(calls[0]!.path).toContain(`/transactions/${DINNER}`);
    expect(calls[0]!.body).toEqual({ description: 'Jantar com amigos' });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Editar lançamento' })).not.toBeInTheDocument(),
    );
    expect(db.transactions.find((t) => t.id === DINNER)!.description).toBe('Jantar com amigos');
  });

  it('parcela: campos bloqueados, sem Excluir, e o PATCH só leva data e notas', async () => {
    db.transactions.push({
      ...makeTransaction({
        id: mockId('transaction', 60),
        description: 'Notebook 6/12',
        amount_cents: 28063,
        installment_plan_id: mockId('plan', 1),
        installment_number: 6,
        installments_count: 12,
      }),
      workspace_id: SEED_WS,
    });
    const calls = spyWrites();
    const { user, dialog } = await openEdit(mockId('transaction', 60));

    expect(dialog).toHaveTextContent(
      'Esta é a parcela 6/12 de Notebook. Para mudar valor ou categoria, edite o parcelamento.',
    );
    expect(field(dialog, 'Descrição')).toBeDisabled();
    expect(field(dialog, 'Valor')).toBeDisabled();
    expect(within(dialog).getByRole('textbox', { name: 'Categoria' })).toBeDisabled();
    expect(within(dialog).getByLabelText(/Data/)).toBeEnabled();
    expect(within(dialog).queryByRole('button', { name: 'Excluir' })).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Mais opções' }));
    await user.type(await within(dialog).findByRole('textbox', { name: 'Notas' }), 'Loja X');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(calls[0]?.body).toBeDefined());
    expect(calls[0]!.body).toEqual({ notes: 'Loja X' });
  });

  it('item de recorrente avisa que mudar aqui não muda o recorrente', async () => {
    const { dialog } = await openEdit(CONDO);
    expect(dialog).toHaveTextContent('Mudar aqui não muda o recorrente.');
    expect(within(dialog).getByRole('link', { name: 'Ver recorrentes' })).toHaveAttribute(
      'href',
      '/cadastros/recorrentes',
    );
  });

  it('Excluir pede confirmação, chama DELETE, e Desfazer restaura o mesmo lançamento', async () => {
    const calls = spyWrites();
    const { user, dialog, queryClient } = await openEdit(DINNER);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const before = db.transactions.find((t) => t.id === DINNER)!;

    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    const confirm = await screen.findByRole('dialog', { name: 'Excluir lançamento?' });
    expect(confirm).toHaveTextContent('Excluir "Jantar aniversário" de R$');
    expect(calls).toHaveLength(0);
    await user.click(within(confirm).getByRole('button', { name: 'Excluir' }));

    await waitFor(() => expect(calls.map((c) => c.method)).toEqual(['DELETE']));
    expect(db.transactions.some((t) => t.id === DINNER)).toBe(false);

    invalidate.mockClear();
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => expect(calls.map((c) => c.method)).toEqual(['DELETE', 'POST']));
    expect(calls[1]!.path).toContain(`/transactions/${DINNER}/restore`);
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.cycle(SEED_WS, SEED.cycles.open) }),
    );
    const restored = db.transactions.find((t) => t.id === DINNER)!;
    expect(restored.shares).toEqual(before.shares);
    expect(restored.split_rule_id).toBe(before.split_rule_id);
  });

  it('mover de ciclo invalida as chaves dos dois ciclos', async () => {
    const calls = spyWrites();
    const { user, dialog, queryClient } = await openEdit(DINNER);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    await user.click(within(dialog).getByRole('combobox', { name: 'Ciclo' }));
    await user.click(await screen.findByRole('option', { name: 'jan-fev-27' }));
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(calls[0]?.body).toEqual({ cycle_id: SEED.cycles.planned }));
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: keys.cycle(SEED_WS, SEED.cycles.planned),
      }),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.cycle(SEED_WS, SEED.cycles.open) });
  });

  it('estorno abre com "É estorno" marcado', async () => {
    db.transactions.push({
      ...makeTransaction({
        id: mockId('transaction', 61),
        description: 'Estorno loja',
        amount_cents: -5000,
      }),
      workspace_id: SEED_WS,
    });
    const { dialog } = await openEdit(mockId('transaction', 61));
    expect(field(dialog, 'Valor')).toHaveValue('50,00');
    expect(within(dialog).getByRole('checkbox', { name: 'É estorno' })).toBeChecked();
  });

  it('clicar na linha da lista abre a edição', async () => {
    window.history.replaceState(null, '', `/ciclos/${SEED.cycles.open}/lancamentos`);
    const hub = createChannelHub();
    store = createSessionStore({ createChannel: () => hub.channel() });
    const user = userEvent.setup();
    render(<App sessionStore={store} queryClient={createQueryClient()} />);
    await user.click(await screen.findByRole('link', { name: /Jantar aniversário/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar lançamento' });
    expect(await within(dialog).findByRole('textbox', { name: 'Descrição' })).toHaveValue(
      'Jantar aniversário',
    );
  });
});

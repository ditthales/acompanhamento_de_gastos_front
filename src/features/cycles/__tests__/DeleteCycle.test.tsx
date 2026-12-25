import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import type { CycleDeletionPreview } from '@/features/cycles/types';
import { db } from '@/test/db';
import { wsUrl } from '@/test/handlers';
import { SEED } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => store.stop());

async function renderApp(path = '/ciclos') {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  render(<App sessionStore={store} queryClient={createQueryClient()} />);
  await screen.findByRole('combobox', { name: 'Ciclo' });
  return { user };
}

const openMenu = async (user: UserEvent, label: string) => {
  await user.click(await screen.findByRole('button', { name: `Mais ações de ${label}` }));
  await screen.findByRole('menuitem', { name: 'Editar' });
};

const openDialog = async (user: UserEvent, label = 'jan-fev-27') => {
  await openMenu(user, label);
  await user.click(screen.getByRole('menuitem', { name: 'Excluir ciclo' }));
  return screen.findByRole('dialog', { name: `Excluir ${label}?` });
};

const previewReturns = (body: Partial<CycleDeletionPreview>) =>
  server.use(
    http.get(wsUrl('/cycles/:id/deletion-preview'), () =>
      HttpResponse.json({
        manual_transactions_count: 0,
        manual_expense_cents: 0,
        manual_income_cents: 0,
        settled_count: 0,
        settlements_count: 0,
        goal_movements_count: 0,
        adjustments_count: 0,
        ...body,
      }),
    ),
  );

const exists = (id: string) => db.cycles.some((c) => c.id === id);

describe('Excluir ciclo planejado (FE-139)', () => {
  it('avisa o que será apagado, e confirmar apaga assim mesmo', async () => {
    previewReturns({
      manual_transactions_count: 3,
      manual_expense_cents: 35000,
      manual_income_cents: 80000,
      settled_count: 2,
      settlements_count: 1,
      goal_movements_count: 1,
      adjustments_count: 2,
    });
    const { user } = await renderApp();
    const dialog = await openDialog(user);

    const lost = await within(dialog).findByRole('list', {
      name: 'O que você fez neste ciclo será apagado junto:',
    });
    expect(
      within(lost)
        .getAllByRole('listitem')
        .map((li) => li.textContent.replace(/\s/g, ' ')),
    ).toEqual([
      '3 lançamentos feitos à mão: R$ 350,00 em despesas e R$ 800,00 em receitas',
      '2 itens marcados como pagos',
      '1 acerto com uma pessoa',
      '1 movimento de reserva',
      '2 ajustes que valem só neste ciclo (datas, valores, combinados ou orçamentos)',
    ]);
    expect(within(dialog).getByText('Não dá para desfazer a exclusão.')).toBeVisible();
    expect(await axe(dialog)).toHaveNoViolations();

    await user.click(within(dialog).getByRole('button', { name: 'Excluir ciclo' }));
    expect(await screen.findByText('jan-fev-27 foi excluído.')).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'jan-fev-27' })).not.toBeInTheDocument(),
    );
    expect(exists(SEED.cycles.planned)).toBe(false);
  });

  it('só com itens automáticos, diz que nada se perde; Voltar não apaga', async () => {
    previewReturns({});
    const { user } = await renderApp();
    const dialog = await openDialog(user);
    expect(await within(dialog).findByText(/^Este ciclo só tem itens automáticos/)).toBeVisible();
    expect(within(dialog).queryByRole('list')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Voltar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(exists(SEED.cycles.planned)).toBe(true);
  });

  it('o atual e o fechado não têm a opção; o reaberto tem', async () => {
    const { user } = await renderApp();
    const closed = db.cycles.find((c) => c.id === SEED.cycles.closed)!;
    await openMenu(user, 'dez-26-jan-27');
    expect(screen.queryByRole('menuitem', { name: 'Excluir ciclo' })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    await openMenu(user, closed.label);
    expect(screen.queryByRole('menuitem', { name: 'Excluir ciclo' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: 'Reabrir' }));
    await user.click(await screen.findByRole('button', { name: 'Reabrir ciclo' }));
    await screen.findByText(`${closed.label} foi reaberto.`);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await openDialog(user, closed.label)).toBeVisible();
  });

  it('erro da API aparece no diálogo, e o ciclo continua na lista', async () => {
    server.use(
      http.delete(wsUrl('/cycles/:id'), () =>
        HttpResponse.json(
          {
            error: {
              code: 'BUSINESS_RULE',
              message: '',
              details: [{ issue: 'not_planned' }],
              request_id: 'r1',
            },
          },
          { status: 422 },
        ),
      ),
    );
    const { user } = await renderApp();
    const dialog = await openDialog(user);
    const confirm = within(dialog).getByRole('button', { name: 'Excluir ciclo' });
    await waitFor(() => expect(confirm).toBeEnabled());
    await user.click(confirm);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Só um ciclo planejado pode ser excluído.',
    );
    expect(exists(SEED.cycles.planned)).toBe(true);
  });

  it('era o ciclo do cabeçalho: volta para o atual', async () => {
    const { user } = await renderApp(`/ciclos/${SEED.cycles.planned}`);
    const selector = await screen.findByRole('combobox', { name: 'Ciclo' });
    await waitFor(() => expect(selector).toHaveValue('jan-fev-27'));
    const [link] = await screen.findAllByRole('link', { name: 'Ciclos' });
    await user.click(link!);
    const dialog = await openDialog(user);
    const confirm = within(dialog).getByRole('button', { name: 'Excluir ciclo' });
    await waitFor(() => expect(confirm).toBeEnabled());
    await user.click(confirm);
    await screen.findByText('jan-fev-27 foi excluído.');
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Ciclo' })).toHaveValue('dez-26-jan-27'),
    );
  });
});

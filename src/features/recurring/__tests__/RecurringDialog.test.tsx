import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { notifications } from '@mantine/notifications';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { SEED } from '@/test/seed';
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

type User = ReturnType<typeof userEvent.setup>;

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  return { user, ...utils };
}

/** Grava os `POST` que criam alguma coisa, com o fim do caminho. */
function spyPosts() {
  const posts: { path: string; body: Record<string, unknown> }[] = [];
  server.events.on('request:start', ({ request }) => {
    const path = new URL(request.url).pathname.split('/').at(-1) ?? '';
    if (request.method !== 'POST' || !['transactions', 'recurring-templates'].includes(path)) {
      return;
    }
    void request
      .clone()
      .json()
      .then((body) => posts.push({ path, body: body as Record<string, unknown> }));
  });
  return posts;
}

const field = (within_: HTMLElement, name: string | RegExp) =>
  within(within_).getByRole('textbox', { name });

/** Cola em vez de digitar: uma tecla por vez, num formulário grande, deixa o teste lento. */
async function fill(user: User, input: HTMLElement, value: string) {
  await user.click(input);
  await user.paste(value);
}

async function openEntry(cycleId: string = SEED.cycles.open) {
  const utils = renderAt(`/ciclos/${cycleId}?dialog=lancamento`);
  const entry = await screen.findByRole('dialog', { name: 'Novo lançamento' });
  return { ...utils, entry };
}

async function goRecurring(user: User, entry: HTMLElement) {
  await user.click(within(entry).getByRole('button', { name: 'É recorrente?' }));
  const dialog = await screen.findByRole('dialog', { name: 'Novo item recorrente' });
  await within(dialog).findByRole('form', { name: 'Novo item recorrente' });
  return dialog;
}

describe('"É recorrente?" no lançamento (FE-129)', () => {
  it('leva tudo o que foi digitado, com a divisão manual, e cria só o recorrente', async () => {
    const posts = spyPosts();
    const { user, entry } = await openEntry();
    await fill(user, field(entry, 'Descrição'), 'Internet');
    await fill(user, field(entry, 'Valor'), '120');
    await user.click(within(entry).getByRole('button', { name: 'Mais opções' }));
    fireEvent.change(within(entry).getByLabelText('Vencimento'), {
      target: { value: '2026-12-09' },
    });
    await user.click(within(entry).getByRole('button', { name: 'Dividir' }));
    await user.click(await within(entry).findByRole('radio', { name: 'Manual' }));
    await user.click(within(entry).getByRole('button', { name: 'Adicionar pessoa' }));
    await user.click(within(entry).getByRole('combobox', { name: 'Pessoa' }));
    await user.click(await screen.findByRole('option', { name: 'Parceira' }));
    await fill(user, field(entry, 'Valor de Parceira'), '45');

    const dialog = await goRecurring(user, entry);
    expect(screen.queryByRole('dialog', { name: 'Novo lançamento' })).toBeNull();
    expect(field(dialog, /Descrição/)).toHaveValue('Internet');
    expect(field(dialog, /Valor por ciclo/)).toHaveValue('120,00');
    expect(field(dialog, /^Dia/)).toHaveValue('9');
    expect(within(dialog).getByLabelText(/Começa em/)).toHaveValue('2026-12');
    expect(field(dialog, 'Valor de Parceira')).toHaveValue('45,00');
    expect(
      within(dialog).getByRole('checkbox', { name: /Lançar também no ciclo atual/ }),
    ).toBeChecked();
    // Pessoas e valores não vão para o endereço.
    expect(window.location.search).toBe('?dialog=recorrente');

    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Novo item recorrente' })).toBeNull(),
    );
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      path: 'recurring-templates',
      body: {
        type: 'expense',
        description: 'Internet',
        amount_cents: 12000,
        day_of_month: 9,
        starts_on_month: '2026-12-01',
        shares: [{ person_id: SEED.people.partner, amount_cents: 4500 }],
        apply_to_open_cycles: true,
      },
    });
    // O item entra no checklist do ciclo aberto, ainda por pagar.
    expect(await screen.findByRole('checkbox', { name: /Internet/ })).not.toBeChecked();
  });

  it('receita vai como receita, sem divisão, com o dia da data', async () => {
    const { user, entry } = await openEntry();
    await user.click(within(entry).getByRole('radio', { name: 'Receita' }));
    fireEvent.change(within(entry).getByLabelText(/^Data/), { target: { value: '2026-12-22' } });
    await user.type(field(entry, 'Descrição'), 'Mesada');
    const dialog = await goRecurring(user, entry);
    expect(within(dialog).getByRole('radio', { name: 'Receita' })).toBeChecked();
    expect(field(dialog, /^Dia/)).toHaveValue('22');
    expect(within(dialog).queryByRole('group', { name: 'Divisão' })).toBeNull();
    expect((await axe(within(dialog).getByRole('form'))).violations).toEqual([]);
  });

  it('fechar não cria nada, e o rascunho não volta na próxima vez', async () => {
    const posts = spyPosts();
    const { user, entry } = await openEntry();
    await user.type(field(entry, 'Descrição'), 'Academia');
    const dialog = await goRecurring(user, entry);
    await user.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Novo item recorrente' })).toBeNull(),
    );
    expect(posts).toHaveLength(0);
    expect(window.location.search).toBe('');
    expect(JSON.stringify(window.history.state)).not.toContain('Academia');
  });

  it('estorno e conta paga por outra pessoa não mostram o botão', async () => {
    const { user, entry } = await openEntry();
    const button = () => within(entry).queryByRole('button', { name: 'É recorrente?' });
    expect(button()).toBeVisible();
    await user.click(within(entry).getByRole('checkbox', { name: 'É estorno' }));
    expect(button()).toBeNull();
    await user.click(within(entry).getByRole('checkbox', { name: /É estorno/ }));
    expect(button()).toBeVisible();
    await user.click(within(entry).getByRole('button', { name: 'Mais opções' }));
    await user.click(within(entry).getByRole('combobox', { name: 'Quem pagou' }));
    await user.click(await screen.findByRole('option', { name: 'Parceira' }));
    expect(button()).toBeNull();
  });
});

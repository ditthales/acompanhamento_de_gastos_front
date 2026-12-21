import type { QueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { keys } from '@/api/keys';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { formatMoney } from '@/lib/money';
import { db, workspacesOf } from '@/test/db';
import { errorOnce } from '@/test/errors';
import { makeSettlement, mockId } from '@/test/factories';
import { apiUrl } from '@/test/handlers';
import { personCycleBalances } from '@/test/person-balances';
import { mockMe, SEED, SEED_WS } from '@/test/seed';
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

const { partner, mother, self } = SEED.people;

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient: QueryClient = createQueryClient();
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={queryClient} />);
  return { user, queryClient, ...utils };
}

async function openStatement(id: string = partner, name = 'Parceira', search = '') {
  const utils = renderAt(`/pessoas/${id}${search}`);
  await screen.findByRole('heading', { level: 1, name });
  return utils;
}

/** Caminho e query das chamadas de saldos e de acertos. */
function spyCalls() {
  const calls: string[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (/\/(balances|settlements)/.test(url.pathname)) {
      calls.push(`${request.method} ${url.pathname.split(SEED_WS)[1]}${url.search}`);
    }
  });
  return calls;
}

/** Texto com os espaços normalizados (o `R$` vem com espaço fixo). */
const text = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ');
const money = (cents: number) => formatMoney(cents).replace(/\s+/g, ' ');
const cycleButton = (label: string) => screen.findByRole('button', { name: new RegExp(label) });

/** Acerto de R$ 50,00 da Parceira no ciclo atual. */
function addOpenSettlement(amount = 5000) {
  const settlement = makeSettlement({ id: mockId('settlement', 2), amount_cents: amount });
  db.settlements.push({ ...settlement, workspace_id: SEED_WS });
}

describe('Extrato da pessoa (FE-070)', () => {
  it('saldo positivo mostra "te deve", e o total é a soma dos ciclos', async () => {
    const { container } = await openStatement();
    expect(text(screen.getByText(/te deve/))).toBe(`Parceira te deve ${money(68210)}`);
    const sum = personCycleBalances(SEED_WS, { personId: partner }).reduce(
      (total, b) => total + b.balance_cents,
      0,
    );
    expect(sum).toBe(68210);

    const list = screen.getByRole('list', { name: 'Saldo por ciclo' });
    const cycles = within(list).getAllByRole('button');
    expect(cycles.map(text)).toEqual([
      expect.stringMatching(/^dez-26-jan-27 Atual/),
      expect.stringMatching(/^nov-dez-26 Fechado/),
    ]);
    expect(text(cycles[1]!)).toContain(`Devido ${money(78610)}`);
    expect(text(cycles[1]!)).toContain(`Pago ${money(20000)}`);
    expect(text(cycles[1]!)).toContain(`Te deve ${money(58610)}`);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('saldo negativo mostra "Você deve", e zero diz que estão em dia', async () => {
    db.settlements.push({
      ...makeSettlement({ person_id: mother, amount_cents: 50000 }),
      workspace_id: SEED_WS,
    });
    const { unmount } = await openStatement(mother, 'Mãe');
    expect(text(screen.getByText(/^Você deve.*a Mãe/))).toBe(`Você deve ${money(5000)} a Mãe`);
    expect(text(await cycleButton('dez-26-jan-27'))).toContain('Você deve');
    unmount();
    store.stop();

    db.settlements.at(-1)!.amount_cents = 45000;
    await openStatement(mother, 'Mãe');
    expect(screen.getByText('Você e Mãe estão em dia.')).toBeVisible();
  });

  it('expandir ciclo chama balances?cycle_id= e lista partes e acertos que batem com a linha', async () => {
    const calls = spyCalls();
    const { user, container } = await openStatement();
    expect(calls).toEqual([`GET /people/${partner}/balances`]);

    const button = await cycleButton('nov-dez-26');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');

    const shares = await screen.findByRole('table', { name: 'Partes em nov-dez-26' });
    expect(calls).toContain(`GET /people/${partner}/balances?cycle_id=${SEED.cycles.closed}`);
    expect(within(shares).getByRole('link', { name: 'Pousada na serra' })).toBeVisible();
    // O rodapé das partes é o "devido", e o dos acertos é o "pago" do ciclo.
    expect(text(within(shares).getAllByRole('row').at(-1)!)).toContain(money(78610));
    const settlements = screen.getByRole('table', { name: 'Acertos em nov-dez-26' });
    expect(text(within(settlements).getAllByRole('row')[1]!)).toContain('01/12/2026');
    expect(await within(settlements).findByText('Conta corrente')).toBeVisible();
    expect(text(within(settlements).getAllByRole('row').at(-1)!)).toContain(money(20000));

    expect(screen.getByRole('link', { name: 'Ver lançamentos' })).toHaveAttribute(
      'href',
      `/ciclos/${SEED.cycles.closed}/lancamentos?person_id=${partner}`,
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it('clicar numa parte abre o lançamento', async () => {
    const { user } = await openStatement();
    await user.click(await cycleButton('dez-26-jan-27'));
    await user.click(await screen.findByRole('link', { name: 'Jantar aniversário' }));
    expect(await screen.findByRole('dialog', { name: 'Editar lançamento' })).toBeVisible();
    expect(window.location.pathname).toBe(`/pessoas/${partner}`);
    expect(window.location.search).toContain(`id=${mockId('transaction', 1)}`);
  });

  it('excluir acerto pede confirmação, chama DELETE e devolve o valor ao saldo', async () => {
    addOpenSettlement();
    const calls = spyCalls();
    const { user, queryClient } = await openStatement();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    expect(text(screen.getByText(/te deve/))).toContain(money(63210));
    await user.click(await cycleButton('dez-26-jan-27'));
    await user.click(
      await screen.findByRole('button', { name: /Excluir acerto de R\$\s50,00 em 14\/12\/2026/ }),
    );

    const dialog = await screen.findByRole('dialog', { name: 'Excluir acerto?' });
    expect(calls.some((c) => c.startsWith('DELETE'))).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));

    expect(await screen.findByText('Acerto excluído.')).toBeVisible();
    expect(calls).toContain(`DELETE /settlements/${mockId('settlement', 2)}`);
    await waitFor(() => expect(text(screen.getByText(/te deve/))).toContain(money(68210)));
    expect(await screen.findByText('Nenhum acerto neste ciclo.')).toBeVisible();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.people(SEED_WS) });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.cycle(SEED_WS, SEED.cycles.open) });
  });

  it('erro ao excluir aparece no aviso e o acerto continua', async () => {
    addOpenSettlement();
    const { user } = await openStatement();
    await user.click(await cycleButton('dez-26-jan-27'));
    await user.click(await screen.findByRole('button', { name: /Excluir acerto/ }));
    errorOnce('DELETE', `/settlements/${mockId('settlement', 2)}`, 409, 'CYCLE_CLOSED');
    const dialog = await screen.findByRole('dialog', { name: 'Excluir acerto?' });
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(await screen.findByText(/Este ciclo está fechado/)).toBeVisible();
    expect(screen.getByRole('button', { name: /Excluir acerto/ })).toBeInTheDocument();
  });

  it('ciclo fechado não mostra o botão excluir e diz por quê', async () => {
    const { user } = await openStatement();
    await user.click(await cycleButton('nov-dez-26'));
    await screen.findByRole('table', { name: 'Acertos em nov-dez-26' });
    expect(screen.queryByRole('button', { name: /Excluir acerto/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Reabra o ciclo para excluir um acerto/)).toBeVisible();
  });

  it('viewer não vê o botão excluir', async () => {
    addOpenSettlement();
    db.members.find((m) => m.workspace_id === SEED_WS && m.user_id === SEED.user)!.role = 'viewer';
    server.use(
      http.get(apiUrl('/v1/me'), () =>
        HttpResponse.json({
          ...mockMe,
          workspaces: workspacesOf(SEED.user),
          default_workspace_id: SEED_WS,
        }),
      ),
    );
    const { user } = await openStatement();
    await user.click(await cycleButton('dez-26-jan-27'));
    await screen.findByRole('table', { name: 'Acertos em dez-26-jan-27' });
    expect(screen.queryByRole('button', { name: /Excluir acerto/ })).not.toBeInTheDocument();
  });

  it('"Mostrar ciclos zerados" envia include_zero=true e fica na URL', async () => {
    addOpenSettlement(9600);
    const calls = spyCalls();
    const { user } = await openStatement();
    expect(screen.queryByRole('button', { name: /dez-26-jan-27/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'Mostrar ciclos zerados' }));
    expect(text(await cycleButton('dez-26-jan-27'))).toContain('Em dia');
    expect(calls).toContain(`GET /people/${partner}/balances?include_zero=true`);
    expect(window.location.search).toBe('?zerados=1');
  });

  it('pessoa sem nada, pessoa que não existe e "eu"', async () => {
    db.people.push({
      id: mockId('person', 9),
      name: 'Tia Rosa',
      is_self: false,
      notes: null,
      archived_at: null,
      workspace_id: SEED_WS,
    });
    let view = await openStatement(mockId('person', 9), 'Tia Rosa', '?zerados=1');
    expect(screen.getByText('Você e Tia Rosa estão em dia.')).toBeVisible();
    expect(screen.getByText('Nada dividido ainda')).toBeVisible();
    view.unmount();
    store.stop();

    view = renderAt(`/pessoas/${mockId('person', 99)}`);
    expect(await screen.findByText('Pessoa não encontrada')).toBeVisible();
    view.unmount();
    store.stop();

    renderAt(`/pessoas/${self}`);
    expect(await screen.findByText('Você não tem extrato')).toBeVisible();
  });

  it('na lista de pessoas, o nome abre o extrato, menos o de "Você"', async () => {
    const { user } = renderAt('/pessoas');
    const link = await screen.findByRole('link', { name: 'Parceira' });
    expect(screen.queryByRole('link', { name: 'Ana' })).not.toBeInTheDocument();
    await user.click(link);
    expect(await screen.findByRole('heading', { level: 1, name: 'Parceira' })).toBeVisible();
    expect(window.location.pathname).toBe(`/pessoas/${partner}`);
  });
});

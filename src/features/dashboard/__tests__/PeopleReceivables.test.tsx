import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { formatMoney } from '@/lib/money';
import { db, workspacesOf } from '@/test/db';
import { makeSettlement } from '@/test/factories';
import { apiUrl, wsUrl } from '@/test/handlers';
import { mockMe, SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
afterEach(() => {
  store.stop();
  notifications.clean();
  notifications.cleanQueue();
});

const { partner, mother } = SEED.people;
const { open, closed } = SEED.cycles;
const money = (cents: number) => formatMoney(cents).replace(/\s+/g, ' ');

function renderDashboard(cycleId: string = open) {
  window.history.replaceState(null, '', `/ciclos/${cycleId}`);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  return {
    user,
    ...render(<App sessionStore={store} queryClient={createQueryClient()} />),
  };
}

const section = () => screen.findByRole('region', { name: 'A receber por pessoa' });

/** Cartão de uma pessoa, já carregado. */
async function card(name: string) {
  const heading = await within(await section()).findByRole('heading', { level: 3, name });
  return heading.closest('li')!;
}

/** Acerto extra, para mudar o saldo de alguém. */
function settle(person: string, cycle: string, amount: number) {
  db.settlements.push({
    ...makeSettlement({ person_id: person, cycle_id: cycle, amount_cents: amount }),
    workspace_id: SEED_WS,
  });
}

describe('Painel: A receber por pessoa (FE-043)', () => {
  it('mostra o saldo do ciclo separado do que ficou de ciclos anteriores', async () => {
    const { container } = renderDashboard();
    const li = await card('Parceira');
    expect(li).toHaveTextContent(`Deve neste ciclo ${money(9600)}`);
    expect(li).toHaveTextContent(`${money(9600)} em partes − ${money(0)} já pagos`);
    expect(li).toHaveTextContent(`De ciclos anteriores ${money(58610)}`);
    expect(within(li).getByRole('link', { name: 'Ver extrato de Parceira' })).toHaveAttribute(
      'href',
      `/pessoas/${partner}`,
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it('pessoa com saldo anterior 0 não mostra a linha "de ciclos anteriores"', async () => {
    renderDashboard(closed);
    const li = await card('Parceira');
    expect(li).toHaveTextContent(`Deve neste ciclo ${money(58610)}`);
    expect(li).not.toHaveTextContent(/ciclos anteriores/);
  });

  it('saldo negativo mostra "Você deve", no ciclo e nos anteriores', async () => {
    settle(mother, open, 7350);
    settle(mother, closed, 43650);
    renderDashboard();
    const li = await card('Mãe');
    expect(li).toHaveTextContent(`Você deve ${money(5000)}`);
    expect(li).toHaveTextContent(`Você deve de ciclos anteriores ${money(1000)}`);
  });

  it('"Registrar acerto" abre o diálogo com pessoa e ciclo, e o cartão acompanha', async () => {
    const { user } = renderDashboard();
    await user.click(
      within(await card('Parceira')).getByRole('button', { name: 'Registrar acerto com Parceira' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Registrar acerto' });
    expect(window.location.search).toBe(`?dialog=acerto&person=${partner}&cycle=${open}`);
    expect(within(dialog).getByRole('combobox', { name: /Pessoa/ })).toHaveValue('Parceira');
    await user.click(await within(dialog).findByRole('button', { name: 'Recebi tudo' }));
    await waitFor(async () =>
      expect(await card('Parceira')).toHaveTextContent(`Em dia neste ciclo ${money(0)}`),
    );
  });

  it('quem eu devo tem "Pagar", que abre o acerto no sentido e com o valor certos (FE-080)', async () => {
    const { user } = renderDashboard();
    const li = await card('Bruno');
    expect(li).toHaveTextContent(`Você deve ${money(3000)}`);
    expect(within(li).queryByRole('button', { name: /Registrar acerto/ })).toBeNull();
    await user.click(within(li).getByRole('button', { name: 'Pagar a Bruno' }));
    const dialog = await screen.findByRole('dialog', { name: 'Registrar acerto' });
    expect(await within(dialog).findByRole('radio', { name: 'Paguei a Bruno' })).toBeChecked();
    expect(
      within(dialog).getByRole<HTMLInputElement>('textbox', { name: /^Valor/ }).value,
    ).toContain('30,00');
  });

  it('só aparece quem tem movimento ou saldo anterior; sem ninguém, a seção some', async () => {
    db.transactions = db.transactions.map((t) =>
      t.shares.some((s) => s.person_id === mother)
        ? { ...t, shares: t.shares.filter((s) => s.person_id !== mother) }
        : t,
    );
    const { unmount } = renderDashboard();
    await card('Parceira');
    expect(within(await section()).queryByText('Mãe')).not.toBeInTheDocument();
    unmount();
    store.stop();

    server.use(
      http.get(wsUrl('/cycles/:id/people-balances'), () => HttpResponse.json({ items: [] })),
    );
    renderDashboard();
    await screen.findByRole('region', { name: 'Checklist' });
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'A receber por pessoa' })).toBeNull(),
    );
  });

  it('ciclo fechado desabilita "Registrar acerto"', async () => {
    renderDashboard(closed);
    expect(
      within(await card('Parceira')).getByRole('button', { name: /Registrar acerto/ }),
    ).toBeDisabled();
  });

  it('arquivada com saldo continua aparecendo, com a dica no lugar do botão', async () => {
    db.people.find((p) => p.id === mother)!.archived_at = '2026-12-01T00:00:00Z';
    renderDashboard();
    const li = await card('Mãe');
    expect(await within(li).findByText(/Pessoa arquivada\. Restaure/)).toBeVisible();
    expect(within(li).queryByRole('button', { name: /Registrar acerto/ })).toBeNull();
  });

  it('viewer vê os saldos, sem "Registrar acerto"', async () => {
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
    renderDashboard();
    const li = await card('Parceira');
    expect(within(li).queryByRole('button')).toBeNull();
    expect(within(li).getByRole('link', { name: /Ver extrato/ })).toBeVisible();
  });

  it('erro mostra a mensagem com "Tentar de novo"', async () => {
    server.use(
      http.get(
        wsUrl('/cycles/:id/people-balances'),
        () =>
          HttpResponse.json(
            { error: { code: 'FORBIDDEN', message: 'x', request_id: 'r1' } },
            { status: 403 },
          ),
        { once: true },
      ),
    );
    const { user } = renderDashboard();
    const region = await section();
    expect(await within(region).findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os saldos por pessoa.',
    );
    await user.click(within(region).getByRole('button', { name: /tentar de novo/i }));
    expect(await card('Parceira')).toBeVisible();
  });
});

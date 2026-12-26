import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { formatMoney } from '@/lib/money';
import { db, workspacesOf } from '@/test/db';
import { errorOnce } from '@/test/errors';
import { makeSettlement, makeTransaction, mockId } from '@/test/factories';
import { apiUrl } from '@/test/handlers';
import { mockMe, SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

let store: SessionStore;
const { partner } = SEED.people;
const { open, planned, closed } = SEED.cycles;
const money = (cents: number) => formatMoney(cents).replace(/\s+/g, ' ');

/** O exemplo da issue: ela deve R$ 2.300,00 no ciclo (o seed já tem R$ 96,00). */
beforeEach(() => {
  db.transactions.push({
    ...makeTransaction({
      id: mockId('transaction', 80),
      cycle_id: open,
      description: 'Viagem',
      amount_cents: 220400,
      my_amount_cents: 0,
      shares: [{ person_id: partner, person_name: 'Parceira', amount_cents: 220400 }],
    }),
    workspace_id: SEED_WS,
  });
});
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  notifications.clean();
  notifications.cleanQueue();
});

function openApp(path = `/ciclos/${open}`) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  render(<App sessionStore={store} queryClient={createQueryClient()} />);
  return { user };
}
const dialogPath = (person = partner, cycle = open) =>
  `/ciclos/${open}?dialog=combinar&person=${person}&cycle=${cycle}`;
const findDialog = () => screen.findByRole('dialog', { name: 'Combinar valor' });
const amount = (dialog: HTMLElement) =>
  within(dialog).findByRole('textbox', { name: /Quanto Parceira vai pagar/ });

async function card(name: string) {
  const section = await screen.findByRole('region', { name: 'Contas por pessoa' });
  return (await within(section).findByRole('heading', { level: 3, name })).closest('li')!;
}
function agree(cents: number) {
  db.agreements.push({
    workspace_id: SEED_WS,
    cycle_id: open,
    person_id: partner,
    amount_cents: cents,
  });
}

/** Grava os `PUT` e `DELETE` do combinado. */
function spyAgreement() {
  const calls: { method: string; path: string; body: unknown }[] = [];
  server.events.on('request:start', ({ request }) => {
    const { pathname } = new URL(request.url);
    if (!pathname.endsWith('/agreement')) return;
    const call = { method: request.method, path: pathname, body: undefined as unknown };
    calls.push(call);
    void request
      .clone()
      .text()
      .then((text) => (call.body = text ? (JSON.parse(text) as unknown) : undefined));
  });
  return calls;
}

describe('Combinar valor (FE-083)', () => {
  it('explica o efeito enquanto a pessoa digita: menor, maior e zero', async () => {
    const { user } = openApp(dialogPath());
    const dialog = await findDialog();
    const field = await amount(dialog);
    expect(dialog).toHaveTextContent(`Saldo de Parceira em dez-26-jan-27: ${money(230000)}.`);
    await user.type(field, '1400');
    const effect = within(dialog).getByText(/^Conta/);
    expect(effect).toHaveTextContent(
      `Conta ${money(140000)} em dez-26-jan-27. ${money(90000)} ficam previstos para jan-fev-27.`,
    );
    await user.clear(field);
    await user.type(field, '3000');
    expect(within(dialog).getByText(/passa do saldo/)).toBeVisible();
    expect(within(dialog).getByText(/^Conta R/)).toHaveTextContent(
      `Conta ${money(230000)} em dez-26-jan-27.`,
    );
    expect(within(dialog).getByRole('button', { name: 'Combinar' })).toBeEnabled();
    await user.clear(field);
    await user.type(field, '0');
    expect(within(dialog).getByText(/^Nada conta/)).toHaveTextContent(
      `Nada conta em dez-26-jan-27. ${money(230000)} ficam previstos para jan-fev-27.`,
    );
    expect(await axe(within(dialog).getByRole('form'))).toHaveNoViolations();
  });

  it('atalhos preenchem o valor; "Tudo" remove o combinado', async () => {
    agree(140000);
    const calls = spyAgreement();
    const { user } = openApp(dialogPath());
    const dialog = await findDialog();
    const field = await amount(dialog);
    expect(field).toHaveValue('1.400,00');
    await user.click(within(dialog).getByRole('button', { name: 'Metade' }));
    expect(field).toHaveValue('1.150,00');
    await user.click(within(dialog).getByRole('button', { name: 'Nada este mês' }));
    expect(within(dialog).getByText(/^Nada conta/)).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Tudo' }));
    expect(field).toHaveValue('2.300,00');
    expect(within(dialog).getByText(/^Sem combinado/)).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Combinar' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({ method: 'DELETE', body: undefined });
    await waitFor(() => expect(db.agreements).toEqual([]));
  });

  it('combinar pelo cartão aparece igual no cartão, no checklist e no resumo; remover volta tudo', async () => {
    const calls = spyAgreement();
    const { user } = openApp();
    const summary = await screen.findByRole('region', { name: 'Resumo do mês' });
    const income = await within(summary).findByText(money(230000 + 2350), {
      normalizer: (text) => text.replace(/\s+/g, ' '),
    });
    await user.click(
      within(await card('Parceira')).getByRole('button', { name: 'Combinar valor com Parceira' }),
    );
    const dialog = await findDialog();
    await user.type(await amount(dialog), '1400');
    await user.click(within(dialog).getByRole('button', { name: 'Combinar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(calls[0]).toEqual({
      method: 'PUT',
      path: `/v1/workspaces/${SEED_WS}/cycles/${open}/people/${partner}/agreement`,
      body: { amount_cents: 140000 },
    });

    await waitFor(async () =>
      expect(await card('Parceira')).toHaveTextContent(
        `Combinado ${money(140000)} de ${money(230000)}`,
      ),
    );
    const incomes = screen.getByRole('list', { name: 'Receitas' });
    await waitFor(() =>
      expect(incomes).toHaveTextContent(`faltam ${money(140000)} de ${money(230000)}`),
    );
    await waitFor(() => expect(income).toHaveTextContent(money(140000 + 2350)));
    // O resto sai das receitas do ciclo e aparece à parte (FE-146).
    expect(summary).toHaveTextContent(
      `${money(90000)} ficam para o próximo ciclo, pelo que foi combinado.`,
    );

    await user.click(
      within(await card('Parceira')).getByRole('button', {
        name: 'Remover o combinado com Parceira',
      }),
    );
    await waitFor(async () => expect(await card('Parceira')).not.toHaveTextContent('Combinado'));
    expect(calls[1]?.method).toBe('DELETE');
    await waitFor(() => expect(income).toHaveTextContent(money(230000 + 2350)));
    expect(summary).not.toHaveTextContent('ficam para o próximo ciclo');
    // "Desfazer" combina o mesmo valor de novo.
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(async () =>
      expect(await card('Parceira')).toHaveTextContent(`Combinado ${money(140000)}`),
    );
  });

  it('o ciclo seguinte atualiza sem recarregar', async () => {
    const { user } = openApp('/ciclos');
    const row = () =>
      within(screen.getByRole('table', { name: 'Ciclos' }))
        .getAllByRole('row')
        .find((tr) => within(tr).queryByRole('link', { name: 'jan-fev-27' }) !== null)!;
    await screen.findByRole('table', { name: 'Ciclos' });
    await waitFor(() => expect(row()).toHaveTextContent(money(0)));
    // O diálogo abre de qualquer tela; aqui, sobre a lista com o saldo dos dois ciclos.
    window.history.pushState(null, '', dialogPath().replace(`/ciclos/${open}`, '/ciclos'));
    window.dispatchEvent(new PopStateEvent('popstate'));
    const dialog = await findDialog();
    await user.type(await amount(dialog), '1400');
    await user.click(within(dialog).getByRole('button', { name: 'Combinar' }));
    await waitFor(() => expect(row()).toHaveTextContent(money(90000)));
  });

  it('"Registrar acerto" vem com o que falta do combinado', async () => {
    db.settlements.push({
      ...makeSettlement({
        id: mockId('settlement', 80),
        person_id: partner,
        cycle_id: open,
        amount_cents: 40000,
      }),
      workspace_id: SEED_WS,
    });
    agree(140000);
    const { user } = openApp();
    const li = await card('Parceira');
    expect(li).toHaveTextContent(`Combinado ${money(140000)} de ${money(230000)}`);
    expect(li).toHaveTextContent(`Faltam ${money(100000)}`);
    await user.click(within(li).getByRole('button', { name: 'Registrar acerto com Parceira' }));
    const dialog = await screen.findByRole('dialog', { name: 'Registrar acerto' });
    expect(await within(dialog).findByRole('textbox', { name: /^Valor/ })).toHaveValue('1.000,00');
  });

  it('sem próximo ciclo, a frase fala em "próximo ciclo"', async () => {
    db.cycles = db.cycles.filter((c) => c.id !== planned);
    const { user } = openApp(dialogPath());
    const dialog = await findDialog();
    await user.type(await amount(dialog), '1400');
    expect(within(dialog).getByText(/^Conta/)).toHaveTextContent(
      `${money(90000)} ficam previstos para o próximo ciclo.`,
    );
  });

  it('erro da API fica no diálogo, com o valor digitado', async () => {
    errorOnce('PUT', '/cycles/:id/people/:personId/agreement', 422, 'BUSINESS_RULE', [
      { issue: 'person_archived' },
    ]);
    const { user } = openApp(dialogPath());
    const dialog = await findDialog();
    const field = await amount(dialog);
    await user.type(field, '1400');
    await user.click(within(dialog).getByRole('button', { name: 'Combinar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Esta pessoa está arquivada.',
    );
    expect(field).toHaveValue('1400');
  });

  it.each([
    ['com saldo negativo', open, 'Bruno'],
    ['em ciclo fechado', closed, 'Parceira'],
  ])('não aparece %s', async (_, cycle, name) => {
    openApp(`/ciclos/${cycle}`);
    expect(within(await card(name)).queryByRole('button', { name: /Combinar/ })).toBeNull();
  });

  it('viewer vê o combinado, sem combinar, editar nem remover', async () => {
    agree(140000);
    server.use(
      http.get(apiUrl('/v1/me'), () =>
        HttpResponse.json({
          ...mockMe,
          workspaces: workspacesOf(SEED.user).map((w) => ({ ...w, role: 'viewer' })),
        }),
      ),
    );
    openApp();
    const li = await card('Parceira');
    expect(li).toHaveTextContent('Combinado');
    expect(within(li).queryByRole('button')).toBeNull();
  });

  it('pela URL com quem não deve nada, explica que não há o que combinar', async () => {
    openApp(dialogPath(SEED.people.friend));
    expect(await within(await findDialog()).findByText(/Não há saldo a combinar/)).toBeVisible();
  });
});

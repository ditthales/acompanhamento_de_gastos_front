import { notifications } from '@mantine/notifications';
import type { QueryClient } from '@tanstack/react-query';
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
import { makeSettlement } from '@/test/factories';
import { apiUrl } from '@/test/handlers';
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
const { open, closed, planned } = SEED.cycles;
const money = (cents: number) => formatMoney(cents).replace(/\s+/g, ' ');

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient: QueryClient = createQueryClient();
  const user = userEvent.setup();
  return { user, queryClient, ...render(<App sessionStore={store} queryClient={queryClient} />) };
}

/** Abre pela URL, no extrato da pessoa, e espera os saldos por ciclo. */
async function openDialog(person: string = partner, cycle: string = open) {
  const utils = renderAt(`/pessoas/${person}?dialog=acerto&person=${person}&cycle=${cycle}`);
  const dialog = await screen.findByRole('dialog', { name: 'Registrar acerto' });
  await waitFor(() => expect(submit(dialog)).toBeEnabled());
  return { dialog, ...utils };
}

const submit = (dialog: HTMLElement) =>
  within(dialog).getByRole('button', { name: 'Registrar acerto' });
const amountField = (dialog: HTMLElement) =>
  within(dialog).getByRole('textbox', { name: /^Valor/ });
const cycleField = (dialog: HTMLElement) =>
  within(dialog).getByRole('combobox', { name: /Ciclo a que se refere/ });

/** Corpos enviados ao `POST /settlements`. */
function spyPosts() {
  const bodies: Record<string, unknown>[] = [];
  server.events.on('request:start', ({ request }) => {
    if (request.method !== 'POST' || !new URL(request.url).pathname.endsWith('/settlements'))
      return;
    void request
      .clone()
      .json()
      .then((body) => bodies.push(body as Record<string, unknown>));
  });
  return bodies;
}

/** Deixa a mãe com crédito: eu devo R$ 50,00 a ela no ciclo atual (saldo 2350 − 7350). */
function oweMother() {
  db.settlements.push({
    ...makeSettlement({ person_id: mother, cycle_id: open, amount_cents: 7350 }),
    workspace_id: SEED_WS,
  });
}

function failOnce(status: number, error: Record<string, unknown>) {
  server.use(
    http.post(
      apiUrl('/v1/workspaces/:ws/settlements'),
      () => HttpResponse.json({ error: { message: 'x', request_id: 'r1', ...error } }, { status }),
      { once: true },
    ),
  );
}

describe('Registrar acerto (FE-071)', () => {
  it('chega com pessoa e ciclo, e "Valor total devido" preenche o saldo do ciclo', async () => {
    const { user, dialog } = await openDialog();
    expect(within(dialog).getByRole('combobox', { name: /Pessoa/ })).toHaveValue('Parceira');
    expect((cycleField(dialog) as HTMLInputElement).value.replace(/\s+/g, ' ')).toBe(
      `dez-26-jan-27 (te deve ${money(9600)})`,
    );
    expect(within(dialog).getByRole('radio', { name: 'Recebi de Parceira' })).toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: /Valor total devido.*96,00/ }));
    expect((amountField(dialog) as HTMLInputElement).value).toContain('96,00');
    expect(await axe(within(dialog).getByRole('form'))).toHaveNoViolations();
  });

  it('"Paguei a" com R$ 50,00 envia amount_cents: -5000', async () => {
    const bodies = spyPosts();
    const { user, dialog } = await openDialog();
    await user.click(within(dialog).getByRole('radio', { name: 'Paguei a Parceira' }));
    await user.type(amountField(dialog), '50');
    await user.click(submit(dialog));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ person_id: partner, cycle_id: open, amount_cents: -5000 });
    expect(bodies[0]!.settled_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(bodies[0]).not.toHaveProperty('settle_balance');
  });

  it('"Recebi tudo" envia settle_balance: true sem amount_cents', async () => {
    const bodies = spyPosts();
    const { user, dialog } = await openDialog();
    await user.click(within(dialog).getByRole('button', { name: 'Recebi tudo' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ settle_balance: true });
    expect(bodies[0]).not.toHaveProperty('amount_cents');
    expect(db.settlements.at(-1)).toMatchObject({ person_id: partner, amount_cents: 9600 });
  });

  it('valor maior que o saldo avisa do crédito, mas permite salvar', async () => {
    const { user, dialog } = await openDialog();
    await user.type(amountField(dialog), '100');
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      `Fica ${money(400)} de crédito para Parceira.`,
    );
    await user.click(submit(dialog));
    await waitFor(() => expect(db.settlements.at(-1)!.amount_cents).toBe(10000));
  });

  it('sucesso fecha o diálogo e invalida as chaves do ciclo e da pessoa', async () => {
    const { user, dialog, queryClient } = await openDialog();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await user.click(within(dialog).getByRole('button', { name: 'Recebi tudo' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Registrar acerto' })).not.toBeInTheDocument(),
    );
    expect(window.location.search).toBe('');
    const invalidated = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
    expect(invalidated).toContainEqual(keys.cycle(SEED_WS, open));
    expect(invalidated).toContainEqual(keys.people(SEED_WS));
    // O extrato por trás acompanha: sobra só o ciclo fechado.
    expect(await screen.findByText(/te deve/)).toHaveTextContent(money(58610));
  });

  it('com saldo negativo, a direção vira "Paguei a" e o atalho vira "Paguei tudo"', async () => {
    oweMother();
    const { user, dialog } = await openDialog(mother);
    expect(within(dialog).getByRole('radio', { name: 'Paguei a Mãe' })).toBeChecked();
    await user.click(within(dialog).getByRole('radio', { name: 'Recebi de Mãe' }));
    // O valor total volta a direção para o lado do saldo.
    await user.click(within(dialog).getByRole('button', { name: /Valor total devido.*50,00/ }));
    expect(within(dialog).getByRole('radio', { name: 'Paguei a Mãe' })).toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: 'Paguei tudo' }));
    await waitFor(() => expect(db.settlements.at(-1)!.amount_cents).toBe(-5000));
  });

  it('o seletor traz os fechados desabilitados e os planejados sem saldo', async () => {
    const { user, dialog } = await openDialog();
    await user.click(cycleField(dialog));
    const options = await screen.findAllByRole('option');
    const labelOf = (id: string) => db.cycles.find((c) => c.id === id)!.label;
    const optionOf = (id: string) => options.find((o) => o.textContent.startsWith(labelOf(id)))!;
    expect(optionOf(planned)).toHaveTextContent('(em dia)');
    expect(optionOf(closed)).toHaveTextContent('fechado, reabra o ciclo');
    expect(optionOf(closed)).toHaveAttribute('data-combobox-disabled', 'true');
  });

  it('com o ciclo fechado na URL, pede um ciclo antes de salvar', async () => {
    const bodies = spyPosts();
    const { user, dialog } = await openDialog(partner, closed);
    expect(cycleField(dialog)).toHaveValue('');
    await user.type(amountField(dialog), '10');
    await user.click(submit(dialog));
    expect(
      await within(dialog).findByText('Escolha um ciclo que não esteja fechado.'),
    ).toBeVisible();
    expect(bodies).toHaveLength(0);
  });

  it('nothing_to_settle diz que não há valor em aberto neste ciclo', async () => {
    failOnce(422, {
      code: 'BUSINESS_RULE',
      details: [{ field: 'settle_balance', issue: 'nothing_to_settle' }],
    });
    const { user, dialog } = await openDialog();
    await user.click(within(dialog).getByRole('button', { name: 'Recebi tudo' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Não há valor em aberto neste ciclo.',
    );
  });

  it('CYCLE_CLOSED oferece reabrir, e depois o acerto é salvo', async () => {
    const { user, dialog } = await openDialog();
    // Fechado por outra pessoa depois que a tela carregou.
    db.cycles.find((c) => c.id === open)!.status = 'closed';
    await user.type(amountField(dialog), '50');
    await user.click(submit(dialog));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('O ciclo está fechado.');
    await user.click(within(dialog).getByRole('button', { name: 'Reabrir dez-26-jan-27' }));
    await waitFor(() => expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument());
    await waitFor(() => expect(cycleField(dialog)).not.toHaveValue(''));
    await user.click(submit(dialog));
    await waitFor(() => expect(db.settlements.at(-1)!.amount_cents).toBe(5000));
  });

  it('pessoa arquivada: explica que é preciso restaurar', async () => {
    db.people.find((p) => p.id === mother)!.archived_at = '2026-12-01T00:00:00Z';
    const { dialog } = await openDialog(mother);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Mãe está arquivada.');
  });
});

describe('Registrar acerto a partir das telas (FE-071)', () => {
  const checklist = () => screen.findByRole('region', { name: 'Checklist' });
  const box = (section: HTMLElement) =>
    within(section).findByRole('checkbox', { name: 'Marcar Parceira como recebido' });

  it('a caixa do checklist abre o diálogo, e "Recebi tudo" zera o item da pessoa', async () => {
    const bodies = spyPosts();
    const { user } = renderAt(`/ciclos/${open}`);
    const section = await checklist();
    await user.click(await box(section));
    const dialog = await screen.findByRole('dialog', { name: 'Registrar acerto' });
    expect(within(dialog).getByRole('combobox', { name: /Pessoa/ })).toHaveValue('Parceira');
    await user.click(await within(dialog).findByRole('button', { name: 'Recebi tudo' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ person_id: partner, cycle_id: open, settle_balance: true });
    await waitFor(async () => expect(await box(section)).toBeChecked());
    expect(await box(section)).toBeDisabled();
  });

  it('registrar o valor total zera o item da pessoa no checklist', async () => {
    const { user } = renderAt(`/ciclos/${open}`);
    const section = await checklist();
    await user.click(await box(section));
    const dialog = await screen.findByRole('dialog', { name: 'Registrar acerto' });
    await user.click(await within(dialog).findByRole('button', { name: /Valor total devido/ }));
    await user.click(submit(dialog));
    await waitFor(async () => expect(await box(section)).toBeChecked());
    expect(db.settlements.at(-1)!.amount_cents).toBe(9600);
  });

  it('o extrato abre o diálogo com a pessoa', async () => {
    const { user } = renderAt(`/pessoas/${partner}`);
    await user.click(await screen.findByRole('button', { name: 'Registrar acerto' }));
    await screen.findByRole('dialog', { name: 'Registrar acerto' });
    expect(window.location.search).toBe(`?dialog=acerto&person=${partner}`);
  });

  it('link sem ciclo usa o ciclo selecionado, mesmo abrindo a página do zero', async () => {
    renderAt(`/pessoas/${partner}?dialog=acerto&person=${partner}`);
    const dialog = await screen.findByRole('dialog', { name: 'Registrar acerto' });
    await waitFor(() =>
      expect((cycleField(dialog) as HTMLInputElement).value).toContain('dez-26-jan-27'),
    );
  });

  it('viewer não vê o botão nem abre o diálogo pela URL', async () => {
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
    renderAt(`/pessoas/${partner}?dialog=acerto&person=${partner}`);
    await screen.findByText(/te deve/);
    expect(screen.queryByRole('button', { name: 'Registrar acerto' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('"eu" não aparece na lista de pessoas', async () => {
    const { user, dialog } = await openDialog();
    const picker = within(dialog).getByRole('combobox', { name: /Pessoa/ });
    await user.clear(picker);
    await user.click(picker);
    const names = (await screen.findAllByRole('option')).map((o) => o.textContent);
    expect(names).toContain('Mãe');
    expect(names.join()).not.toContain(db.people.find((p) => p.id === self)!.name);
  });
});

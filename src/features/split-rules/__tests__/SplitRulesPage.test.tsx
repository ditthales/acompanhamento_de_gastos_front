import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { QueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createQueryClient } from '@/api/query-client';
import { keys } from '@/api/keys';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { apiUrl } from '@/test/handlers';
import { db, workspacesOf } from '@/test/db';
import { makePlan, makeRecurring, makeSplitRule, mockId } from '@/test/factories';
import { renderWithProviders } from '@/test/render';
import { mockMe, SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import { localShares, SplitPreview } from '../components/SplitPreview';

let store: SessionStore | null = null;
afterEach(() => {
  store?.stop();
  store = null;
  server.events.removeAllListeners();
  vi.restoreAllMocks();
  notifications.clean();
  notifications.cleanQueue();
});

async function renderRules(path = '/cadastros/divisao') {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient: QueryClient = createQueryClient();
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={queryClient} />);
  await screen.findByRole('heading', { name: 'Regras de divisão', level: 1 });
  await screen.findByRole('list', { name: 'Regras de divisão' });
  return { user, queryClient, ...utils };
}

/** Grava método, caminho e corpo das escritas em regras. */
function spyWrites() {
  const calls: { method: string; path: string; body: unknown }[] = [];
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url);
    if (request.method === 'GET' || !url.pathname.includes('/split-rules')) return;
    const entry = { method: request.method, path: url.pathname, body: undefined as unknown };
    calls.push(entry);
    void request
      .clone()
      .text()
      .then((text) => (entry.body = text ? (JSON.parse(text) as unknown) : undefined));
  });
  return calls;
}

/** Linhas da lista; a primeira com o nome é a da regra (as legendas das fitas vêm dentro dela). */
const rows = () =>
  within(screen.getByRole('list', { name: 'Regras de divisão' })).getAllByRole('listitem');
const row = (name: string) => rows().find((li) => within(li).queryByText(name) !== null)!;

const rule = SEED.splitRule;
const partner = SEED.people.partner;

describe('Regras de divisão (FE-023)', () => {
  it('com rendas 9.000 e 6.000, a lista mostra 60% / 40%', async () => {
    const { container } = await renderRules();
    const casal = row('Casal proporcional à renda');
    expect(within(casal).getByText('Proporcional à renda')).toBeVisible();
    const legend = within(casal).getByRole('list', {
      name: 'Divisão de Casal proporcional à renda',
    });
    const items = within(legend).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['Ana60%', 'Parceira40%']);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('cria regra percentual: não salva sem fechar 100% e depois manda o POST', async () => {
    const calls = spyWrites();
    const { user } = await renderRules();
    await user.click(screen.getByRole('button', { name: 'Nova regra' }));
    const form = await screen.findByRole('form', { name: 'Nova regra de divisão' });
    await user.type(within(form).getByLabelText(/^Nome/), 'Casal 70/30');
    await user.click(within(form).getByRole('radio', { name: 'Percentual' }));
    await user.click(within(form).getByRole('combobox', { name: 'Adicionar pessoa' }));
    await user.click(await screen.findByRole('option', { name: 'Parceira' }));
    await user.type(within(form).getByRole('textbox', { name: '% de Ana' }), '70');
    await user.type(within(form).getByRole('textbox', { name: '% de Parceira' }), '20');

    expect(within(form).getByText('Total: 90%')).toBeVisible();
    expect(within(form).getByText(/somando 100%\) para ver a divisão/)).toBeVisible();

    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await within(form).findByText('Faltam 10% para fechar 100%.')).toBeVisible();
    expect(calls).toHaveLength(0);

    const pct = within(form).getByRole('textbox', { name: '% de Parceira' });
    await user.clear(pct);
    await user.type(pct, '30');
    // Prévia ao vivo, calculada aqui.
    expect(
      within(form).getByText('Num gasto de R$ 100,00: você R$ 70,00 · Parceira R$ 30,00'),
    ).toBeVisible();
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Casal 70/30 criada.')).toBeVisible();
    await waitFor(() => expect(calls[0]?.body).toBeDefined());
    expect(calls[0]).toMatchObject({
      method: 'POST',
      body: {
        name: 'Casal 70/30',
        method: 'percent',
        participants: [
          { person_id: SEED.people.self, percent: 70 },
          { person_id: partner, percent: 30 },
        ],
      },
    });
    const created = await waitFor(() => row('Casal 70/30'));
    expect(within(created).getByText('70%')).toBeVisible();
  });

  it('método Igual com só você não salva', async () => {
    const calls = spyWrites();
    const { user } = await renderRules();
    await user.click(screen.getByRole('button', { name: 'Nova regra' }));
    const form = await screen.findByRole('form', { name: 'Nova regra de divisão' });
    await user.type(within(form).getByLabelText(/^Nome/), 'Só eu');
    await user.click(within(form).getByRole('radio', { name: 'Igual' }));
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(
      await within(form).findByText('Este método precisa de ao menos 2 participantes.'),
    ).toBeVisible();
    expect(calls).toHaveLength(0);
  });

  it('mudar só o nome não mostra a caixa de reaplicar', async () => {
    const calls = spyWrites();
    const { user } = await renderRules();
    await user.click(screen.getByRole('button', { name: 'Editar Casal proporcional à renda' }));
    const form = await screen.findByRole('form', { name: 'Editar Casal proporcional à renda' });
    // Sem mudança na divisão, a prévia vem do servidor.
    expect(
      await within(form).findByText('Valores calculados pelo servidor para a regra salva.'),
    ).toBeVisible();
    const name = within(form).getByLabelText(/^Nome/);
    await user.clear(name);
    await user.type(name, 'Casal 2027');
    expect(within(form).queryByRole('checkbox')).not.toBeInTheDocument();
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Casal 2027 salva.')).toBeVisible();
    await waitFor(() => expect(calls[0]?.body).toBeDefined());
    expect(calls[0]).toMatchObject({ method: 'PATCH', body: { name: 'Casal 2027' } });
  });

  it('editar a renda sem uso ainda mostra a caixa; marcada, envia reapply_to_open_cycles: true', async () => {
    const calls = spyWrites();
    const { user, queryClient } = await renderRules();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await user.click(screen.getByRole('button', { name: 'Editar Casal proporcional à renda' }));
    const form = await screen.findByRole('form', { name: 'Editar Casal proporcional à renda' });
    const income = within(form).getByRole('textbox', { name: 'Renda de Ana' });
    await user.clear(income);
    await user.type(income, '12000');

    const box = within(form).getByRole('checkbox', {
      name: 'Atualizar também os lançamentos do ciclo atual, dos planejados e dos reabertos',
    });
    expect(within(form).getByText(/Ciclos fechados nunca mudam/)).toBeVisible();
    expect(within(form).queryByText(/Esta regra é usada em/)).not.toBeInTheDocument();
    expect(
      within(form).getByText('Num gasto de R$ 100,00: você R$ 66,67 · Parceira R$ 33,33'),
    ).toBeVisible();

    await user.click(box);
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('1 lançamento atualizado.')).toBeVisible();
    await waitFor(() => expect(calls[0]?.body).toBeDefined());
    expect(calls[0]).toMatchObject({
      method: 'PATCH',
      path: `/v1/workspaces/${SEED_WS}/split-rules/${rule}`,
      body: {
        participants: [
          { person_id: SEED.people.self, income_cents: 1200000 },
          { person_id: partner, income_cents: 600000 },
        ],
        reapply_to_open_cycles: true,
      },
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.cycles(SEED_WS) });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['ws', SEED_WS, 'transactions'] });
    const tx = db.transactions.find((x) => x.id === mockId('transaction', 1))!;
    expect(tx.shares[0]?.amount_cents).toBe(8000);
    await waitFor(() =>
      expect(within(row('Casal proporcional à renda')).getByText('66,7%')).toBeVisible(),
    );
  });

  it('regra em uso: o aviso traz o uso e a caixa vem desmarcada (PATCH sem reaplicar)', async () => {
    db.plans.push({ ...makePlan({ split_rule_id: rule }), workspace_id: SEED_WS });
    db.plans.push({ ...makePlan({ split_rule_id: rule }), workspace_id: SEED_WS });
    db.recurring.push({ ...makeRecurring({ split_rule_id: rule }), workspace_id: SEED_WS });
    const calls = spyWrites();
    const { user } = await renderRules();
    await user.click(screen.getByRole('button', { name: 'Editar Casal proporcional à renda' }));
    const form = await screen.findByRole('form', { name: 'Editar Casal proporcional à renda' });
    await user.click(within(form).getByRole('radio', { name: 'Igual' }));
    expect(
      await within(form).findByText(/Esta regra é usada em 2 parcelamentos e 1 recorrente\./),
    ).toBeVisible();
    expect(within(form).getByRole('checkbox')).not.toBeChecked();
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Casal proporcional à renda salva.')).toBeVisible();
    await waitFor(() => expect(calls[0]?.body).toBeDefined());
    expect(calls[0]).toMatchObject({
      method: 'PATCH',
      body: {
        method: 'equal',
        participants: [{ person_id: SEED.people.self }, { person_id: partner }],
        reapply_to_open_cycles: false,
      },
    });
  });

  it('arquivar regra em uso lista os parcelamentos e recorrentes com links', async () => {
    const plan = makePlan({ split_rule_id: rule, description: 'Geladeira' });
    db.plans.push({ ...plan, workspace_id: SEED_WS });
    const { user } = await renderRules();
    await user.click(screen.getByRole('button', { name: 'Arquivar Casal proporcional à renda' }));
    const confirm = await screen.findByRole('dialog', {
      name: 'Arquivar Casal proporcional à renda?',
    });
    await user.click(within(confirm).getByRole('button', { name: 'Arquivar' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Não dá para arquivar Casal proporcional à renda ainda',
    });
    const link = await within(dialog).findByRole('link', { name: 'Geladeira' });
    expect(link).toHaveAttribute('href', `/prestacoes/${plan.id}`);
    expect(db.splitRules.find((r) => r.id === rule)!.archived_at).toBeNull();
  });

  it('arquiva regra livre e restaura pelos arquivados', async () => {
    db.splitRules.push({
      ...makeSplitRule({ name: '100% Mãe', method: 'percent', participants: [] }),
      workspace_id: SEED_WS,
    });
    const { user } = await renderRules();
    await user.click(screen.getByRole('button', { name: 'Arquivar 100% Mãe' }));
    const confirm = await screen.findByRole('dialog', { name: 'Arquivar 100% Mãe?' });
    await user.click(within(confirm).getByRole('button', { name: 'Arquivar' }));
    expect(await screen.findByText('100% Mãe foi para os arquivados.')).toBeVisible();
    await waitFor(() => expect(screen.queryByText('100% Mãe')).not.toBeInTheDocument());
    await user.click(screen.getByRole('switch', { name: 'Mostrar arquivados' }));
    await user.click(await screen.findByRole('button', { name: 'Restaurar 100% Mãe' }));
    expect(await screen.findByText('100% Mãe voltou para a lista.')).toBeVisible();
  });

  it('?editar=<id> abre a regra no formulário (link do bloqueio de pessoas)', async () => {
    await renderRules(`/cadastros/divisao?editar=${rule}`);
    expect(
      await screen.findByRole('form', { name: 'Editar Casal proporcional à renda' }),
    ).toBeVisible();
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('viewer vê a lista sem botões de escrita', async () => {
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
    await renderRules();
    expect(within(row('Casal proporcional à renda')).getByText('60%')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Nova regra' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Editar|Arquivar)/ })).not.toBeInTheDocument();
  });
});

describe('SplitPreview', () => {
  it('60/40 em R$ 100,01: você R$ 60,01 · outra R$ 40,00', async () => {
    const participants = [
      { person_id: 'eu', person_name: 'Ana', is_self: true, percent: 60, income_cents: null },
      { person_id: 'o', person_name: 'outra', is_self: false, percent: 40, income_cents: null },
    ];
    const view = renderWithProviders(
      <SplitPreview
        amountCents={10001}
        source="local"
        shares={localShares('percent', participants, 10001)}
      />,
    );
    store = view.store;
    expect(
      await screen.findByText('Num gasto de R$ 100,01: você R$ 60,01 · outra R$ 40,00'),
    ).toBeVisible();
  });
});

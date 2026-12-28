import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { mockId } from '@/test/factories';
import { wsUrl } from '@/test/handlers';
import { asViewer } from '@/test/roles';
import { seedPrepaid } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

const [MEAL, FUEL, CULTURE] = [1, 3, 4].map((n) => mockId('prepaidCard', n)) as [
  string,
  string,
  string,
];

let store: SessionStore;
let writes: string[] = [];
let cycleReads = 0;
const record = ({ request }: { request: Request }) => {
  const path = new URL(request.url).pathname.replace(/^.*\/workspaces\/[^/]+/, '');
  if (request.method !== 'GET' && path.startsWith('/prepaid')) writes.push(request.method);
  if (request.method === 'GET' && path.startsWith('/cycles')) cycleReads += 1;
};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-27T15:00:00Z') });
  writes = [];
  seedPrepaid(db);
  server.events.on('request:start', record);
});
afterEach(() => {
  server.events.removeListener('request:start', record);
  store?.stop();
  notifications.cleanQueue();
  vi.useRealTimers();
});

const text = (el: Element) => (el.textContent ?? '').replace(/\s/g, ' ');
const balance = () => text(screen.getByTestId('prepaid-balance'));
const lines = () =>
  within(screen.getByRole('region', { name: 'Lançamentos' }))
    .getAllByRole('listitem')
    .map(text);

async function renderCard(id = MEAL, name = 'Refeição') {
  window.history.replaceState(null, '', `/pre-pagos/${id}`);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  await screen.findByRole('heading', { name, level: 1 });
  await waitFor(() => expect(lines().length).toBeGreaterThan(0));
  return { user, ...utils };
}

type User = ReturnType<typeof userEvent.setup>;
async function open(user: User, button: string, title: string) {
  await user.click(screen.getByRole('button', { name: button }));
  const dialog = await screen.findByRole('dialog', { name: title });
  await within(dialog).findByRole('form');
  return dialog;
}
const save = (user: User, dialog: HTMLElement) =>
  user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
/** O "Desfazer" do aviso com este texto: o de antes ainda pode estar saindo da tela. */
async function undo(user: User, message: RegExp) {
  const toast = await waitFor(() => {
    const found = screen.getAllByRole('alert').find((alert) => within(alert).queryByText(message));
    if (!found) throw new Error(`Sem aviso com ${String(message)}`);
    return found;
  });
  await user.click(within(toast).getByRole('button', { name: 'Desfazer' }));
}

describe('PrepaidCardPage (FE-166)', () => {
  it('saldo, situação, ações, recarga e lançamentos por mês', async () => {
    const { container } = await renderCard();
    expect(balance()).toBe('Saldo de hojeR$ 420,00R$ 84,00 por dia até 01/01');
    expect(screen.getByText('R$ 800,00, todo dia 1', { collapseWhitespace: true })).toBeVisible();
    expect(screen.getByText('20/12/2026')).toBeVisible();
    expect(screen.getAllByRole('heading', { level: 3 }).map(text)).toEqual(['dez/26', 'nov/26']);
    expect(lines()).toEqual([
      'Almoço-R$ 45,0027/12, Gasto',
      'Ajuste de saldo-R$ 20,0020/12',
      'Gasto-R$ 90,0018/12',
      'Almoço de aniversário-R$ 345,0015/12, Gasto',
      'Recarga+R$ 800,0002/12',
      'Saldo inicialR$ 120,0017/11',
    ]);
    // O saldo inicial não abre.
    expect(screen.queryByRole('button', { name: /Saldo inicial/ })).toBeNull();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('o exemplo: gastei, conferi, e desfiz cada passo, sem tocar no ciclo', async () => {
    const { user } = await renderCard();
    const before = cycleReads;
    const spend = await open(user, 'Gastei', 'Gastei em Refeição');
    // O campo aceita conta, e o efeito é anunciado.
    await user.type(within(spend).getByLabelText(/^Valor/), '30+2,50');
    const effect = within(spend).getByText(/Fica com/);
    expect(text(effect)).toBe('Fica com R$ 387,50');
    expect(effect).toHaveAttribute('role', 'status');
    await user.type(within(spend).getByLabelText('Descrição'), 'Padaria');
    expect((await axe(within(spend).getByRole('form'))).violations).toEqual([]);
    await save(user, spend);
    expect(
      await screen.findByText('Gasto de R$ 32,50 em Refeição. Saldo: R$ 387,50.'),
    ).toBeVisible();
    expect(balance()).toBe('Saldo de hojeR$ 387,50R$ 77,50 por dia até 01/01');
    await waitFor(() => expect(lines()[0]).toBe('Padaria-R$ 32,5027/12, Gasto'));

    const check = await open(user, 'Conferir saldo', 'Conferir o saldo de Refeição');
    await user.type(within(check).getByRole('textbox'), '380');
    expect(text(within(check).getByText(/a menos/))).toBe('R$ 7,50 a menos do que está aqui');
    await save(user, check);
    await waitFor(() => expect(lines()[0]).toBe('Ajuste de saldo-R$ 7,5027/12'));
    expect(balance()).toContain('R$ 380,00');

    await undo(user, /conferido/);
    await waitFor(() => expect(balance()).toContain('R$ 387,50'));
    await waitFor(() => expect(lines()[0]).toBe('Padaria-R$ 32,5027/12, Gasto'));
    expect(writes).toEqual(['POST', 'PUT', 'DELETE']);
    expect(cycleReads).toBe(before);
  });

  it('desfaz o gasto', async () => {
    const { user } = await renderCard();
    const dialog = await open(user, 'Gastei', 'Gastei em Refeição');
    await user.type(within(dialog).getByLabelText(/^Valor/), '32,50{Enter}');
    await undo(user, /^Gasto de/);
    await waitFor(() => expect(balance()).toContain('R$ 420,00'));
    await waitFor(() => expect(lines()).toHaveLength(6));
  });

  it('gasto maior que o saldo é aceito e pede para conferir', async () => {
    const { user } = await renderCard();
    const dialog = await open(user, 'Gastei', 'Gastei em Refeição');
    await user.type(within(dialog).getByLabelText(/^Valor/), '500{Enter}');
    await waitFor(() =>
      expect(balance()).toBe('Saldo de hoje-R$ 80,00Confira o saldo: pode faltar uma recarga'),
    );
  });

  it('data: a futura não passa, e a de antes da conferência avisa sem bloquear', async () => {
    const { user } = await renderCard();
    const dialog = await open(user, 'Gastei', 'Gastei em Refeição');
    const date = within(dialog).getByLabelText(/^Data/);
    await user.type(within(dialog).getByLabelText(/^Valor/), '10');
    await user.clear(date);
    await user.type(date, '2026-12-28');
    await save(user, dialog);
    expect(await within(dialog).findByText('Use uma data até hoje.')).toBeVisible();
    expect(writes).toEqual([]);

    await user.clear(date);
    await user.type(date, '2026-12-19');
    expect(
      within(dialog).getByText(
        'Você conferiu o saldo em 20/12. Se este gasto já estava nele, não precisa lançar.',
      ),
    ).toBeVisible();
    await save(user, dialog);
    await waitFor(() => expect(balance()).toContain('R$ 410,00'));
  });

  it('corrige e apaga um gasto, com "Desfazer"', async () => {
    const { user } = await renderCard();
    const row = () => screen.getByRole('button', { name: /^Almoço.*27\/12/ });
    await user.click(row());
    let dialog = await screen.findByRole('dialog', { name: 'Editar gasto' });
    const amount = within(dialog).getByLabelText(/^Valor/);
    expect(amount).toHaveValue('45,00');
    await user.clear(amount);
    await user.type(amount, '50');
    expect(text(within(dialog).getByText(/Fica com/))).toBe('Fica com R$ 415,00');
    await save(user, dialog);
    await waitFor(() => expect(lines()[0]).toContain('-R$ 50,00'));
    expect(balance()).toContain('R$ 415,00');
    await undo(user, /^Lançamento salvo/);
    await waitFor(() => expect(lines()[0]).toContain('-R$ 45,00'));

    await user.click(row());
    dialog = await screen.findByRole('dialog', { name: 'Editar gasto' });
    await user.click(within(dialog).getByRole('button', { name: 'Apagar gasto de 27/12/2026' }));
    await waitFor(() => expect(lines()).toHaveLength(5));
    expect(balance()).toContain('R$ 465,00');
    await undo(user, /^Lançamento apagado/);
    await waitFor(() => expect(lines()[0]).toBe('Almoço-R$ 45,0027/12, Gasto'));
    expect(balance()).toContain('R$ 420,00');
  });

  it('um ajuste só se apaga, com confirmação', async () => {
    const { user } = await renderCard();
    await user.click(screen.getByRole('button', { name: /^Ajuste de saldo/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Apagar este ajuste?' });
    expect(text(dialog)).toContain('O saldo volta a ser R$ 440,00.');
    await user.click(within(dialog).getByRole('button', { name: 'Apagar' }));
    await waitFor(() => expect(lines()).toHaveLength(5));
    expect(balance()).toContain('R$ 440,00');
  });

  it('recarga atrasada: o bloco some ao conferir, mesmo sem diferença', async () => {
    const { user } = await renderCard(FUEL, 'Combustível');
    const notice = screen.getByRole('alert');
    expect(text(notice)).toContain('Recarga de R$ 300,00 prevista para 25/12');
    expect(within(notice).getByRole('button', { name: 'Registrar recarga' })).toBeVisible();
    const dialog = await open(user, 'Conferir saldo', 'Conferir o saldo de Combustível');
    await save(user, dialog);
    expect(await within(dialog).findByText('Informe o saldo do cartão.')).toBeVisible();
    await user.type(within(dialog).getByRole('textbox'), '35,50');
    expect(within(dialog).getByText('O saldo confere')).toBeVisible();
    await save(user, dialog);
    await waitFor(() => expect(screen.queryByText(/prevista para/)).toBeNull());
    await waitFor(() => expect(lines()[0]).toBe('Ajuste de saldoR$ 0,0027/12'));
  });

  it('reenviar depois de a resposta se perder não duplica, e vale o que está na tela', async () => {
    const { user } = await renderCard();
    server.use(
      http.post(
        wsUrl('/prepaid-cards/:id/movements'),
        async ({ request }) => {
          // Foi gravado, mas a resposta não chegou.
          const body = (await request.json()) as { id: string; amount_cents: number };
          const { id, amount_cents } = body;
          const like = db.prepaidMovements.find((m) => m.kind === 'spend')!;
          db.prepaidMovements.push({ ...like, id, amount_cents: -amount_cents });
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    const dialog = await open(user, 'Gastei', 'Gastei em Refeição');
    const amount = within(dialog).getByLabelText(/^Valor/);
    await user.type(amount, '10');
    await save(user, dialog);
    expect(await within(dialog).findByRole('alert')).toBeVisible();
    await user.clear(amount);
    await user.type(amount, '12');
    await save(user, dialog);
    await waitFor(() => expect(balance()).toContain('R$ 408,00'));
    expect(db.prepaidMovements.filter((m) => m.amount_cents === -1200)).toHaveLength(1);
  });

  it('"Ver mais" busca a página seguinte', async () => {
    const like = db.prepaidMovements.find((m) => m.kind === 'spend')!;
    db.prepaidMovements.push(
      ...Array.from({ length: 20 }, (_, i) => ({
        ...like,
        id: mockId('prepaidMovement', 100 + i),
      })),
    );
    const { user } = await renderCard();
    expect(lines()).toHaveLength(20);
    await user.click(screen.getByRole('button', { name: 'Ver mais' }));
    await waitFor(() => expect(lines()).toHaveLength(26));
    expect(screen.queryByRole('button', { name: 'Ver mais' })).toBeNull();
  });

  it('arquiva com "Desfazer"', async () => {
    const { user } = await renderCard();
    await user.click(screen.getByRole('button', { name: 'Arquivar Refeição' }));
    const dialog = await screen.findByRole('dialog', { name: 'Arquivar Refeição?' });
    expect(dialog).toHaveTextContent('os gastos e recargas ficam guardados');
    await user.click(within(dialog).getByRole('button', { name: 'Arquivar' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Gastei' })).toBeNull());
    await undo(user, /foi para os arquivados/);
    expect(await screen.findByRole('button', { name: 'Gastei' })).toBeVisible();
  });

  it('arquivado e viewer: só leitura', async () => {
    const { unmount } = await renderCard(CULTURE, 'Cultura');
    expect(screen.getByRole('button', { name: 'Restaurar Cultura' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Gastei|Recarga|Conferir|Editar/ })).toBeNull();
    unmount();
    store.stop();

    asViewer();
    await renderCard();
    expect(
      screen.queryByRole('button', { name: /Gastei|Recarga|Conferir|Editar|Almo/ }),
    ).toBeNull();
  });

  it('cartão que não existe', async () => {
    window.history.replaceState(null, '', `/pre-pagos/${mockId('prepaidCard', 99)}`);
    const hub = createChannelHub();
    store = createSessionStore({ createChannel: () => hub.channel() });
    render(<App sessionStore={store} queryClient={createQueryClient()} />);
    expect(await screen.findByRole('heading', { name: 'Cartão não encontrado' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Pré-pagos', current: false })).toHaveAttribute(
      'href',
      '/pre-pagos',
    );
  });
});

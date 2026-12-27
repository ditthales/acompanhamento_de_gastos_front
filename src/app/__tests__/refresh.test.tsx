import { focusManager } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { wsUrl } from '@/test/handlers';
import { mockId } from '@/test/factories';
import { SEED, seedGoals } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

const CYCLE = `/ciclos/${SEED.cycles.open}`;
const DINNER = mockId('transaction', 1);
const SUMMARY = `GET /cycles/${SEED.cycles.open}/summary`;

let store: SessionStore;
let clock: MockInstance<() => number> | undefined;
afterEach(() => {
  store.stop();
  clock?.mockRestore();
  vi.restoreAllMocks();
  focusManager.setFocused(undefined);
  server.events.removeAllListeners();
});

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const requests: string[] = [];
  server.events.on('request:start', ({ request }) => {
    const { pathname } = new URL(request.url);
    requests.push(`${request.method} ${pathname.replace(/^.*\/workspaces\/[^/]+/, '')}`);
  });
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  return {
    user,
    requests,
    count: (name: string) => requests.filter((r) => r === name).length,
    ...render(<App sessionStore={store} queryClient={createQueryClient()} />),
  };
}

/** Volta para o app `ms` depois de agora, no relógio do sistema. */
function comeBack(ms: number) {
  const at = Date.now() + ms;
  clock?.mockRestore();
  clock = vi.spyOn(Date, 'now').mockImplementation(() => at);
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
}
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 80)));
const summary = () => screen.findByRole('region', { name: 'Resumo do mês' });
const isSummary = '/cycles/:id/summary';

/** Puxa com um dedo a partir do topo; `dx` faz o gesto ir para o lado. */
function drag(target: Element, dy: number, dx = 0) {
  const at = (x: number, y: number) => ({ touches: [{ clientX: 100 + x, clientY: 100 + y }] });
  fireEvent.touchStart(target, at(0, 0));
  fireEvent.touchMove(target, at(dx / 4, dy / 4));
  const notPrevented = fireEvent.touchMove(target, at(dx, dy));
  fireEvent.touchEnd(target, { touches: [] });
  return { prevented: !notPrevented };
}

describe('Voltar para o app (FE-152)', () => {
  it('depois de 30 s busca de novo, com os números antigos na tela até chegar', async () => {
    const { count } = renderAt(CYCLE);
    await summary();
    await settle();
    expect(count(SUMMARY)).toBe(1);

    comeBack(40_000);
    expect(screen.getByRole('region', { name: 'Resumo do mês' })).toBeVisible();
    await waitFor(() => expect(count(SUMMARY)).toBe(2));
    expect(screen.getByRole('region', { name: 'Resumo do mês' })).toBeVisible();
  });

  it('voltar três vezes em 10 s não busca nenhuma', async () => {
    const { requests } = renderAt(CYCLE);
    await summary();
    await settle();
    const before = requests.length;
    for (let i = 0; i < 3; i += 1) comeBack(3_000);
    await settle();
    expect(requests).toHaveLength(before);
  });

  it('se a busca falhar ao voltar, os dados que já estavam na tela ficam', async () => {
    const { count } = renderAt(CYCLE);
    await summary();
    await settle();
    server.use(
      http.get(wsUrl(isSummary), () =>
        HttpResponse.json({ error: { code: 'FORBIDDEN', message: 'x' } }, { status: 403 }),
      ),
    );
    comeBack(40_000);
    await waitFor(() => expect(count(SUMMARY)).toBeGreaterThan(1));
    await settle();
    expect(screen.getByRole('region', { name: 'Resumo do mês' })).toBeVisible();
  });

  it('formulário aberto: o que foi digitado fica, e só isso é enviado', async () => {
    const { user, count } = renderAt(`${CYCLE}/lancamentos?dialog=editar&id=${DINNER}`);
    const dialog = await screen.findByRole('dialog', { name: 'Editar lançamento' });
    const description = await within(dialog).findByRole('textbox', { name: 'Descrição' });
    await user.clear(description);
    await user.type(description, 'Jantar pela metade');
    await settle();

    const entry = `GET /transactions/${DINNER}`;
    const before = count(entry);
    db.transactions.find((t) => t.id === DINNER)!.description = 'Mudou em outro aparelho';
    comeBack(60_000);
    await waitFor(() => expect(count(entry)).toBeGreaterThan(before));
    await settle();
    expect(within(dialog).getByRole('textbox', { name: 'Descrição' })).toHaveValue(
      'Jantar pela metade',
    );
  });

  it('formulário de reserva: também não troca o que ainda não foi mexido', async () => {
    seedGoals(db);
    const id = mockId('goal', 1);
    const { user, count } = renderAt(`/reservas?dialog=editar-reserva&goal=${id}`);
    const dialog = await screen.findByRole('dialog');
    const name = await within(dialog).findByRole('textbox', { name: /^Nome/ });
    await user.type(name, ' nova');
    const typed = (name as HTMLInputElement).value;
    await settle();
    const before = count('GET /goals');
    db.goals.find((g) => g.id === id)!.name = 'Mudou em outro aparelho';
    comeBack(60_000);
    await waitFor(() => expect(count('GET /goals')).toBeGreaterThan(before));
    await settle();
    expect(within(dialog).getByRole('textbox', { name: /^Nome/ })).toHaveValue(typed);
  });
});

describe('Atualizar (FE-152)', () => {
  it('pelo menu "Mais": busca de novo e avisa', async () => {
    const { user, count, container } = renderAt(CYCLE);
    await summary();
    await settle();
    await user.click(screen.getByRole('button', { name: 'Mais', hidden: true }));
    await user.click(await screen.findByRole('menuitem', { name: 'Atualizar', hidden: true }));
    expect(await screen.findByText('Atualizando…')).toBeInTheDocument();
    expect(await screen.findByText('Atualizado agora')).toBeInTheDocument();
    expect(count(SUMMARY)).toBe(2);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('puxar no topo atualiza; puxar pouco ou para o lado não', async () => {
    const { count } = renderAt(CYCLE);
    const region = await summary();
    await settle();

    expect(drag(region, 60).prevented).toBe(true);
    expect(drag(region, 60, 200).prevented).toBe(false);
    await settle();
    expect(count(SUMMARY)).toBe(1);

    drag(region, 200);
    expect(await screen.findByText('Atualizado agora')).toBeInTheDocument();
    expect(count(SUMMARY)).toBe(2);
  });

  it('não vale com a página rolada, dentro de uma lista rolada nem com um diálogo aberto', async () => {
    const { user, requests } = renderAt(CYCLE);
    const region = await summary();
    await settle();
    const before = requests.length;

    const scroll = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(120);
    expect(drag(region, 200).prevented).toBe(false);
    scroll.mockRestore();

    region.scrollTop = 30;
    expect(drag(region, 200).prevented).toBe(false);
    region.scrollTop = 0;
    await settle();
    expect(requests).toHaveLength(before);

    await user.click(screen.getByRole('button', { name: 'Mais', hidden: true }));
    await screen.findByRole('menuitem', { name: 'Atualizar', hidden: true });
    expect(drag(region, 200).prevented).toBe(false);
    expect(screen.queryByText('Atualizando…')).not.toBeInTheDocument();
  });

  it('sem internet: diz isso, não busca, e os dados continuam', async () => {
    const { requests } = renderAt(CYCLE);
    const region = await summary();
    await settle();
    const before = requests.length;
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    drag(region, 200);
    expect(await screen.findByText('Você está sem internet')).toBeVisible();
    expect(requests).toHaveLength(before);
    expect(region).toBeVisible();
  });

  it('se a busca falhar, avisa e deixa os dados de antes', async () => {
    renderAt(CYCLE);
    const region = await summary();
    await settle();
    server.use(
      http.get(wsUrl(isSummary), () =>
        HttpResponse.json({ error: { code: 'FORBIDDEN', message: 'x' } }, { status: 403 }),
      ),
    );
    drag(region, 200);
    expect(await screen.findByText(/^Não deu para atualizar/)).toBeVisible();
    expect(screen.queryByText('Atualizado agora')).not.toBeInTheDocument();
    expect(region).toBeVisible();
  });
});

describe('Virada do dia (FE-152)', () => {
  it('ao voltar em outro dia, tudo é buscado de novo, mesmo o que ainda valia', async () => {
    const { count } = renderAt(CYCLE);
    await summary();
    await settle();
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 24 * 3_600_000 });
    try {
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await waitFor(() => expect(count(SUMMARY)).toBeGreaterThan(1));
    } finally {
      vi.useRealTimers();
    }
  });
});

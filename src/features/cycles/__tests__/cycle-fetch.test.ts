import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registerSession } from '@/api/client';
import { db } from '@/test/db';
import { makeTransaction, mockId } from '@/test/factories';
import { MOCK_ACCESS_TOKEN } from '@/test/handlers';
import { cycleSummary } from '@/test/handlers/cycle-views';
import { wsUrl } from '@/test/handlers/shared';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { CycleChangedError, fetchCycle } from '../cycle-pdf/fetch';

let unregister: () => void;
beforeEach(() => {
  unregister = registerSession({
    getAccessToken: () => MOCK_ACCESS_TOKEN,
    refresh: () => Promise.reject(new Error('sem renovação')),
    clear: () => undefined,
  });
});
afterEach(() => unregister());

/** O resumo vem errado nas primeiras `times` buscas, como se alguém lançasse algo no meio. */
function driftingSummary(times: number) {
  const calls = { count: 0 };
  server.use(
    http.get(wsUrl('/cycles/:id/summary'), () => {
      calls.count += 1;
      const summary = cycleSummary(SEED_WS, SEED.cycles.open);
      if (calls.count <= times) summary.total_expense_cents += 1;
      return HttpResponse.json(summary);
    }),
  );
  return calls;
}

describe('busca do ciclo para o PDF (FE-177)', () => {
  it('traz todas as páginas de lançamentos, sem repetir', async () => {
    for (let n = 0; n < 1100; n += 1) {
      db.transactions.push({
        ...makeTransaction({ id: mockId('transaction', 2000 + n), amount_cents: 100 }),
        workspace_id: SEED_WS,
      });
    }
    const pages: (string | null)[] = [];
    server.events.on('request:start', ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith('/transactions')) pages.push(url.searchParams.get('limit'));
    });
    const data = await fetchCycle(SEED_WS, SEED.cycles.open);
    server.events.removeAllListeners();
    expect(pages).toEqual(['500', '500', '500']);
    expect(data.transactions).toHaveLength(1105);
    expect(new Set(data.transactions.map((x) => x.id)).size).toBe(1105);
  });

  it('uma busca que falha derruba tudo: nada de papel incompleto', async () => {
    server.use(
      http.get(wsUrl('/cycles/:id/budgets'), () =>
        HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 }),
      ),
    );
    await expect(fetchCycle(SEED_WS, SEED.cycles.open)).rejects.toMatchObject({ status: 500 });
  });

  it('soma que não bate uma vez: busca de novo', async () => {
    const calls = driftingSummary(1);
    await expect(fetchCycle(SEED_WS, SEED.cycles.open)).resolves.toBeDefined();
    expect(calls.count).toBe(2);
  });

  it('soma que não bate duas vezes: erro, sem documento', async () => {
    const calls = driftingSummary(9);
    await expect(fetchCycle(SEED_WS, SEED.cycles.open)).rejects.toThrow(CycleChangedError);
    expect(calls.count).toBe(2);
  });

  it('cancelar interrompe as buscas', async () => {
    let details = 0;
    server.use(
      http.get(wsUrl('/people/:id/balances'), () => {
        details += 1;
        return HttpResponse.json({});
      }),
    );
    const controller = new AbortController();
    const fetching = fetchCycle(SEED_WS, SEED.cycles.open, controller.signal);
    controller.abort();
    await expect(fetching).rejects.toBeDefined();
    // Nem as que dependem das primeiras chegam a sair.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(details).toBe(0);
  });
});

import 'fake-indexeddb/auto';
import { act, screen, waitFor, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import type { SessionStore } from '@/features/auth/session-store';
import { discard, put, reload, type OutboxItem } from '@/features/transactions/lib/outbox';
import type { CycleBadgeKind } from '@/lib/dates';
import { saveFile } from '@/lib/save-file';
import { db } from '@/test/db';
import { errorOnce } from '@/test/errors';
import { seedFullCycle } from '@/test/full-cycle';
import { wsUrl } from '@/test/handlers';
import { renderWithProviders } from '@/test/render';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { mockSharing, unmockSharing } from '@/test/sharing';
import { CyclePdfDialog } from '../components/CyclePdfDialog';
import { drawCycle } from '../cycle-pdf/render';

vi.mock('@/lib/save-file', () => ({ saveFile: vi.fn() }));
// Desenha de verdade; o espião só conta os desenhos e mostra o conteúdo.
vi.mock('../cycle-pdf/render', { spy: true });

let store: SessionStore;
beforeEach(async () => {
  for (const item of await reload()) await discard(item.id);
});
afterEach(() => {
  store.stop();
  unmockSharing();
  server.events.removeAllListeners();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

const { open: current, planned, closed } = SEED.cycles;

async function open(id: string = current, kind: CycleBadgeKind = 'current') {
  const cycle = db.cycles.find((c) => c.id === id)!;
  function Host() {
    const [opened, setOpened] = useState(false);
    return (
      <>
        <button onClick={() => setOpened(true)}>Abrir</button>
        <CyclePdfDialog
          opened={opened}
          cycle={cycle}
          kind={kind}
          onClose={() => setOpened(false)}
        />
      </>
    );
  }
  const view = renderWithProviders(<Host />);
  store = view.store;
  await view.user.click(await screen.findByRole('button', { name: 'Abrir' }));
  const dialog = await screen.findByRole('dialog', { name: 'PDF do ciclo' });
  return { ...view, dialog };
}
const button = (name: string) => screen.findByRole('button', { name }, { timeout: 5000 });
const closedDialog = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

/** Segura uma das buscas até `release()`, para ver o diálogo enquanto prepara. */
function hold() {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  server.use(http.get(wsUrl(`/cycles/${current}/summary`), () => released.then(() => undefined)));
  return () => release();
}

function waitingItem(id: string, cycle_id: string): OutboxItem {
  return {
    id,
    user_id: SEED.user,
    workspace_id: SEED_WS,
    body: {
      id,
      type: 'expense',
      description: 'Feira',
      amount_cents: 1000,
      occurred_on: '2026-12-27',
      cycle_id,
    },
    created_at: 1,
    status: 'waiting',
    error: null,
    edited: false,
  };
}

describe('PDF do ciclo (FE-179)', () => {
  it.each([
    [closed, 'closed', 'Fechado', 'O PDF sai com os valores finais do ciclo.'],
    [current, 'current', 'Atual', /ainda está em andamento.*marcado como parcial/],
    [planned, 'planned', 'Planejado', /é uma previsão.*marcado como planejado/],
    [closed, 'reopened', 'Reaberto', /foi reaberto.*marcado como parcial/],
  ] as const)('%s, %s: o texto, o selo e o arquivo dizem a mesma coisa', async (...args) => {
    const [id, kind, badge, text] = args;
    if (kind === 'reopened') db.cycles.find((c) => c.id === id)!.status = 'planned';
    const { user, dialog } = await open(id, kind);
    expect(within(dialog).getByText(text)).toBeVisible();
    expect(within(dialog).getByText(badge)).toBeVisible();
    expect(within(dialog).getByText('Folha A4, em retrato, com margem para furar.')).toBeVisible();
    await user.click(await button('Baixar PDF'));
    expect(vi.mocked(drawCycle).mock.lastCall![0].badge).toBe(kind);
    expect(vi.mocked(saveFile).mock.calls[0]![1]).toMatch(
      new RegExp(`-${badge.toLowerCase()}-\\d{4}-\\d{2}-\\d{2}\\.pdf$`),
    );
  });

  it('prepara ao abrir, com o foco no botão, e baixa um arquivo só', async () => {
    seedFullCycle();
    const release = hold();
    const { user, dialog } = await open();
    const action = within(dialog).getByRole('button', { name: 'Preparando o PDF…' });
    await waitFor(() => expect(action).toHaveFocus());
    expect(within(dialog).getByRole('status')).toHaveTextContent('Preparando o PDF…');
    await user.click(action);
    expect(saveFile).not.toHaveBeenCalled();

    release();
    expect(await button('Baixar PDF')).toBe(action);
    expect(action).toHaveFocus();
    expect(within(dialog).getByRole('status')).toHaveTextContent('O PDF está pronto.');
    expect(await axe(dialog)).toHaveNoViolations();
    await user.dblClick(action);
    expect(saveFile).toHaveBeenCalledOnce();
    const [blob, name] = vi.mocked(saveFile).mock.calls[0]!;
    expect(blob.type).toBe('application/pdf');
    expect(blob.size).toBeGreaterThan(5000);
    expect(name).toMatch(/^ciclo-dez-26-jan-27-atual-/);
    await closedDialog();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Abrir' })).toHaveFocus());
  });

  it('abrir de novo prepara outro arquivo', async () => {
    const { user } = await open();
    await button('Baixar PDF');
    await user.keyboard('{Escape}');
    await closedDialog();
    const release = hold();
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    expect(await button('Preparando o PDF…')).toBeVisible();
    release();
    await button('Baixar PDF');
    expect(drawCycle).toHaveBeenCalledTimes(2);
  });

  it('o selo do PDF vale mais que o da tela', async () => {
    const { dialog } = await open(closed, 'current');
    await button('Baixar PDF');
    expect(within(dialog).getByText('Fechado')).toBeVisible();
    expect(within(dialog).getByText('O PDF sai com os valores finais do ciclo.')).toBeVisible();
  });

  it('no celular compartilha; fechar a folha mantém o diálogo aberto', async () => {
    const share = mockSharing();
    share.mockRejectedValueOnce(new DOMException('', 'AbortError'));
    const { user, dialog } = await open();
    const action = await button('Compartilhar PDF');
    await user.click(action);
    await waitFor(() => expect(share).toHaveBeenCalledOnce());
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(dialog).toBeVisible();
    await user.click(action);
    await closedDialog();
    expect(share).toHaveBeenCalledTimes(2);
    expect(share.mock.calls[1]![0].files![0]).toBe(share.mock.calls[0]![0].files![0]);
    expect(saveFile).not.toHaveBeenCalled();
  });

  it.each([
    ['NotAllowedError', /Toque de novo no botão/],
    ['DataError', 'Não foi possível gerar o PDF.'],
  ])('se o aparelho recusa a folha (%s), diz e deixa tocar de novo', async (error, text) => {
    const share = mockSharing();
    share.mockRejectedValueOnce(new DOMException('', error));
    const { user } = await open();
    await user.click(await button('Compartilhar PDF'));
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    await user.click(await button('Compartilhar PDF'));
    await closedDialog();
  });

  it('com erro, diz o motivo e tenta de novo', async () => {
    errorOnce('GET', `/cycles/${current}/summary`, 403, 'FORBIDDEN');
    const { user } = await open();
    const retry = await button('Tentar de novo');
    expect(screen.getByRole('alert')).toHaveTextContent(/^Não foi possível gerar o PDF\. ./);
    await user.click(retry);
    await button('Baixar PDF');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sem conexão, diz que precisa dela', async () => {
    server.use(http.get(wsUrl(`/cycles/${current}/summary`), () => HttpResponse.error()));
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await open();
    await button('Tentar de novo');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Sem conexão. O PDF precisa buscar os dados atualizados.',
    );
  });

  it('fechar no meio cancela as buscas e não desenha nada', async () => {
    const signals: AbortSignal[] = [];
    server.use(
      http.get(wsUrl(`/cycles/${current}/summary`), async ({ request }) => {
        signals.push(request.signal);
        await delay('infinite');
      }),
    );
    const { user } = await open();
    await waitFor(() => expect(signals).toHaveLength(1));
    await user.keyboard('{Escape}');
    await closedDialog();
    expect(signals[0]!.aborted).toBe(true);
    expect(drawCycle).not.toHaveBeenCalled();
  });

  it('avisa do que espera envio neste ciclo e refaz o PDF quando ele é enviado', async () => {
    await put(waitingItem('a', current));
    await put(waitingItem('b', current));
    await put(waitingItem('c', planned));
    await open();
    expect(
      await screen.findByText('2 lançamentos ainda não foram enviados e não entram no PDF.'),
    ).toBeVisible();
    await button('Baixar PDF');
    const release = hold();
    await act(async () => void (await discard('a')));
    expect(
      screen.getByText('1 lançamento ainda não foi enviado e não entra no PDF.'),
    ).toBeVisible();
    expect(await button('Preparando o PDF…')).toBeVisible();
    release();
    await button('Baixar PDF');
    expect(drawCycle).toHaveBeenCalledTimes(2);
  });
});

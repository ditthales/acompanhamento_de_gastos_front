import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { saveFile } from '@/lib/save-file';
import { errorOnce } from '@/test/errors';
import { SEED } from '@/test/seed';
import { createChannelHub } from '@/test/session';
import { mockSharing, unmockSharing } from '@/test/sharing';
import type { StatementDocument } from '../statement-pdf/document';
import { drawStatement } from '../statement-pdf/render';

vi.mock('@/lib/save-file', () => ({ saveFile: vi.fn() }));
// Desenha de verdade; o espião só mostra o que foi desenhado.
vi.mock('../statement-pdf/render', { spy: true });

let store: SessionStore;
afterEach(() => {
  store.stop();
  unmockSharing();
  vi.clearAllMocks();
  notifications.clean();
});

const { partner } = SEED.people;
const plain = (text: string | null) => text?.replace(/\s+/g, ' ');
const drawn = (): StatementDocument => vi.mocked(drawStatement).mock.calls.at(-1)![0];

async function open(search = '') {
  window.history.replaceState(null, '', `/pessoas/${partner}${search}`);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const view = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  await screen.findByRole('heading', { level: 1, name: 'Parceira' });
  return { user, ...view };
}

describe('Extrato em PDF (FE-137)', () => {
  it('no computador, baixa o extrato com os ciclos e o total da tela', async () => {
    const { user, container } = await open();
    await user.click(await screen.findByRole('button', { name: 'Baixar PDF' }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledOnce());
    const [blob, name] = vi.mocked(saveFile).mock.calls[0]!;
    expect(blob.type).toBe('application/pdf');
    expect(blob.size).toBeGreaterThan(5000);
    expect(name).toMatch(/^extrato-parceira-\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(drawn().greeting).toBe('Oi, Parceira!');
    expect(drawn().balance!.note).toBe('De Parceira para Ana');
    expect(plain(drawn().balance!.amount)).toBe('R$ 682,10');
    expect(drawn().cycles.map((c) => c.label)).toEqual(['dez-26-jan-27', 'nov-dez-26']);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('dentro de um ciclo, o PDF é só dele', async () => {
    const { user } = await open(`?ciclo=${SEED.cycles.closed}`);
    await user.click(await screen.findByRole('button', { name: 'Baixar PDF deste ciclo' }));
    await waitFor(() => expect(saveFile).toHaveBeenCalledOnce());
    expect(vi.mocked(saveFile).mock.calls[0]![1]).toMatch(/^extrato-parceira-nov-dez-26-/);
    expect(plain(drawn().balance!.amount)).toBe('R$ 586,10');
    expect(drawn().cycles).toHaveLength(1);
  });

  it('no celular, abre a folha de compartilhar; fechar a folha não mostra erro', async () => {
    const share = mockSharing();
    share.mockRejectedValueOnce(new DOMException('', 'AbortError'));
    const { user } = await open();
    const button = await screen.findByRole('button', { name: 'Compartilhar PDF' });
    await user.click(button);
    await waitFor(() => expect(share).toHaveBeenCalledOnce());
    expect(share.mock.calls[0]![0].files![0]!.name).toMatch(/^extrato-parceira-.*\.pdf$/);
    await waitFor(() => expect(button).toBeEnabled());
    expect(screen.queryByText(/Não foi possível/)).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(saveFile).not.toHaveBeenCalled();
  });

  it('se o navegador recusa a folha, um novo toque manda o mesmo arquivo', async () => {
    const share = mockSharing();
    share.mockRejectedValueOnce(new DOMException('', 'NotAllowedError'));
    const { user } = await open();
    await user.click(await screen.findByRole('button', { name: 'Compartilhar PDF' }));
    const dialog = await screen.findByRole('dialog', { name: 'O PDF está pronto' });
    expect(await axe(dialog)).toHaveNoViolations();
    await user.click(within(dialog).getByRole('button', { name: 'Compartilhar' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'O PDF está pronto' })).not.toBeInTheDocument(),
    );
    expect(share).toHaveBeenCalledTimes(2);
    expect(share.mock.calls[1]![0].files![0]).toBe(share.mock.calls[0]![0].files![0]);
  });

  it('com erro ao buscar um ciclo, avisa e não entrega nada', async () => {
    const { user } = await open();
    const button = await screen.findByRole('button', { name: 'Baixar PDF' });
    errorOnce('GET', `/people/${partner}/balances`, 403, 'FORBIDDEN');
    await user.click(button);
    expect(await screen.findByText(/Não foi possível gerar o PDF\./)).toBeVisible();
    expect(saveFile).not.toHaveBeenCalled();
  });
});

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { addDays, formatDate, todayIn } from '@/lib/dates';
import { writePreference } from '@/lib/storage';
import { db } from '@/test/db';
import { apiUrl, errorResponse } from '@/test/handlers';
import { SEED, SEED_PASSWORD, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub, userQueries } from '@/test/session';
import { mockSharing, unmockSharing } from '@/test/sharing';

const EXPORT_URL = apiUrl(`/v1/workspaces/${SEED_WS}/export`);

let store: SessionStore;
/** O que o navegador recebeu para salvar. */
let files: { name: string; blob: Blob }[];

beforeEach(() => {
  files = [];
  let last: Blob;
  URL.createObjectURL = vi.fn((blob: Blob) => {
    last = blob;
    return 'blob:teste';
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    files.push({ name: this.download, blob: last });
  });
});
afterEach(() => {
  store.stop();
  localStorage.clear();
  vi.restoreAllMocks();
});

async function openSettings() {
  window.history.replaceState(null, '', '/configuracoes');
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient = createQueryClient();
  const user = userEvent.setup();
  const view = render(<App sessionStore={store} queryClient={queryClient} />);
  await screen.findByRole('form', { name: 'Perfil' });
  return { user, hub, queryClient, ...view };
}

const setRole = (role: 'editor' | 'owner') => {
  db.members.find((m) => m.user_id === SEED.user && m.workspace_id === SEED_WS)!.role = role;
};

describe('Seus dados (FE-114)', () => {
  it.each([
    ['Planilha (CSV)', 'gastos-casa-2026-12-22.csv', 'text/csv', 'Data;Descrição;Valor'],
    ['Tudo (JSON)', 'gastos-casa-2026-12-22.json', 'application/json', '{"schema_version":1}'],
  ])('%s: baixa com o nome do servidor', async (label, name, type, content) => {
    const { user } = await openSettings();
    await user.click(await screen.findByRole('button', { name: label }));
    expect(await screen.findByText(`Pronto: ${name}`)).toBeVisible();
    expect(files).toHaveLength(1);
    expect(files[0]!.name).toBe(name);
    expect(files[0]!.blob.type).toContain(type);
    expect(await files[0]!.blob.text()).toContain(content);
  });

  describe('no celular (FE-151)', () => {
    afterEach(unmockSharing);

    it('abre a folha de compartilhar com o arquivo, sem download', async () => {
      const share = mockSharing();
      const { user } = await openSettings();
      await user.click(await screen.findByRole('button', { name: 'Planilha (CSV)' }));
      expect(await screen.findByText('Pronto: gastos-casa-2026-12-22.csv')).toBeVisible();
      const [file] = share.mock.calls[0]![0].files!;
      expect(file!.name).toBe('gastos-casa-2026-12-22.csv');
      expect(await file!.text()).toContain('Data;Descrição;Valor');
      expect(files).toHaveLength(0);
    });

    it('se o navegador pede outro toque, um segundo botão entrega sem baixar de novo', async () => {
      const share = mockSharing();
      share.mockRejectedValueOnce(new DOMException('', 'NotAllowedError'));
      const { user, container } = await openSettings();
      let downloads = 0;
      server.events.on('request:start', ({ request }) => {
        if (request.url.startsWith(EXPORT_URL)) downloads += 1;
      });
      await user.click(await screen.findByRole('button', { name: 'Tudo (JSON)' }));
      const send = await screen.findByRole('button', { name: 'Salvar ou enviar' });
      expect(screen.getByText(/gastos-casa-2026-12-22\.json está pronto/)).toBeVisible();
      expect(await axe(container)).toHaveNoViolations();
      await user.click(send);
      expect(await screen.findByText('Pronto: gastos-casa-2026-12-22.json')).toBeVisible();
      expect(send).not.toBeInTheDocument();
      expect(share).toHaveBeenCalledTimes(2);
      expect(downloads).toBe(1);
      server.events.removeAllListeners();
    });
  });

  it('conexão cortada no meio: avisa e não salva o pedaço', async () => {
    const { user, container } = await openSettings();
    server.use(
      http.get(EXPORT_URL, () => {
        const stream = new ReadableStream<Uint8Array>({
          start: (controller) => controller.enqueue(new TextEncoder().encode('Data;Valor')),
          pull: (controller) => controller.error(new TypeError('cortada')),
        });
        return new HttpResponse(stream, { headers: { 'Content-Type': 'text/csv' } });
      }),
    );
    await user.click(await screen.findByRole('button', { name: 'Planilha (CSV)' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('O download não terminou');
    expect(files).toHaveLength(0);
    expect(await axe(container)).toHaveNoViolations();

    server.resetHandlers();
    await user.click(screen.getByRole('button', { name: 'Planilha (CSV)' }));
    expect(await screen.findByText(/^Pronto:/)).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('429: diz o limite e quando volta', async () => {
    const { user } = await openSettings();
    server.use(
      http.get(EXPORT_URL, () => {
        const res = errorResponse(429, 'RATE_LIMITED');
        res.headers.set('Retry-After', '1800');
        return res;
      }),
    );
    await user.click(await screen.findByRole('button', { name: 'Tudo (JSON)' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /O limite é de 5 downloads por hora\.\s*Tente de novo em (30:00|29:5\d)\./,
    );
    expect(screen.getByRole('button', { name: 'Tudo (JSON)' })).toBeDisabled();
  });

  it('só o dono vê', async () => {
    setRole('editor');
    await openSettings();
    expect(await screen.findByRole('heading', { name: 'Excluir a conta' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Seus dados' })).not.toBeInTheDocument();
  });
});

describe('Excluir a conta (FE-114)', () => {
  async function openDialog() {
    const utils = await openSettings();
    await utils.user.click(await screen.findByRole('button', { name: 'Excluir minha conta' }));
    const dialog = await screen.findByRole('dialog', { name: 'Excluir a conta?' });
    const submit = async (password: string) => {
      const field = within(dialog).getByLabelText(/^Sua senha/, { selector: 'input' });
      await utils.user.clear(field);
      if (password) await utils.user.type(field, password);
      await utils.user.click(within(dialog).getByRole('button', { name: 'Excluir minha conta' }));
    };
    return { ...utils, dialog, submit };
  }

  it('senha certa: despede com o prazo, limpa tudo e voltar não mostra dados', async () => {
    const { dialog, submit, hub, queryClient } = await openDialog();
    writePreference('split-by-category', { x: 'y' });
    // Oferece os dados antes.
    expect(within(dialog).getByRole('button', { name: 'Planilha (CSV)' })).toBeVisible();
    await submit(SEED_PASSWORD);

    expect(await screen.findByRole('heading', { name: 'Conta excluída' })).toBeVisible();
    const until = formatDate(addDays(todayIn('America/Sao_Paulo'), 30));
    expect(screen.getByText(new RegExp(`apagados de vez depois de ${until}`))).toBeVisible();
    await waitFor(() => expect(store.getState().status).toBe('anonymous'));
    expect(store.getAccessToken()).toBeNull();
    expect(userQueries(queryClient)).toHaveLength(0);
    expect(window.location.pathname).toBe('/conta-excluida');
    // Só fica anotado que nenhuma conta está escolhida.
    expect({ ...localStorage }).toEqual({ 'gastos:account': '""' });
    expect(hub.sent).toContainEqual({ type: 'logout', account: SEED.user });
    expect(db.users.some((u) => u.id === SEED.user)).toBe(false);

    window.history.pushState(null, '', '/configuracoes');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeVisible();
  });

  it('senha errada: não exclui e não fecha o diálogo', async () => {
    const { dialog, submit } = await openDialog();
    expect(await axe(dialog)).toHaveNoViolations();
    await submit('');
    expect(await within(dialog).findByText('Campo obrigatório.')).toBeVisible();
    await submit('senha-errada-mesmo');
    expect(await within(dialog).findByText('Senha incorreta.')).toBeVisible();
    expect(dialog).toBeVisible();
    expect(db.users.some((u) => u.id === SEED.user)).toBe(true);
    expect(store.getState().status).toBe('authenticated');
  });

  it('LAST_OWNER: diz qual espaço precisa de outro dono', async () => {
    const { dialog, submit } = await openDialog();
    server.use(
      http.delete(apiUrl('/v1/me'), () =>
        errorResponse(409, 'LAST_OWNER', [
          { issue: 'last_owner', workspace_id: SEED_WS, name: 'Casa' },
        ]),
      ),
    );
    await submit(SEED_PASSWORD);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Outras pessoas usam um espaço em que só você é dono: Casa.',
    );
    expect(store.getState().status).toBe('authenticated');
  });

  it('429: segura o botão até poder tentar de novo', async () => {
    const { dialog, submit } = await openDialog();
    server.use(
      http.delete(apiUrl('/v1/me'), () => {
        const res = errorResponse(429, 'RATE_LIMITED');
        res.headers.set('Retry-After', '900');
        return res;
      }),
    );
    await submit(SEED_PASSWORD);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/Tente de novo em 1[45]:/);
    expect(within(dialog).getByRole('button', { name: 'Excluir minha conta' })).toBeDisabled();
  });
});

it('voltar a /conta-excluida com outra conta aberta não a derruba', async () => {
  window.history.replaceState(
    { usr: { until: '2027-01-22', userId: 'conta-antiga' }, key: 'k', idx: 0 },
    '',
    '/conta-excluida',
  );
  store = createSessionStore({ createChannel: () => createChannelHub().channel() });
  render(<App sessionStore={store} />);
  expect(await screen.findByRole('heading', { name: 'Conta excluída' })).toBeVisible();
  await waitFor(() => expect(store.getState().status).toBe('authenticated'));
});

it('/conta-excluida sem ter excluído nada vai para o início', async () => {
  window.history.replaceState(null, '', '/conta-excluida');
  store = createSessionStore({ createChannel: () => createChannelHub().channel() });
  render(<App sessionStore={store} />);
  await waitFor(() => expect(window.location.pathname).toMatch(/^\/ciclos/));
});

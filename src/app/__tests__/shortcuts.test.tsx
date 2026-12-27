import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { matchRoutes } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { createQueryClient } from '@/api/query-client';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { SEED, SEED_PASSWORD, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';
import manifest from '../../../public/manifest.webmanifest?raw';
import { App } from '../App';
import { routes } from '../routes';

const OPEN = `/ciclos/${SEED.cycles.open}`;
let store: SessionStore | undefined;
afterEach(() => store?.stop());

function openApp(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  render(<App sessionStore={store} queryClient={createQueryClient()} />);
  return userEvent.setup();
}
const dialog = () => screen.findByRole('dialog', { name: 'Novo lançamento' });
const share = (text: string) => `/compartilhar?title=&text=${encodeURIComponent(text)}&url=`;
const TEXT = 'Compra aprovada: R$ 45,90 em PADARIA DO ZÉ';

async function expectFilled() {
  const form = await dialog();
  expect(within(form).getByRole('textbox', { name: /Descrição/ })).toHaveValue(
    'Compra aprovada: em PADARIA DO ZÉ',
  );
  expect(within(form).getByRole('textbox', { name: /Valor/ })).toHaveValue('45,90');
  return form;
}

describe('Atalhos do ícone (FE-155)', () => {
  const parsed = JSON.parse(manifest) as { shortcuts: { name: string; url: string }[] };

  it('todos levam a uma tela que existe', () => {
    expect(parsed.shortcuts.map((s) => s.name)).toEqual([
      'Novo lançamento',
      'Lançamentos do ciclo',
      'Pessoas',
      'Buscar',
    ]);
    for (const { url } of parsed.shortcuts) {
      expect(matchRoutes(routes, url)?.at(-1)?.route.path).not.toBe('*');
    }
  });

  it('"Novo lançamento" abre o formulário no ciclo atual', async () => {
    openApp(parsed.shortcuts[0]!.url);
    await dialog();
    expect(window.location.pathname).toBe(OPEN);
  });

  it('"Lançamentos do ciclo" abre a lista do ciclo atual', async () => {
    openApp(parsed.shortcuts[1]!.url);
    await waitFor(() => expect(window.location.pathname).toBe(`${OPEN}/lancamentos`));
  });

  it('sem ciclo aberto, vale o caminho de sempre: a lista de ciclos', async () => {
    db.cycles.find((c) => c.id === SEED.cycles.open)!.status = 'closed';
    openApp(parsed.shortcuts[1]!.url);
    await waitFor(() => expect(window.location.pathname).toBe('/ciclos'));
  });
});

describe('Compartilhar com o app (FE-155)', () => {
  it('preenche, tira o texto do endereço e só manda ao servidor quando a pessoa salva', async () => {
    const urls: string[] = [];
    server.events.on(
      'request:start',
      ({ request }) => void urls.push(decodeURIComponent(request.url)),
    );
    const before = db.transactions.length;
    const user = openApp(share(TEXT));
    const form = await expectFilled();
    expect(window.location.search).toBe('?dialog=lancamento');
    expect(db.transactions).toHaveLength(before);
    expect(urls.join()).not.toContain('PADARIA');

    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(db.transactions).toHaveLength(before + 1));
    expect(db.transactions.find((t) => t.description.includes('PADARIA'))).toMatchObject({
      amount_cents: 4590,
      workspace_id: SEED_WS,
    });
    // O próximo lançamento não herda o texto.
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(JSON.stringify(window.history.state)).not.toContain('PADARIA');
    server.events.removeAllListeners();
  });

  it('com dois valores, o texto inteiro fica à vista nas notas', async () => {
    const text = 'Compra de R$ 10,00. Limite: R$ 900,00';
    openApp(share(text));
    const form = await dialog();
    expect(within(form).getByRole('textbox', { name: /Valor/ })).toHaveValue('10,00');
    expect(await within(form).findByRole('textbox', { name: /Notas/ })).toHaveValue(text);
  });

  it('deslogado, entra e cai no lançamento com o texto', async () => {
    db.auth.signedIn = false;
    const user = openApp(share(TEXT));
    await user.type(await screen.findByRole('textbox', { name: /E-mail/ }), 'ana@exemplo.com');
    await user.type(screen.getByLabelText(/^Senha/, { selector: 'input' }), SEED_PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    await expectFilled();
    expect(window.location.href).not.toContain('PADARIA');
  });
});

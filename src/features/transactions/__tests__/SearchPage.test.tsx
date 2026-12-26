import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { makeTransaction, mockId } from '@/test/factories';
import { SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

/** A pausa de 300 ms e a consulta passam do segundo padrão numa máquina carregada. */
const SLOW = { timeout: 4000 };

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
});

const add = (overrides: Parameters<typeof makeTransaction>[0]) =>
  db.transactions.push({ ...makeTransaction(overrides), workspace_id: SEED_WS });

beforeEach(() => {
  add({ id: mockId('transaction', 50), description: 'Café da manhã', amount_cents: 1800 });
  add({
    id: mockId('transaction', 51),
    cycle_id: SEED.cycles.closed,
    description: 'cafeteira',
    amount_cents: 24000,
    occurred_on: '2026-11-10',
  });
});

function renderApp(path: string) {
  window.history.replaceState(null, '', path);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  return { user, ...render(<App sessionStore={store} queryClient={createQueryClient()} />) };
}

const field = () => screen.findByRole('searchbox', { name: 'Buscar em todos os ciclos' });
const summary = () => screen.getByRole('status', { name: 'Total da busca' });
const url = () => new URLSearchParams(window.location.search);

/** As buscas com texto que chegaram ao servidor. */
function spySearches() {
  const searches: URLSearchParams[] = [];
  server.events.on('request:start', ({ request }) => {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname.endsWith('/transactions') && searchParams.has('q')) searches.push(searchParams);
  });
  return searches;
}

describe('Busca em todo o histórico (FE-120)', () => {
  it('digitar rápido faz uma chamada só, e menos de 2 letras não chama', async () => {
    const searches = spySearches();
    const { user } = renderApp('/busca');
    const input = await field();
    expect(input).toHaveFocus();
    await user.type(input, 'c');
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(searches).toHaveLength(0);
    expect(screen.getByRole('heading', { name: 'O que você quer achar?' })).toBeInTheDocument();

    await user.type(input, 'afe');
    await screen.findByRole('region', { name: 'Resultados de dez-26-jan-27' }, SLOW);
    expect(searches.map((s) => s.get('q'))).toEqual(['cafe']);
    expect(searches[0]!.has('cycle_id')).toBe(false);
    expect(url().get('q')).toBe('cafe');
  }, 15_000);

  it('o link reabre a busca: "cafe" acha "Café" em todos os ciclos, com destaque e totais', async () => {
    const { container } = renderApp('/busca?q=cafe');
    const current = await screen.findByRole('region', { name: 'Resultados de dez-26-jan-27' });
    const old = screen.getByRole('region', { name: 'Resultados de nov-dez-26' });
    expect(await field()).toHaveValue('cafe');
    // Do mais novo para o mais antigo.
    expect(current.compareDocumentPosition(old)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(within(current).getByText('Café').tagName).toBe('MARK');
    expect(within(old).getByText('cafe').tagName).toBe('MARK');
    expect(within(old).getByText('Fechado')).toBeInTheDocument();
    expect(summary()).toHaveTextContent('2 lançamentosR$ 258,00');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('receita e despesa ficam separadas no total', async () => {
    add({ description: 'Café vendido', type: 'income', amount_cents: 5000 });
    renderApp('/busca?q=cafe');
    await screen.findByText('3 lançamentos');
    expect(summary()).toHaveTextContent('Entrou R$ 50,00');
    expect(summary()).toHaveTextContent('Saiu R$ 258,00');
  });

  it('resposta antiga que chega depois não troca a nova', async () => {
    server.use(
      http.get('*/transactions', async ({ request }) => {
        if (new URL(request.url).searchParams.get('q') === 'cafe') await delay(900);
        return undefined;
      }),
    );
    const { user } = renderApp('/busca?q=cafe');
    const input = await field();
    await user.clear(input);
    await user.type(input, 'mercado');
    expect(
      (await screen.findAllByText('Mercado', { selector: 'mark' }, SLOW)).length,
    ).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(screen.getAllByText('Mercado', { selector: 'mark' }).length).toBeGreaterThan(0);
    expect(screen.queryByText('teira')).not.toBeInTheDocument();
  }, 15_000);

  it('sem resultado diz o que tentar, e tirar os filtros mantém o texto', async () => {
    const { user } = renderApp('/busca?q=cafe&type=income');
    expect(
      await screen.findByRole('heading', { name: 'Nada encontrado para "cafe"' }),
    ).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Limpar filtros' }).at(-1)!);
    expect(await screen.findByText('2 lançamentos')).toBeInTheDocument();
    expect(url().get('q')).toBe('cafe');
    expect(url().has('type')).toBe(false);
  });

  it('período filtra pela data, e o fim antes do início avisa sem consultar', async () => {
    const searches = spySearches();
    renderApp('/busca?q=cafe&from=2026-11-01&to=2026-11-30');
    expect(await screen.findByText('1 lançamento')).toBeInTheDocument();
    expect(searches.at(-1)?.get('from')).toBe('2026-11-01');
    expect(searches.at(-1)?.get('to')).toBe('2026-11-30');
  });

  it('período invertido mostra o erro e não consulta', async () => {
    const searches = spySearches();
    renderApp('/busca?q=cafe&from=2026-12-01&to=2026-11-01');
    expect(await screen.findByText('O fim vem antes do início.')).toBeInTheDocument();
    expect(searches).toHaveLength(0);
  });

  it('carregar mais traz a página seguinte sem repetir', async () => {
    for (let n = 0; n < 55; n += 1) add({ description: `Pedágio ${n}`, amount_cents: 1000 });
    const searches = spySearches();
    const { user } = renderApp('/busca?q=pedagio');
    expect(await screen.findByText('55 lançamentos')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Pedágio/ })).toHaveLength(50);
    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));
    await waitFor(() => expect(screen.getAllByRole('link', { name: /Pedágio/ })).toHaveLength(55));
    expect(searches.at(-1)?.get('cursor')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).not.toBeInTheDocument();
  });

  it('erro mostra a mensagem e deixa tentar de novo', async () => {
    server.use(
      http.get('*/transactions', () =>
        HttpResponse.json(
          { error: { code: 'VALIDATION_ERROR', message: '', details: [], request_id: 'r' } },
          { status: 400 },
        ),
      ),
    );
    const { user } = renderApp('/busca?q=cafe');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os lançamentos.',
    );
    server.resetHandlers();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('2 lançamentos')).toBeInTheDocument();
  });

  it('ciclo fechado abre só para consulta, e fechar volta à busca', async () => {
    const { user } = renderApp('/busca?q=cafe');
    await user.click(await screen.findByRole('link', { name: /cafeteira/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Lançamento' });
    expect(
      await within(dialog).findByText(/nov-dez-26 está fechado.*só para consulta/),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'Descrição' })).toBeDisabled();
    expect(within(dialog).queryByRole('button', { name: 'Salvar' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Excluir' })).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(window.location.search).toBe('?q=cafe');
    expect(screen.getByText('2 lançamentos')).toBeInTheDocument();
  });

  it('reabrir o ciclo ali mesmo libera a edição', async () => {
    const { user } = renderApp(`/busca?q=cafe&dialog=editar&id=${mockId('transaction', 51)}`);
    const dialog = await screen.findByRole('dialog', { name: 'Lançamento' });
    await user.click(await within(dialog).findByRole('button', { name: 'Reabrir nov-dez-26' }));
    expect(await within(dialog).findByRole('button', { name: 'Salvar' })).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'Descrição' })).toBeEnabled();
  });

  it('os atalhos abrem a busca, mas não dentro de um campo nem com diálogo aberto', async () => {
    const { user } = renderApp('/pessoas');
    await screen.findByRole('heading', { level: 1, name: 'Pessoas' });
    const search = screen.getAllByRole('searchbox')[0]!;
    await user.type(search, 'a/');
    await user.keyboard('{Control>}k{/Control}');
    expect(search).toHaveValue('a/');
    expect(window.location.pathname).toBe('/pessoas');

    await user.click(document.body);
    await user.keyboard('/');
    const input = await field();
    expect(window.location.pathname).toBe('/busca');
    expect(input).toHaveValue('');

    input.blur();
    await user.keyboard('{Control>}k{/Control}');
    expect(input).toHaveFocus();
  });

  it('o botão do cabeçalho abre a busca', async () => {
    const { user } = renderApp('/pessoas');
    await screen.findByRole('heading', { level: 1, name: 'Pessoas' });
    await user.click(screen.getAllByRole('button', { name: /^Buscar no histórico/ })[0]!);
    expect(await field()).toHaveFocus();
  });
});

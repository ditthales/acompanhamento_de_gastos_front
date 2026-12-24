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
import { errorOnce } from '@/test/errors';
import { mockId } from '@/test/factories';
import { mockMe, SEED, SEED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

const cat = (n: number) => mockId('category', n);

let store: SessionStore;
afterEach(() => {
  store.stop();
  server.events.removeAllListeners();
  vi.restoreAllMocks();
  notifications.clean();
  notifications.cleanQueue();
});

async function renderCategories() {
  window.history.replaceState(null, '', '/cadastros/categorias');
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const queryClient: QueryClient = createQueryClient();
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={queryClient} />);
  await screen.findByRole('heading', { name: 'Categorias', level: 1 });
  await screen.findByRole('list', { name: 'Categorias' });
  return { user, queryClient, ...utils };
}

/** Grava método, caminho e corpo das escritas em categorias, e deixa os mocks responderem. */
function spyWrites() {
  const calls: { method: string; path: string; body: unknown }[] = [];
  server.events.on('request:start', ({ request }) => {
    const path = new URL(request.url).pathname;
    if (request.method === 'GET' || !path.includes('/categories')) return;
    const entry = { method: request.method, path, body: undefined as unknown };
    calls.push(entry);
    void request
      .clone()
      .text()
      .then((text) => (entry.body = text ? (JSON.parse(text) as unknown) : undefined));
  });
  return calls;
}

/** Item de primeiro nível (categoria principal, com as filhas) que contém o nome. */
const branch = (name: string) =>
  within(screen.getByRole('list', { name: 'Categorias' }))
    .getAllByRole('listitem')
    .find((li) => within(li).queryAllByText(name).length > 0)!;

async function openNewForm(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Nova categoria' }));
  return screen.findByRole('form', { name: 'Nova categoria' });
}

const parentOptionsOf = (form: HTMLElement) =>
  within(within(form).getByLabelText(/^Categoria-pai/))
    .getAllByRole('option')
    .map((o) => o.textContent);

describe('Categorias (FE-021)', () => {
  it('árvore renderiza as filhas abaixo do pai, sem violações de acessibilidade', async () => {
    const { container } = await renderCategories();
    const transport = branch('Transporte');
    expect(within(transport).getByText('T')).toBeVisible();
    expect(within(transport).getByText('2 subcategorias')).toBeVisible();
    const children = within(transport).getByRole('list', { name: 'Subcategorias de Transporte' });
    expect(
      within(children)
        .getAllByRole('listitem')
        .map((li) => within(li).getByText(/^(Gasolina|Uber)$/).textContent),
    ).toEqual(['Gasolina', 'Uber']);
    expect(within(children).getByText('TG')).toBeVisible();
    // Gasolina e Uber não aparecem de novo no primeiro nível.
    expect(screen.getAllByText('Gasolina')).toHaveLength(1);
    expect(within(branch('Salário')).getByText('Receita')).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('código digitado em minúsculas aparece em maiúsculas, na prévia e no POST', async () => {
    const calls = spyWrites();
    const { user, queryClient } = await renderCategories();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const form = await openNewForm(user);
    await user.type(within(form).getByLabelText(/^Nome/), 'Pet');
    const code = within(form).getByLabelText(/^Código/);
    await user.type(code, 'lk');
    expect(code).toHaveValue('LK');
    const preview = within(form).getByTestId('category-preview');
    expect(preview).toHaveTextContent('LK');
    expect(preview).toHaveTextContent('Pet');

    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Pet criada.')).toBeVisible();
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({
      method: 'POST',
      body: { name: 'Pet', code: 'LK', scope: 'expense', parent_id: null, color: null },
    });
    await waitFor(() => expect(within(branch('Pet')).getByText('LK')).toBeVisible());
    // Invalida categorias e, em todos os ciclos, os gráficos e o que depende dos orçamentos.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: keys.categories(SEED_WS) });
    const predicate = invalidate.mock.calls
      .map(([filters]) => filters?.predicate)
      .find((p) => p !== undefined)!;
    const totals = keys.categoryTotals(SEED_WS, 'c1', {});
    expect(predicate({ queryKey: totals } as never)).toBe(true);
    expect(predicate({ queryKey: keys.summary(SEED_WS, 'c1') } as never)).toBe(true);
    expect(predicate({ queryKey: keys.statements(SEED_WS, 'c1') } as never)).toBe(false);
  });

  it('DUPLICATE_CODE marca o campo Código', async () => {
    const { user } = await renderCategories();
    const form = await openNewForm(user);
    await user.type(within(form).getByLabelText(/^Nome/), 'Mercadinho');
    await user.type(within(form).getByLabelText(/^Código/), 'mc');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    const code = within(form).getByLabelText(/^Código/);
    await waitFor(() => expect(code).toHaveAttribute('aria-invalid', 'true'));
    expect(within(form).getByText('Já existe uma categoria ativa com esse código.')).toBeVisible();
  });

  it('seletor de pai não lista subcategorias nem a própria categoria', async () => {
    const { user } = await renderCategories();
    let form = await openNewForm(user);
    const options = parentOptionsOf(form);
    expect(options).toContain('Transporte (T)');
    expect(options).toContain('Mercado (MC)');
    expect(options.some((o) => /Gasolina|Uber/.test(o ?? ''))).toBe(false);
    await user.click(within(form).getByRole('button', { name: 'Cancelar' }));

    await user.click(screen.getByRole('button', { name: 'Editar Mercado' }));
    form = await screen.findByRole('form', { name: 'Editar Mercado' });
    expect(parentOptionsOf(form)).not.toContain('Mercado (MC)');
    expect(parentOptionsOf(form)).toContain('Casa (CA)');
    await user.click(within(form).getByRole('button', { name: 'Cancelar' }));

    // Quem tem subcategorias não pode virar subcategoria: o campo fica desabilitado.
    await user.click(screen.getByRole('button', { name: 'Editar Transporte' }));
    form = await screen.findByRole('form', { name: 'Editar Transporte' });
    expect(within(form).getByLabelText(/^Categoria-pai/)).toBeDisabled();
    expect(within(form).getByText(/tem subcategorias, então não pode virar/)).toBeVisible();
  });

  it('subcategoria herda a cor do pai; desligar "Usar a cor de" manda a cor própria', async () => {
    const calls = spyWrites();
    const { user } = await renderCategories();
    const form = await openNewForm(user);
    await user.type(within(form).getByLabelText(/^Nome/), 'Ônibus');
    await user.type(within(form).getByLabelText(/^Código/), 'to');
    await user.selectOptions(within(form).getByLabelText(/^Categoria-pai/), 'Transporte (T)');
    expect(within(form).getByText('Transporte › Ônibus')).toBeVisible();
    const inherit = within(form).getByRole('switch', { name: 'Usar a cor de Transporte' });
    expect(inherit).toBeChecked();
    expect(within(form).queryByLabelText(/^Cor/)).not.toBeInTheDocument();
    await user.click(inherit);
    // A cor própria começa na do pai.
    expect(within(form).getByLabelText(/^Cor/)).toHaveValue('#F6B26B');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]!.body).toMatchObject({ parent_id: cat(3), code: 'TO', color: '#F6B26B' });
    const children = await within(branch('Transporte')).findByRole('list', {
      name: 'Subcategorias de Transporte',
    });
    expect(await within(children).findByText('Ônibus')).toBeVisible();
  });

  it('editar manda só o que mudou; scope_in_use aparece no campo Usada em', async () => {
    const calls = spyWrites();
    const { user } = await renderCategories();
    await user.click(screen.getByRole('button', { name: 'Editar Mercado' }));
    const form = await screen.findByRole('form', { name: 'Editar Mercado' });
    errorOnce('PATCH', '/categories/:id', 422, 'BUSINESS_RULE', [
      { issue: 'scope_in_use', field: 'scope' },
    ]);
    await user.click(within(form).getByRole('radio', { name: 'Receita' }));
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await within(form).findByText(/Já há lançamentos do outro tipo/)).toBeVisible();

    await user.click(within(form).getByRole('radio', { name: 'Ambos' }));
    const name = within(form).getByLabelText(/^Nome/);
    await user.clear(name);
    await user.type(name, 'Supermercado');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Supermercado salva.')).toBeVisible();
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls.map((c) => c.body)).toEqual([
      { scope: 'income' },
      { name: 'Supermercado', scope: 'both' },
    ]);
  });

  it('arquivar a categoria-pai avisa que as filhas vão junto; arquivadas têm "Restaurar"', async () => {
    const { user } = await renderCategories();
    await user.click(screen.getByRole('button', { name: 'Arquivar Transporte' }));
    const confirm = await screen.findByRole('dialog', { name: 'Arquivar Transporte?' });
    expect(
      within(confirm).getByText(/As 2 subcategorias \(Gasolina, Uber\) também vão/),
    ).toBeVisible();
    await user.click(within(confirm).getByRole('button', { name: 'Arquivar' }));
    expect(await screen.findByText('Transporte foi para os arquivados.')).toBeVisible();
    await waitFor(() => expect(screen.queryByText('Gasolina')).not.toBeInTheDocument());
    expect(db.categories.filter((c) => c.archived_at !== null).map((c) => c.name)).toEqual([
      'Transporte',
      'Gasolina',
      'Uber',
    ]);

    await user.click(screen.getByRole('switch', { name: 'Mostrar arquivados' }));
    const transport = branch('Transporte');
    expect(within(transport).getAllByText('Arquivado')).toHaveLength(3);
    await user.click(within(transport).getByRole('button', { name: 'Restaurar Transporte' }));
    expect(await screen.findByText('Transporte voltou para a lista.')).toBeVisible();
  });

  it('arquivar categoria sem filhas usa a confirmação padrão', async () => {
    const { user } = await renderCategories();
    await user.click(screen.getByRole('button', { name: 'Arquivar Casa' }));
    const confirm = await screen.findByRole('dialog', { name: 'Arquivar Casa?' });
    expect(within(confirm).getByText(/o histórico continua/)).toBeVisible();
  });

  it('busca por nome ou código mostra a filha com o caminho', async () => {
    const { user } = await renderCategories();
    await user.type(screen.getByRole('searchbox', { name: 'Buscar' }), 'gasol');
    await waitFor(() => expect(screen.queryByText('Mercado')).not.toBeInTheDocument());
    expect(screen.getByText('Transporte › Gasolina')).toBeVisible();
    await user.clear(screen.getByRole('searchbox', { name: 'Buscar' }));
    await user.type(screen.getByRole('searchbox', { name: 'Buscar' }), 'sa');
    await waitFor(() => expect(screen.getByText('Salário')).toBeVisible());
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
    await renderCategories();
    expect(screen.getByText('Você pode ver os cadastros, mas não editar.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Nova categoria' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Editar|Arquivar)/ })).not.toBeInTheDocument();
  });
});

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import type { Role } from '@/features/auth/types';
import { APP_STORAGE_PREFIX } from '@/lib/storage';
import { db, scoped } from '@/test/db';
import { makeCycle, mockId } from '@/test/factories';
import { apiUrl } from '@/test/handlers';
import { SEED, SEED_WS, SHARED_WS } from '@/test/seed';
import { server } from '@/test/server';
import { createChannelHub } from '@/test/session';

const CASA = 'Minhas finanças';
const FAMILIA = 'Finanças da família';
const KEY = `${APP_STORAGE_PREFIX}workspace:${SEED.user}`;
const FAMILY_CYCLE = mockId('cycle', 90);

const stores: SessionStore[] = [];
afterEach(() => {
  stores.splice(0).forEach((store) => store.stop());
  localStorage.clear();
});

function newStore() {
  const hub = createChannelHub();
  const store = createSessionStore({ createChannel: () => hub.channel() });
  stores.push(store);
  return store;
}

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const store = newStore();
  const user = userEvent.setup();
  return { user, store, ...render(<App sessionStore={store} />) };
}

/** Um ciclo no espaço da família, para ele ter um painel. */
function familyCycle() {
  db.cycles.push(
    ...scoped(SHARED_WS, [
      makeCycle({ id: FAMILY_CYCLE, label: 'ciclo da família', status: 'open' }),
    ]),
  );
}

const setRole = (role: Role) => {
  db.members.find((m) => m.workspace_id === SHARED_WS && m.user_id === SEED.user)!.role = role;
};
const archive = (id: string) => {
  db.workspaces.find((w) => w.id === id)!.archived_at = '2026-12-20T12:00:00Z';
};
const switcher = (name: string) =>
  screen.findByRole('button', { name: new RegExp(`^Espaço ${name}`) });
const item = (name: string | RegExp) => screen.findByRole('menuitem', { name });
const path = () => window.location.pathname;
const region = () => screen.findByRole('region', { name: 'Seus espaços' });

describe('espaço no cabeçalho (FE-140)', () => {
  it('com um espaço só, nada muda', async () => {
    db.members = db.members.filter((m) => m.workspace_id !== SHARED_WS || m.user_id !== SEED.user);
    renderAt('/ciclos');
    expect(await screen.findByRole('heading', { name: 'Ciclos' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Trocar de espaço/ })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Tudo Acertado' })).toBeInTheDocument();
  });

  it('com mais de um, mostra o nome e o menu, e passa no axe', async () => {
    const { user, container } = renderAt('/ciclos');
    await user.click(await switcher(CASA));
    expect(await item(CASA)).toHaveAttribute('aria-current', 'true');
    // O papel já avisa antes de trocar.
    expect(await item(/Finanças da família.*Só leitura/)).toBeVisible();
    expect(await item('Criar espaço')).toBeVisible();
    expect(await item('Gerenciar espaços')).toHaveAttribute('href', '/configuracoes#espacos');
    // O placeholder de foco do Menu do Mantine cai em `aria-required-children` (como em SignOut).
    expect(
      await axe(container, { rules: { 'aria-required-children': { enabled: false } } }),
    ).toHaveNoViolations();
  });

  it('troca: vai ao início do outro, esquece o ciclo e não mostra nada do anterior', async () => {
    familyCycle();
    const { user, store } = renderAt(`/ciclos/${SEED.cycles.closed}`);
    expect(await screen.findByRole('heading', { name: 'nov-dez-26' })).toBeVisible();

    // Qualquer desenho com o outro espaço na sessão e o ciclo deste na tela é uma mistura.
    let mixed = false;
    const observer = new MutationObserver(() => {
      const text = document.body.textContent;
      if (store.getState().workspaceId === SHARED_WS && text.includes('nov-dez-26')) mixed = true;
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });

    await user.click(await switcher(CASA));
    await user.click(await item(/Finanças da família/));

    expect(await screen.findByRole('heading', { name: 'ciclo da família' })).toBeVisible();
    observer.disconnect();
    expect(mixed).toBe(false);
    expect(path()).toBe(`/ciclos/${FAMILY_CYCLE}`);
    expect(await switcher(`${FAMILIA}.*Só leitura`)).toBeVisible();
    // Numa tela sem ciclo no endereço, vale o atual deste espaço, e não o que estava aberto antes.
    await user.click(screen.getByRole('link', { name: 'Reservas' }));
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Ciclo' })).toHaveValue('ciclo da família'),
    );
    expect(screen.queryByRole('button', { name: 'Novo lançamento' })).not.toBeInTheDocument();
  });

  it('formulário preenchido: pergunta antes de trocar', async () => {
    const { user, store } = renderAt('/configuracoes');
    await user.type(await screen.findByRole('textbox', { name: /^Nome do espaço/ }), ' 2');
    await user.click(await switcher(CASA));
    await user.click(await item(/Finanças da família/));
    const dialog = await screen.findByRole('dialog', { name: 'Trocar de espaço sem salvar?' });
    await user.click(within(dialog).getByRole('button', { name: 'Continuar aqui' }));
    expect(screen.getByRole('textbox', { name: /^Nome do espaço/ })).toHaveValue(`${CASA} 2`);
    expect(store.getState().workspaceId).toBe(SEED_WS);

    await user.click(await switcher(CASA));
    await user.click(await item(/Finanças da família/));
    await user.click(await screen.findByRole('button', { name: 'Trocar sem salvar' }));
    await waitFor(() => expect(store.getState().workspaceId).toBe(SHARED_WS));
  });

  it('criar pelo menu abre o espaço novo no primeiro acesso, com o caminho de volta', async () => {
    const { user } = renderAt('/ciclos');
    await user.click(await switcher(CASA));
    await user.click(await item('Criar espaço'));
    const dialog = await screen.findByRole('dialog', { name: 'Criar espaço' });
    await user.click(within(dialog).getByRole('button', { name: 'Criar espaço' }));
    expect(await within(dialog).findByText(/caracteres/)).toBeVisible();
    await user.type(within(dialog).getByRole('textbox', { name: /Nome do espaço/ }), 'Viagem');
    await user.click(within(dialog).getByRole('button', { name: 'Criar espaço' }));

    await waitFor(() => expect(path()).toBe('/bem-vindo'));
    await user.click(await switcher('Viagem'));
    await user.click(await item(CASA));
    await waitFor(() => expect(path()).toBe(`/ciclos/${SEED.cycles.open}`));
  });

  it('o décimo primeiro espaço é recusado com o motivo', async () => {
    server.use(
      http.post(apiUrl('/v1/workspaces'), () =>
        HttpResponse.json(
          {
            error: {
              code: 'BUSINESS_RULE',
              message: '',
              details: [{ issue: 'too_many_workspaces' }],
              request_id: 'x',
            },
          },
          { status: 422 },
        ),
      ),
    );
    const { user } = renderAt('/ciclos');
    await user.click(await switcher(CASA));
    await user.click(await item('Criar espaço'));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox'), 'Outro');
    await user.click(within(dialog).getByRole('button', { name: 'Criar espaço' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/10 espaços ativos/);
  });
});

describe('que espaço abrir', () => {
  const pick = (store: SessionStore, id: string) =>
    store.switchWorkspace(store.getState().workspaces.find((w) => w.id === id)!);

  it('duas abas ficam em espaços diferentes, e a aba nova segue o aparelho', async () => {
    const a = newStore();
    const b = newStore();
    await a.start();
    const tabA = { ...sessionStorage };
    await b.start();
    pick(b, SHARED_WS);
    expect(a.getState().workspaceId).toBe(SEED_WS);
    expect(b.getState()).toMatchObject({ workspaceId: SHARED_WS, role: 'viewer' });

    // A aba A recarrega: continua no espaço dela.
    sessionStorage.clear();
    Object.entries(tabA).forEach(([k, v]) => sessionStorage.setItem(k, String(v)));
    const reloaded = newStore();
    await reloaded.start();
    expect(reloaded.getState().workspaceId).toBe(SEED_WS);

    // Uma aba nova não tem escolha própria.
    sessionStorage.clear();
    const fresh = newStore();
    await fresh.start();
    expect(fresh.getState().workspaceId).toBe(SHARED_WS);
  });

  it('sem escolha, vale o padrão; escolha que não vale mais é ignorada', async () => {
    db.users[0]!.default_workspace_id = SHARED_WS;
    localStorage.setItem(KEY, JSON.stringify(mockId('workspace', 77)));
    const store = newStore();
    await store.start();
    expect(store.getState().workspaceId).toBe(SHARED_WS);
  });

  it('Sair apaga a escolha da aba e a do aparelho', async () => {
    const store = newStore();
    await store.start();
    pick(store, SHARED_WS);
    expect(localStorage.getItem(KEY)).toContain(SHARED_WS);
    await store.logout();
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });
});

describe('espaço perdido ou arquivado por fora', () => {
  it('perder o acesso no meio do uso abre o padrão, com aviso', async () => {
    familyCycle();
    const { user, store } = renderAt(`/trocar-espaco/${SHARED_WS}?next=/reservas`);
    await switcher(FAMILIA);
    expect(path()).toBe('/reservas');
    db.members = db.members.filter((m) => m.workspace_id !== SHARED_WS || m.user_id !== SEED.user);

    await user.click(screen.getByRole('link', { name: 'Prestações' }));
    expect(
      await screen.findByText(`Você não tem mais acesso a ${FAMILIA}. Abrimos ${CASA}.`),
    ).toBeVisible();
    await waitFor(() => expect(path()).toBe(`/ciclos/${SEED.cycles.open}`));
    expect(store.getState()).toMatchObject({ workspaceId: SEED_WS, role: 'owner' });
  });

  it('endereço de troca para um espaço que não é meu avisa e volta ao início', async () => {
    const { store } = renderAt(`/trocar-espaco/${mockId('workspace', 9)}`);
    expect(await screen.findByText('Você não tem acesso a este espaço.')).toBeVisible();
    await waitFor(() => expect(path()).toBe(`/ciclos/${SEED.cycles.open}`));
    expect(store.getState().workspaceId).toBe(SEED_WS);
  });

  it('`next` para fora do app é ignorado', async () => {
    familyCycle();
    renderAt(`/trocar-espaco/${SHARED_WS}?next=//site-malicioso.com`);
    await waitFor(() => expect(path()).toBe(`/ciclos/${FAMILY_CYCLE}`));
  });

  it('arquivado abre só para leitura, com o aviso no topo e "Restaurar" para o dono', async () => {
    setRole('owner');
    archive(SHARED_WS);
    familyCycle();
    const { user, container, store } = renderAt(`/trocar-espaco/${SHARED_WS}`);
    const banner = await screen.findByRole('region', { name: 'Espaço arquivado' });
    expect(screen.queryByRole('button', { name: 'Novo lançamento' })).not.toBeInTheDocument();
    expect(await switcher(`${FAMILIA}.*Arquivado`)).toBeVisible();
    await screen.findByRole('heading', { name: 'ciclo da família' });
    expect(await axe(container)).toHaveNoViolations();
    // Consultado uma vez: amanhã o app não começa por ele.
    expect(localStorage.getItem(KEY)).toBeNull();

    await user.click(within(banner).getByRole('button', { name: 'Restaurar espaço' }));
    await waitFor(() => expect(banner).not.toBeInTheDocument());
    expect(store.getState().archived).toBeUndefined();
    expect(await screen.findByRole('button', { name: 'Novo lançamento' })).toBeVisible();
  });

  it('recarregar a aba num arquivado continua nele', async () => {
    archive(SHARED_WS);
    sessionStorage.setItem(KEY, JSON.stringify(SHARED_WS));
    const store = newStore();
    await store.start();
    expect(store.getState()).toMatchObject({ workspaceId: SHARED_WS, archived: true });
  });

  it('o dono arquiva enquanto eu uso: vira só leitura, sem sair da tela', async () => {
    setRole('editor');
    const { user, store } = renderAt(`/trocar-espaco/${SHARED_WS}?next=/pessoas`);
    await switcher(FAMILIA);
    archive(SHARED_WS);
    await user.click(await screen.findByRole('button', { name: /Nova pessoa|Adicionar pessoa/ }));
    const form = await screen.findByRole('dialog');
    await user.type(within(form).getByRole('textbox', { name: /Nome/ }), 'Bia');
    await user.click(within(form).getByRole('button', { name: /Salvar|Adicionar/ }));
    expect(await screen.findByRole('region', { name: 'Espaço arquivado' })).toBeVisible();
    expect(store.getState().archived).toBe(true);
    expect(path()).toBe('/pessoas');
  });
});

describe('link de ciclo de outro espaço', () => {
  it('avisa e oferece abrir lá, na mesma tela', async () => {
    familyCycle();
    const { user, container } = renderAt(`/ciclos/${FAMILY_CYCLE}/lancamentos`);
    expect(
      await screen.findByRole('heading', { name: 'Este ciclo é de outro espaço' }),
    ).toBeVisible();
    expect(
      screen.getByText(`O ciclo ciclo da família está em ${FAMILIA}. Você está em ${CASA}.`),
    ).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
    await user.click(screen.getByRole('button', { name: `Abrir em ${FAMILIA}` }));
    expect(await switcher(FAMILIA)).toBeVisible();
    await waitFor(() => expect(path()).toBe(`/ciclos/${FAMILY_CYCLE}/lancamentos`));
  });

  it('um ciclo que não existe em nenhum continua "não encontrado"', async () => {
    renderAt(`/ciclos/${mockId('cycle', 999)}`);
    expect(await screen.findByRole('link', { name: 'Ver todos os ciclos' })).toBeVisible();
    expect(screen.queryByText('Este ciclo é de outro espaço')).not.toBeInTheDocument();
  });
});

describe('"Seus espaços" em Configurações', () => {
  it('usar como padrão grava em /v1/me e esquece a escolha do aparelho', async () => {
    localStorage.setItem(KEY, JSON.stringify(SEED_WS));
    const { user, container } = renderAt('/configuracoes');
    const section = await region();
    const family = await within(section).findByRole('listitem', { name: FAMILIA });
    expect(await axe(container)).toHaveNoViolations();
    await user.click(within(family).getByRole('button', { name: `Mais opções de ${FAMILIA}` }));
    // Só o dono arquiva.
    expect(screen.queryByRole('menuitem', { name: 'Arquivar' })).not.toBeInTheDocument();
    await user.click(await item('Usar como padrão'));
    expect(await within(family).findByText('Padrão')).toBeVisible();
    expect(db.users[0]!.default_workspace_id).toBe(SHARED_WS);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('arquivar o que está aberto leva ao padrão; restaurar traz de volta', async () => {
    setRole('owner');
    db.users[0]!.default_workspace_id = SHARED_WS;
    const { user, store } = renderAt('/configuracoes');
    // Sem escolha, começou no padrão. Abre o outro para arquivar.
    await user.click(await within(await region()).findByRole('button', { name: `Abrir ${CASA}` }));
    await waitFor(() => expect(store.getState().workspaceId).toBe(SEED_WS));
    act(() => void window.history.pushState(null, '', '/configuracoes'));
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')));

    await user.click(
      await within(await region()).findByRole('button', { name: `Mais opções de ${CASA}` }),
    );
    await user.click(await item('Arquivar'));
    const dialog = await screen.findByRole('dialog', { name: `Arquivar ${CASA}?` });
    expect(dialog).toHaveTextContent(/Nada é apagado/);
    await user.click(within(dialog).getByRole('button', { name: 'Arquivar' }));

    expect(
      await screen.findByText(`${CASA} foi arquivado. Você está em ${FAMILIA}.`),
    ).toBeVisible();
    await waitFor(() => expect(store.getState().workspaceId).toBe(SHARED_WS));
    await user.click(
      await within(await region()).findByRole('button', { name: `Restaurar ${CASA}` }),
    );
    expect(await screen.findByText(`${CASA} foi restaurado.`)).toBeVisible();
    expect(store.getState().workspaces.map((w) => w.name)).toContain(CASA);
  });

  it('o único espaço ativo não é arquivado, e a tela diz por quê', async () => {
    const { user, store } = renderAt('/configuracoes');
    await user.click(
      await within(await region()).findByRole('button', { name: `Mais opções de ${CASA}` }),
    );
    await user.click(await item('Arquivar'));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Arquivar' }),
    );
    expect(await screen.findByText(/Este é o seu único espaço ativo/)).toBeVisible();
    expect(store.getState().workspaceId).toBe(SEED_WS);
  });
});

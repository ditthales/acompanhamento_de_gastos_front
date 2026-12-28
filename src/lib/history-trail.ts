import type { createBrowserRouter } from 'react-router';

/**
 * Por onde a pessoa passou no app (FE-151). Sem a barra do navegador, "voltar" é um botão da tela, e o
 * navegador não conta que endereço está atrás. O índice é o que o React Router guarda em cada posição do
 * histórico. Fica no `sessionStorage` para valer depois de recarregar.
 */
const KEY = 'historico-do-app';

/** Daqui para trás é outra sessão, outra conta ou outro espaço: não se volta para lá. */
const FRESH_START =
  /^\/(entrar|cadastro|esqueci-a-senha|redefinir-senha|confirmar-email|convite|conta-excluida|bem-vindo|autorizar|trocar-espaco|trocar-conta)(\/|$)/;

type Trail = (string | null)[];

function read(): Trail {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
    return Array.isArray(value) ? (value as Trail) : [];
  } catch {
    return [];
  }
}

const currentIndex = (): number => (window.history.state as { idx?: number } | null)?.idx ?? 0;

const pathOf = (href: string) => href.split(/[?#]/)[0]!.replace(/(.)\/$/, '$1');

function record(href: string) {
  const index = currentIndex();
  const trail = read().slice(0, index);
  // Posições que o app não viu ficam vazias, e a busca pára nelas.
  while (trail.length < index) trail.push(null);
  trail.push(href);
  try {
    sessionStorage.setItem(KEY, JSON.stringify(trail));
  } catch {
    // Sem espaço ou bloqueado: "voltar" leva à tela mãe.
  }
}

/** A conta desta aba saiu ou deu lugar a outra (FE-173): "voltar" não leva às telas dela. */
export function forgetTrail(): void {
  try {
    const trail = read().map((href, i) => (i < currentIndex() ? null : href));
    sessionStorage.setItem(KEY, JSON.stringify(trail));
  } catch {
    // Bloqueado: também não há de onde voltar.
  }
}

export function trackHistory(router: ReturnType<typeof createBrowserRouter>): void {
  const save = () => {
    const { pathname, search } = router.state.location;
    record(pathname + search);
  };
  save();
  router.subscribe(save);
}

/**
 * A última tela diferente desta, e quantos passos atrás ela está. Pula o que é a mesma tela com outro
 * filtro ou com um diálogo aberto. `null`: a pessoa chegou direto aqui.
 */
export function previousPage(pathname: string): { href: string; steps: number } | null {
  const trail = read();
  const index = currentIndex();
  for (let i = index - 1; i >= 0; i--) {
    const href = trail[i];
    if (!href || FRESH_START.test(href)) return null;
    // `/` só redireciona: voltar para ela é ir para o ciclo de novo.
    if (pathOf(href) === '/') return null;
    if (pathOf(href) !== pathOf(pathname)) return { href, steps: index - i };
  }
  return null;
}

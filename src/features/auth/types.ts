/**
 * Tipos da sessão gerados do `openapi.json` do backend (BE-011, BE-012, BE-013, BE-015; #43).
 */
import type { components, paths } from '@/api/types';

type Schemas = components['schemas'];

export type SessionUser = Schemas['User'];

/** `POST /v1/auth/refresh` (BE-013). `expires_in` em segundos. */
export type TokenResponse = Schemas['RefreshSession'];

/** `POST /v1/auth/login` (BE-012) e `POST /v1/auth/register` (BE-011). */
export type AuthResponse = Schemas['AuthSession'];

/** `GET /v1/auth/registration` (BE-145). */
export type Registration = Schemas['Registration'];

/** `GET /v1/auth/accounts` (BE-212): as contas com sessão neste navegador. */
export type DeviceAccounts =
  paths['/v1/auth/accounts']['get']['responses']['200']['content']['application/json'];
export type DeviceAccount = DeviceAccounts['data'][number];

export type MeWorkspace = Schemas['WorkspaceMembership'];

export type Role = MeWorkspace['role'];

/** `GET /v1/me` (BE-015). */
export type MeResponse = Schemas['Me'];

/**
 * `unavailable` (FE-103): o servidor não respondeu ao abrir o app, então não dá para saber se a
 * sessão vale. Só um `401` leva a `anonymous`.
 */
export type SessionStatus = 'loading' | 'authenticated' | 'anonymous' | 'unavailable';

/** O que a interface vê da sessão. O token não entra aqui: fica só dentro do store. */
export interface SessionState {
  status: SessionStatus;
  user: SessionUser | null;
  workspaceId: string | null;
  role: Role | null;
  /** Os espaços ativos da pessoa. O arquivado só entra na sessão quando é aberto (FE-140). */
  workspaces: MeWorkspace[];
  /** O espaço aberto está arquivado: só leitura, qualquer que seja o papel (FE-140). */
  archived?: true;
  /**
   * `'logout'` quando a sessão acabou porque clicaram em Sair nesta aba (FE-012).
   * O guarda manda para `/entrar` sem `?next=`, para quem entrar depois não cair na tela do
   * usuário anterior. Ausente no boot anônimo, quando a sessão venceu e quando outra aba saiu.
   */
  signedOutBy?: 'logout';
  /** Saíram neste aparelho, mas o servidor ainda não sabe (FE-102). Só no estado anônimo. */
  pendingLogout?: true;
  /** O access token venceu e o servidor não responde (FE-103). Só no estado autenticado. */
  serverDown?: true;
  /** A sessão veio do aparelho (FE-156), e o servidor ainda não confirmou de quem ela é. */
  unconfirmed?: true;
}

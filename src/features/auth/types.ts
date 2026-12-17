/**
 * Tipos da sessão, copiados dos contratos do backend (BE-011, BE-012, BE-013, BE-015). O
 * `openapi.json` ainda não tem essas rotas; quando tiver, trocar pelos tipos gerados.
 */

export type Role = 'owner' | 'editor' | 'viewer';

export interface SessionUser {
  id: string;
  email: string;
  display_name: string;
  locale: string;
  timezone: string;
}

/** `POST /v1/auth/refresh` (BE-013). `expires_in` em segundos. */
export interface TokenResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
}

/** `POST /v1/auth/login` (BE-012) e `POST /v1/auth/register` (BE-011). */
export interface AuthResponse extends TokenResponse {
  user: SessionUser;
  default_workspace_id: string;
}

export interface MeWorkspace {
  id: string;
  name: string;
  currency: string;
  role: Role;
}

/** `GET /v1/me` (BE-015). */
export interface MeResponse extends SessionUser {
  workspaces: MeWorkspace[];
  default_workspace_id: string;
}

export type SessionStatus = 'loading' | 'authenticated' | 'anonymous';

/** O que a interface vê da sessão. O token não entra aqui: fica só dentro do store. */
export interface SessionState {
  status: SessionStatus;
  user: SessionUser | null;
  workspaceId: string | null;
  role: Role | null;
  workspaces: MeWorkspace[];
  /**
   * `'logout'` quando a sessão acabou porque clicaram em Sair nesta aba (FE-012).
   * O guarda manda para `/entrar` sem `?next=`, para quem entrar depois não cair na tela do
   * usuário anterior. Ausente no boot anônimo, quando a sessão venceu e quando outra aba saiu.
   */
  signedOutBy?: 'logout';
}

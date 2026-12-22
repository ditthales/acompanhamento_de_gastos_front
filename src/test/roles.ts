import { http, HttpResponse } from 'msw';
import { db, workspacesOf } from './db';
import { apiUrl } from './handlers';
import { mockMe, SEED, SEED_WS } from './seed';
import { server } from './server';

/** Ana passa a ser `viewer` no espaço do seed: vê tudo, sem poder escrever. */
export function asViewer(): void {
  db.members.find((m) => m.workspace_id === SEED_WS && m.user_id === SEED.user)!.role = 'viewer';
  // Sem espaço próprio, o `default_workspace_id` do mock ficaria vazio: fixa o do seed.
  server.use(
    http.get(apiUrl('/v1/me'), () =>
      HttpResponse.json({
        ...mockMe,
        workspaces: workspacesOf(SEED.user),
        default_workspace_id: SEED_WS,
      }),
    ),
  );
}

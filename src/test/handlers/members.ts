import { http, HttpResponse, type RequestHandler } from 'msw';
import { inviteSchema, updateMemberSchema } from '@/features/members/schemas';
import type {
  AcceptedInvitation,
  Guest,
  Invitation,
  InvitationPreview,
  Member,
} from '@/features/members/types';
import { db, type DbInvitation } from '../db';
import { nextId } from '../factories';
import {
  access,
  apiUrl,
  businessRule,
  created,
  errorResponse,
  noContent,
  notFound,
  now,
  parseBody,
  userFromRequest,
  wsUrl,
} from './shared';

const MAX_PENDING = 20;
const TTL_MS = 7 * 86_400_000;

const userOf = (id: string) => db.users.find((u) => u.id === id);
const personOf = (id: string | null) => {
  const person = db.people.find((p) => p.id === id);
  return person ? { id: person.id, name: person.name } : null;
};
/** A pessoa do cadastro deste espaço ligada à conta. */
const linkIn = (ws: string, userId: string) =>
  db.personLinks.find(
    (link) =>
      link.user_id === userId &&
      db.people.some((p) => p.id === link.person_id && p.workspace_id === ws),
  );
const membersOf = (ws: string) => db.members.filter((m) => m.workspace_id === ws);

function memberOut(ws: string, userId: string, showEmail: boolean): Member {
  const row = membersOf(ws).find((m) => m.user_id === userId)!;
  const user = userOf(userId);
  return {
    user_id: userId,
    name: user?.display_name ?? 'Bruno',
    email: showEmail ? (user?.email ?? 'bruno@exemplo.com') : null,
    role: row.role,
    joined_at: row.joined_at ?? db.workspaces.find((w) => w.id === ws)!.created_at,
    person: personOf(linkIn(ws, userId)?.person_id ?? null),
  };
}

const invitationOut = (row: DbInvitation): Invitation => ({
  id: row.id,
  email: row.email,
  access: row.access,
  person: personOf(row.person_id),
  invited_by: { user_id: row.invited_by, name: userOf(row.invited_by)?.display_name ?? '' },
  created_at: row.created_at,
  expires_at: row.expires_at,
  expired: row.expires_at <= now(),
});

const isLastOwner = (ws: string, userId: string) => {
  const owners = membersOf(ws).filter((m) => m.role === 'owner');
  return owners.length === 1 && owners[0]!.user_id === userId;
};

const dropInvitations = (match: (row: DbInvitation) => boolean) => {
  db.invitations = db.invitations.filter((row) => row.accepted_by !== undefined || !match(row));
};

/** Membros (BE-181) e convites (BE-182). */
export const memberHandlers: RequestHandler[] = [
  http.get(wsUrl('/members'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const isOwner = auth.role === 'owner';
    const ids = membersOf(auth.ws).map((m) => m.user_id);
    const guests: Guest[] = db.personLinks.flatMap(({ person_id, user_id }) => {
      const person = db.people.find((p) => p.id === person_id && p.workspace_id === auth.ws);
      const user = userOf(user_id);
      if (!person || !user || ids.includes(user_id)) return [];
      return [
        {
          user_id,
          name: user.display_name,
          email: isOwner ? user.email : null,
          person: { id: person.id, name: person.name },
        },
      ];
    });
    return HttpResponse.json({ items: ids.map((id) => memberOut(auth.ws, id, isOwner)), guests });
  }),

  http.patch(wsUrl('/members/:userId'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'owner');
    if ('error' in auth) return auth.error;
    const body = await parseBody(request, updateMemberSchema);
    if ('error' in body) return body.error;
    const row = membersOf(auth.ws).find((m) => m.user_id === params.userId);
    if (!row) return notFound();
    if (body.data.role !== 'owner' && isLastOwner(auth.ws, row.user_id)) {
      return errorResponse(409, 'LAST_OWNER');
    }
    if (row.role === 'owner' && body.data.role !== 'owner') {
      dropInvitations((i) => i.workspace_id === auth.ws && i.invited_by === row.user_id);
    }
    row.role = body.data.role;
    return HttpResponse.json(memberOut(auth.ws, row.user_id, true));
  }),

  http.delete(wsUrl('/members/:userId'), ({ request, params }) => {
    const auth = access(request, params.ws);
    if ('error' in auth) return auth.error;
    const userId = String(params.userId);
    if (auth.role !== 'owner' && userId !== auth.user.id) return errorResponse(403, 'FORBIDDEN');
    if (isLastOwner(auth.ws, userId)) return errorResponse(409, 'LAST_OWNER');
    const row = membersOf(auth.ws).find((m) => m.user_id === userId);
    const link = linkIn(auth.ws, userId);
    if (!row && !link) return notFound();
    db.members = db.members.filter((m) => m !== row);
    db.personLinks = db.personLinks.filter((l) => l !== link);
    dropInvitations((i) => i.workspace_id === auth.ws && i.invited_by === userId);
    return noContent();
  }),

  http.get(wsUrl('/invitations'), ({ request, params }) => {
    const auth = access(request, params.ws, 'owner');
    if ('error' in auth) return auth.error;
    const items = db.invitations
      .filter((i) => i.workspace_id === auth.ws && i.accepted_by === undefined)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(invitationOut);
    return HttpResponse.json({ items });
  }),

  http.post(wsUrl('/invitations'), async ({ request, params }) => {
    const auth = access(request, params.ws, 'owner');
    if ('error' in auth) return auth.error;
    const body = await parseBody(request, inviteSchema);
    if ('error' in body) return body.error;
    if (!auth.user.email_verified_at) return businessRule('email_not_verified');
    const { access: given, person_id = null } = body.data;
    const email = body.data.email.toLowerCase();
    const invited = db.users.find((u) => u.email === email);
    const isMember = membersOf(auth.ws).some((m) => m.user_id === invited?.id);
    const linked = invited && linkIn(auth.ws, invited.id);
    if (isMember || (linked && given === 'person')) return errorResponse(409, 'ALREADY_MEMBER');
    if (person_id) {
      const person = db.people.find((p) => p.id === person_id && p.workspace_id === auth.ws);
      if (!person) {
        return errorResponse(422, 'INVALID_REFERENCE', [
          { field: 'person_id', issue: 'not_found' },
        ]);
      }
      if (person.is_self) return businessRule('self_person');
      const owner = db.personLinks.find((l) => l.person_id === person_id);
      if (owner && owner.user_id !== invited?.id) return businessRule('person_already_linked');
    }
    dropInvitations((i) => i.workspace_id === auth.ws && i.email === email);
    const pending = db.invitations.filter(
      (i) => i.workspace_id === auth.ws && !i.accepted_by && i.expires_at > now(),
    );
    if (pending.length >= MAX_PENDING) return businessRule('too_many_invitations');
    const id = nextId('invitation');
    const row: DbInvitation = {
      id,
      workspace_id: auth.ws,
      email,
      access: given,
      person_id,
      invited_by: auth.user.id,
      created_at: now(),
      expires_at: new Date(Date.now() + TTL_MS).toISOString(),
      token: `convite-${id}`,
    };
    db.invitations.push(row);
    return created(invitationOut(row), `/v1/workspaces/${auth.ws}/invitations/${id}`);
  }),

  http.delete(wsUrl('/invitations/:id'), ({ request, params }) => {
    const auth = access(request, params.ws, 'owner');
    if ('error' in auth) return auth.error;
    const mine = (i: DbInvitation) => i.workspace_id === auth.ws && i.id === params.id;
    if (!db.invitations.some((i) => mine(i) && !i.accepted_by)) return notFound();
    dropInvitations(mine);
    return noContent();
  }),

  http.get(apiUrl('/v1/invitations/:token'), ({ params }) => {
    const row = db.invitations.find((i) => i.token === params.token && !i.accepted_by);
    if (!row || row.expires_at <= now()) return errorResponse(400, 'INVALID_TOKEN');
    const preview: InvitationPreview = {
      inviter_name: userOf(row.invited_by)?.display_name ?? '',
      workspace_name: db.workspaces.find((w) => w.id === row.workspace_id)!.name,
      email: row.email,
      access: row.access,
      expires_at: row.expires_at,
      has_account: db.users.some((u) => u.email === row.email),
    };
    return HttpResponse.json(preview);
  }),

  http.post(apiUrl('/v1/invitations/:token'), ({ request, params }) => {
    const user = userFromRequest(request);
    if (!user) return errorResponse(401, 'UNAUTHENTICATED');
    const row = db.invitations.find((i) => i.token === params.token);
    if (!row || (row.accepted_by ? row.accepted_by !== user.id : row.expires_at <= now())) {
      return errorResponse(400, 'INVALID_TOKEN');
    }
    if (row.email !== user.email) return errorResponse(403, 'INVITATION_EMAIL_MISMATCH');
    if (!row.accepted_by) {
      row.accepted_by = user.id;
      const ws = row.workspace_id;
      if (row.access !== 'person' && !membersOf(ws).some((m) => m.user_id === user.id)) {
        db.members.push({
          workspace_id: ws,
          user_id: user.id,
          role: row.access,
          joined_at: now(),
        });
      }
      if (row.person_id && !linkIn(ws, user.id)) {
        db.personLinks.push({ person_id: row.person_id, user_id: user.id });
      }
      user.email_verified_at ??= now();
    }
    const body: AcceptedInvitation = {
      access: row.access,
      workspace_id: row.access === 'person' ? null : row.workspace_id,
      person_id: row.person_id,
    };
    return HttpResponse.json(body);
  }),
];

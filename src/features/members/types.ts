/** Tipos gerados do `openapi.json` do backend (BE-181, BE-182). */
import type { components } from '@/api/types';

export type MemberList = components['schemas']['MemberList'];
export type Member = components['schemas']['Member'];
/** Aceitou um convite "Só o que deve": não é membro, e o resto do espaço fica fechado a ela. */
export type Guest = components['schemas']['Guest'];
export type Invitation = components['schemas']['Invitation'];
export type InvitationList = components['schemas']['InvitationList'];
export type InvitationPreview = components['schemas']['InvitationPreview'];
export type AcceptedInvitation = components['schemas']['AcceptedInvitation'];
/** O que o convite dá: o espaço inteiro (`editor`, `viewer`) ou só o que a pessoa deve. */
export type InviteAccess = Invitation['access'];

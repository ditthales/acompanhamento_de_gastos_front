import type { components } from '@/api/types';

type Schemas = components['schemas'];

/** `GET /v1/me/push` (BE-200). */
export type PushStatus = Schemas['PushStatus'];
/** `GET /v1/me/notification-preferences` (BE-200). Valem em todos os aparelhos da pessoa. */
export type NotificationPreferences = Schemas['NotificationPreferences'];

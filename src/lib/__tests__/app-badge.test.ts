import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { allowWorkerBadge, setBadge, setBadgeFromWorker } from '../app-badge';

const setAppBadge = vi.fn<(count: number) => Promise<void>>();
const clearAppBadge = vi.fn<() => Promise<void>>();
beforeEach(() => {
  setAppBadge.mockReset().mockResolvedValue();
  clearAppBadge.mockReset().mockResolvedValue();
  Object.assign(navigator, { setAppBadge, clearAppBadge });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'setAppBadge');
  Reflect.deleteProperty(navigator, 'clearAppBadge');
});

it('com o app fechado, o lembrete só muda o número se a pessoa o quer', async () => {
  await setBadgeFromWorker(4);
  await allowWorkerBadge(false);
  await setBadgeFromWorker(4);
  expect(setAppBadge).not.toHaveBeenCalled();
  await allowWorkerBadge(true);
  await setBadgeFromWorker(null);
  expect(setAppBadge).not.toHaveBeenCalled();
  await setBadgeFromWorker(4);
  expect(setAppBadge).toHaveBeenCalledWith(4);
  await setBadgeFromWorker(0);
  expect(clearAppBadge).toHaveBeenCalledOnce();
});

it('sem suporte ou sem permissão, nada dá erro', async () => {
  setAppBadge.mockRejectedValue(new DOMException('x', 'NotAllowedError'));
  await expect(setBadge(2)).resolves.toBeUndefined();
  Reflect.deleteProperty(navigator, 'setAppBadge');
  await expect(setBadge(2)).resolves.toBeUndefined();
});

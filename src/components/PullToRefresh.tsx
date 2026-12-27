import { VisuallyHidden } from '@mantine/core';
import { useEffect, useEffectEvent, useState } from 'react';
import type { RefreshStatus } from '@/features/auth/hooks/useRefresh';
import { t } from '@/i18n/pt-BR';
import classes from './PullToRefresh.module.css';

/** Quanto o indicador desce até valer; soltar antes não faz nada. */
const THRESHOLD = 56;
const MAX_PULL = 80;
/** O indicador anda metade do dedo, para o gesto ter peso. */
const RESISTANCE = 0.5;
/** Antes disso não dá para saber se o dedo vai para baixo ou para o lado. */
const DECIDE_AT = 8;

/** Diálogo, menu ou lista abertos. As listas dos campos ficam na página fechadas, daí o `aria-expanded`. */
const OVERLAY = '[role="dialog"], [aria-haspopup][aria-expanded="true"]';

/** Um pedaço da tela que rola sozinho e não está no começo. */
function insideScrolled(target: EventTarget | null): boolean {
  for (let el = target instanceof Element ? target : null; el; el = el.parentElement) {
    if (el !== document.documentElement && el !== document.body && el.scrollTop > 0) return true;
  }
  return false;
}

const canStart = (event: TouchEvent) =>
  event.touches.length === 1 &&
  window.scrollY <= 0 &&
  document.querySelector(OVERLAY) === null &&
  !insideScrolled(event.target);

/**
 * Puxar para baixo no topo da tela atualiza os dados (FE-152). O indicador é o alvo do ícone, que se
 * completa conforme se puxa. O mesmo resultado sai de "Atualizar" no menu, para quem não usa o gesto.
 */
export function PullToRefresh({
  status,
  refresh,
}: {
  status: RefreshStatus;
  refresh: () => Promise<void>;
}) {
  const [pull, setPull] = useState(0);
  const busy = status === 'busy';
  const release = useEffectEvent((distance: number) => {
    setPull(0);
    if (distance >= THRESHOLD) void refresh();
  });
  const isBusy = useEffectEvent(() => busy);

  useEffect(() => {
    let start: { x: number; y: number } | null = null;
    let pulling = false;
    let distance = 0;

    const reset = () => {
      start = null;
      pulling = false;
      distance = 0;
    };
    const onStart = (event: TouchEvent) => {
      if (pulling) setPull(0);
      reset();
      if (isBusy() || !canStart(event)) return;
      const touch = event.touches[0]!;
      start = { x: touch.clientX, y: touch.clientY };
    };
    const onMove = (event: TouchEvent) => {
      if (!start) return;
      const touch = event.touches[0]!;
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (!pulling) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < DECIDE_AT) return;
        if (dy <= Math.abs(dx)) return reset();
        pulling = true;
      }
      // Sem isto, a página rolaria junto.
      if (event.cancelable) event.preventDefault();
      distance = Math.min(MAX_PULL, Math.max(0, (dy - DECIDE_AT) * RESISTANCE));
      setPull(distance);
    };
    const onEnd = () => {
      if (pulling) release(distance);
      reset();
    };
    const onCancel = () => {
      if (pulling) setPull(0);
      reset();
    };

    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onCancel);
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onCancel);
    };
  }, []);

  const offset = busy ? THRESHOLD : pull;
  const rings = busy ? 3 : Math.floor((pull / THRESHOLD) * 3);
  return (
    <>
      <div
        className={classes.indicator}
        style={{ transform: `translate(-50%, ${offset}px)` }}
        data-pulling={pull > 0 || undefined}
        data-visible={offset > 0 || undefined}
        data-busy={busy || undefined}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" width={24} height={24}>
          {[2.5, 6, 10].map((radius, index) => (
            <circle key={radius} cx={12} cy={12} r={radius} data-on={index < rings || undefined} />
          ))}
        </svg>
      </div>
      <VisuallyHidden role="status">{status !== 'idle' && t(`refresh.${status}`)}</VisuallyHidden>
    </>
  );
}

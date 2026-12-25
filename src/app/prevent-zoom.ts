/**
 * O Safari do iPhone ignora `user-scalable=no` (FE-134, D-023). O `gesturestart` só existe no WebKit
 * e cancelá-lo impede a pinça. No Mac, que não tem tela de toque, o zoom do trackpad continua.
 */
export function preventPinchZoom(): void {
  document.addEventListener(
    'gesturestart',
    (event) => {
      if (navigator.maxTouchPoints > 0) event.preventDefault();
    },
    { passive: false },
  );
}

import { useEffect, useRef, useState } from 'react';

/**
 * `true` a partir da primeira vez que o elemento aparece na tela (`IntersectionObserver`), e fica
 * assim. Serve para adiar consultas por linha (o saldo de cada ciclo, FE-030) até a linha ser
 * vista. Sem `IntersectionObserver` (jsdom, navegador antigo), considera visto de cara.
 */
export function useSeen<T extends Element>(rootMargin = '200px') {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    if (seen || !ref.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { rootMargin },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [seen, rootMargin]);

  return { ref, seen };
}

import { useEffect, useState } from 'react';

/** Segundos de espera quando o `429` não traz `Retry-After`. */
export const DEFAULT_RETRY_AFTER = 60;

/**
 * Conta os segundos até poder enviar de novo depois de um `429` (FE-010, FE-011). `start` recebe o
 * `retryAfter` do `ApiError` (ou nada, e usa {@link DEFAULT_RETRY_AFTER}).
 */
export function useCountdown() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (seconds <= 0) return;
    const id = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [seconds]);
  const start = (retryAfter: number | null | undefined) =>
    setSeconds(Math.max(1, Math.ceil(retryAfter ?? DEFAULT_RETRY_AFTER)));
  return [seconds, start] as const;
}

/** `75` → `1:15` e `3700` → `1:01:40`, para a contagem do `429`. */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, seconds);
  const two = (n: number) => String(n).padStart(2, '0');
  const minutes = Math.floor(s / 60);
  if (minutes < 60) return `${minutes}:${two(s % 60)}`;
  return `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(s % 60)}`;
}

import { useEffect } from 'react';

/** Um por formulário com algo digitado e não salvo. */
const dirty = new Set<symbol>();

/** Há formulário preenchido na tela? Trocar de espaço pergunta antes de perder (FE-140). */
export const hasUnsavedForm = () => dirty.size > 0;

/** Diz que este formulário tem algo a perder enquanto `isDirty`. */
export function useUnsavedForm(isDirty: boolean): void {
  useEffect(() => {
    if (!isDirty) return;
    const form = Symbol('form');
    dirty.add(form);
    return () => {
      dirty.delete(form);
    };
  }, [isDirty]);
}

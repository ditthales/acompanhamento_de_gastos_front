import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';

/** Lê `nome=valor` do fragmento (`#convite=abc`). `null` se não existe ou está vazio. */
export function parseHashSecret(hash: string, name: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, '')).get(name)?.trim() || null;
}

/** Tira o fragmento da barra de endereço, sem criar entrada no histórico. */
function clearHash(): void {
  const { pathname, search } = window.location;
  window.history.replaceState(window.history.state, '', pathname + search);
}

/**
 * Código que chega no fragmento de um link (convite no FE-111, senha no FE-112, e-mail no FE-113).
 * O navegador não envia o fragmento ao servidor. Aqui ele sai da barra de endereço e do histórico
 * assim que a tela abre, e o código fica só na memória da tela. Abrir outro link na mesma aba
 * troca o código.
 */
export function useHashSecret(name: string) {
  const location = useLocation();
  const [seen, setSeen] = useState(location);
  const [secret, setSecret] = useState(() => parseHashSecret(location.hash, name));
  if (seen !== location) {
    setSeen(location);
    const next = parseHashSecret(location.hash, name);
    if (next) setSecret(next);
  }
  useEffect(() => {
    if (parseHashSecret(window.location.hash, name)) clearHash();
  }, [location, name]);
  return [secret, setSecret] as const;
}

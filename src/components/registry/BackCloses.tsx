import { useEffect, useEffectEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';

const historyIndex = () => (window.history.state as { idx?: number } | null)?.idx ?? 0;

/**
 * Enquanto está na tela, o gesto de voltar do celular fecha o painel em vez de sair da tela com o que foi
 * digitado (FE-151). Para painéis que não estão na URL: põe no histórico uma posição com o mesmo endereço,
 * e a tira ao fechar de outro jeito.
 */
export function BackCloses({ onBack }: { onBack: () => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const close = useEffectEvent(onBack);
  const push = useEffectEvent(() =>
    navigate(location, { state: location.state as unknown, preventScrollReset: true }),
  );

  useEffect(() => {
    let mine: number | null = null;
    // Num `setTimeout` para o `StrictMode`, que monta duas vezes, não deixar duas posições.
    const timer = setTimeout(() => {
      mine = historyIndex() + 1;
      void push();
    }, 0);
    const onPop = () => {
      if (mine === null || historyIndex() >= mine) return;
      mine = null;
      close();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('popstate', onPop);
      // Saiu por um link do painel: a posição já não é a de cima, e fica.
      if (mine !== null && historyIndex() === mine) window.history.back();
    };
  }, []);
  return null;
}

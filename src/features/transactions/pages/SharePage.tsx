import { Navigate, useSearchParams } from 'react-router';
import { NEW_TRANSACTION_DIALOG } from '../components/TransactionDialog';
import { parseShared, type SharedState } from '../lib/parse-shared';

/**
 * `/compartilhar?title=…&text=…&url=…` (FE-155): o que veio de outro app, no Android. Abre o lançamento novo
 * preenchido, no ciclo atual, e tira o texto do endereço e do histórico.
 */
export function SharePage() {
  const [params] = useSearchParams();
  const shared = parseShared({
    title: params.get('title'),
    text: params.get('text'),
    url: params.get('url'),
  });
  return (
    <Navigate
      to={`/?dialog=${NEW_TRANSACTION_DIALOG}`}
      state={{ shared } satisfies SharedState}
      replace
    />
  );
}

import { useEffect, useState } from 'react';
import { errorMessage } from '@/api/errors';
import { useSession } from '@/features/auth/session';
import { t } from '@/i18n/pt-BR';
import { todayIn, type CycleBadgeKind } from '@/lib/dates';
import { PDF_TYPE } from '@/lib/pdf/type';
import { cycleDocument, cycleFilename } from '../cycle-pdf/document';
import { CycleChangedError, fetchCycle } from '../cycle-pdf/fetch';

export type CyclePdf =
  | { status: 'preparing' }
  /** `badge` é o do papel: a tela podia estar com um selo antigo. */
  | { status: 'ready'; file: File; badge: CycleBadgeKind }
  | { status: 'error'; message: string };

const PREPARING: CyclePdf = { status: 'preparing' };

function failure(error: unknown): string {
  if (!navigator.onLine) return t('cycles.pdf.dialog.offline');
  if (error instanceof CycleChangedError) return error.message;
  return `${t('cycles.pdf.dialog.error')} ${errorMessage(error)}`;
}

/**
 * Prepara o PDF do ciclo (FE-179) enquanto `enabled`, para o toque no botão já encontrar o arquivo: a
 * folha de compartilhar do iPhone só abre logo depois de um toque. Desligar cancela as buscas, e ligar de
 * novo prepara outro, porque o papel leva a hora da emissão. Fora do TanStack Query de propósito: nada
 * daqui pode ficar em cache. Mudar `version` também refaz.
 */
export function useCyclePdf(
  cycleId: string,
  { enabled, version }: { enabled: boolean; version: string },
): { pdf: CyclePdf; retry: () => void } {
  const { workspaceId, user } = useSession();
  const viewerName = user?.display_name ?? '';
  const timeZone = user?.timezone;
  const [pdf, setPdf] = useState<CyclePdf>(PREPARING);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled || !workspaceId) return;
    const abort = new AbortController();
    // Só o `signal` diz se foi cancelado: o erro do cancelamento muda conforme o navegador.
    const settle = (next: CyclePdf) => {
      if (!abort.signal.aborted) setPdf(next);
    };

    const prepare = async (): Promise<CyclePdf> => {
      // A biblioteca começa a baixar junto com os dados.
      const [{ drawCycle }, data] = await Promise.all([
        import('../cycle-pdf/render'),
        fetchCycle(workspaceId, cycleId, abort.signal),
      ]);
      if (abort.signal.aborted) return PREPARING;
      const now = new Date();
      const content = cycleDocument({ data, viewerName, timeZone, now });
      const name = cycleFilename({
        cycle: content.cycle,
        badge: content.badge,
        today: todayIn(timeZone, now),
      });
      const file = new File([drawCycle(content)], name, { type: PDF_TYPE });
      return { status: 'ready', file, badge: content.badge };
    };
    prepare().then(settle, (error: unknown) =>
      settle({ status: 'error', message: failure(error) }),
    );

    return () => {
      abort.abort();
      setPdf(PREPARING);
    };
  }, [enabled, workspaceId, cycleId, version, attempt, viewerName, timeZone]);

  return { pdf, retry: () => setAttempt((n) => n + 1) };
}

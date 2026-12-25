import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/features/auth/session';
import { todayIn } from '@/lib/dates';
import { statementDocument, statementFilename } from '../statement-pdf/document';
import { usePeopleList } from './usePeople';
import { personBalancesQuery, personCycleDetailQuery } from './usePersonBalances';

export const PDF_TYPE = 'application/pdf';

export interface StatementPdfOptions {
  /** Entram também os ciclos zerados, como na tela. */
  includeZero: boolean;
  /** Só este ciclo, zerado ou não. */
  cycleId?: string;
}

/**
 * Monta o PDF do extrato (FE-137) no próprio aparelho. Os itens vêm do mesmo cache da tela, um pedido
 * por ciclo que ainda não foi aberto; se algum falhar, não há arquivo.
 */
export function useStatementPdf(personId: string, { includeZero, cycleId }: StatementPdfOptions) {
  const queryClient = useQueryClient();
  const { workspaceId, user } = useSession();
  const self = usePeopleList().data?.find((p) => p.is_self);

  return useMutation({
    mutationFn: async (): Promise<File> => {
      const ws = workspaceId!;
      // A biblioteca começa a baixar junto com os dados, para o toque ainda valer na hora de compartilhar.
      const [{ drawStatement }, balances] = await Promise.all([
        import('../statement-pdf/render'),
        queryClient.fetchQuery(
          personBalancesQuery(ws, personId, includeZero || cycleId !== undefined),
        ),
      ]);
      const cycles = balances.cycles.filter((c) => !cycleId || c.cycle_id === cycleId);
      const details = await Promise.all(
        cycles.map(async ({ cycle_id }) => {
          const { detail } = await queryClient.fetchQuery(
            personCycleDetailQuery(ws, personId, cycle_id),
          );
          return [cycle_id, detail!] as const;
        }),
      );
      const today = todayIn(user?.timezone);
      const content = statementDocument({
        balances,
        details: new Map(details),
        selfName: self?.name ?? user?.display_name ?? '',
        today,
        cycleId,
      });
      const name = statementFilename({
        name: balances.person.name,
        cycle: cycleId && cycles[0]?.label,
        today,
      });
      return new File([drawStatement(content)], name, { type: PDF_TYPE });
    },
  });
}

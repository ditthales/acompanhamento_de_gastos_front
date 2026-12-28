import type { ComponentType } from 'react';
import { Navigate, type RouteObject } from 'react-router';
import { RegistersLayout } from '@/components/registry/RegistersLayout';
import { SwitchAccountPage } from '@/features/auth/pages/SwitchAccountPage';
import { RequireAnonymous, RequireAuth } from '@/features/auth/guards';
import { CycleOutlet } from '@/features/cycles/CycleOutlet';
import { WorkspaceBoundary } from '@/features/workspace/WorkspaceBoundary';
import { SwitchWorkspacePage } from '@/features/workspace/pages/SwitchWorkspacePage';
import { AccountDeletedPage } from '@/features/settings/pages/AccountDeletedPage';
import { AppErrorBoundary, PageErrorBoundary } from './ErrorBoundary';
import { Layout } from './Layout';
import { HomeRedirect, NotFoundPage, RouteFallback } from './pages';

/**
 * Tela carregada sob demanda (#42): cada página vira um chunk próprio, baixado na primeira vez
 * que a rota abre. Enquanto o chunk chega, a navegação fica "loading" (barra no topo do
 * `Layout`); no primeiro acesso direto à URL, aparece o `RouteFallback`.
 */
function page<M>(load: () => Promise<M>, pick: (module: M) => ComponentType) {
  return async () => ({ Component: pick(await load()) });
}

/** Erros (FE-104) param no nível mais perto: na tela, com o menu inteiro, ou no app todo. */
export const routes: RouteObject[] = [
  {
    errorElement: <AppErrorBoundary />,
    hydrateFallbackElement: <RouteFallback />,
    children: [
      {
        element: <RequireAnonymous />,
        hydrateFallbackElement: <RouteFallback />,
        children: [
          {
            path: 'entrar',
            lazy: page(
              () => import('@/features/auth/pages/SignInPage'),
              (m) => m.SignInPage,
            ),
          },
          {
            path: 'cadastro',
            lazy: page(
              () => import('@/features/auth/pages/SignUpPage'),
              (m) => m.SignUpPage,
            ),
          },
        ],
      },
      // Fora dos guardas e do `Layout`: a tela de uma conta sai antes de a outra entrar (FE-173).
      { path: 'trocar-conta/:userId', element: <SwitchAccountPage /> },
      // Links do e-mail, fora do `RequireAnonymous`: servem a quem está logado também (FE-112, FE-113).
      {
        path: 'confirmar-email',
        lazy: page(
          () => import('@/features/auth/pages/VerifyEmailPage'),
          (m) => m.VerifyEmailPage,
        ),
      },
      {
        path: 'esqueci-a-senha',
        lazy: page(
          () => import('@/features/auth/pages/ForgotPasswordPage'),
          (m) => m.ForgotPasswordPage,
        ),
      },
      {
        path: 'redefinir-senha',
        lazy: page(
          () => import('@/features/auth/pages/ResetPasswordPage'),
          (m) => m.ResetPasswordPage,
        ),
      },
      // Fora dos dois guardas: abre com e sem login, e a sessão começa nela (FE-142).
      {
        path: 'convite',
        lazy: page(
          () => import('@/features/members/pages/AcceptInvitePage'),
          (m) => m.AcceptInvitePage,
        ),
      },
      // Sem `lazy`: a conta já foi excluída, e a despedida não pode depender de mais um download.
      { path: 'conta-excluida', element: <AccountDeletedPage /> },
      {
        element: <RequireAuth />,
        hydrateFallbackElement: <RouteFallback />,
        children: [
          {
            element: <WorkspaceBoundary />,
            children: [
              { index: true, element: <HomeRedirect /> },
              // Os endereços do ícone, no Android: atalho e "Compartilhar" (FE-155).
              { path: 'ir/lancamentos', element: <HomeRedirect section="lancamentos" /> },
              {
                path: 'compartilhar',
                lazy: page(
                  () => import('@/features/transactions/pages/SharePage'),
                  (m) => m.SharePage,
                ),
              },
              // Fora do `Layout`: a tela do espaço anterior sai antes de a sessão trocar (FE-140).
              { path: 'trocar-espaco/:workspaceId', element: <SwitchWorkspacePage /> },
              {
                path: 'bem-vindo',
                lazy: page(
                  () => import('@/features/onboarding/pages/WelcomePage'),
                  (m) => m.WelcomePage,
                ),
              },
              // Sem o menu: quem chega vem de outro site, e só há uma coisa a decidir (FE-123).
              {
                path: 'autorizar',
                lazy: page(
                  () => import('@/features/agents/pages/AuthorizePage'),
                  (m) => m.AuthorizePage,
                ),
              },
              {
                element: <Layout />,
                children: [
                  {
                    errorElement: <PageErrorBoundary />,
                    children: [
                      {
                        path: 'ciclos',
                        lazy: page(
                          () => import('@/features/cycles/pages/CyclesPage'),
                          (m) => m.CyclesPage,
                        ),
                      },
                      {
                        path: 'ciclos/:cycleId',
                        element: <CycleOutlet />,
                        children: [
                          {
                            index: true,
                            lazy: page(
                              () => import('@/features/dashboard/pages/CycleDashboardPage'),
                              (m) => m.CycleDashboardPage,
                            ),
                          },
                          {
                            path: 'lancamentos',
                            lazy: page(
                              () => import('@/features/transactions/pages/TransactionsPage'),
                              (m) => m.TransactionsPage,
                            ),
                          },
                        ],
                      },
                      {
                        path: 'busca',
                        lazy: page(
                          () => import('@/features/transactions/pages/SearchPage'),
                          (m) => m.SearchPage,
                        ),
                      },
                      {
                        path: 'comparar',
                        lazy: page(
                          () => import('@/features/reports/pages/ComparePage'),
                          (m) => m.ComparePage,
                        ),
                      },
                      {
                        path: 'prestacoes',
                        lazy: page(
                          () => import('@/features/installments/pages/InstallmentsPage'),
                          (m) => m.InstallmentsPage,
                        ),
                      },
                      {
                        path: 'prestacoes/projecao',
                        lazy: page(
                          () => import('@/features/installments/pages/ProjectionPage'),
                          (m) => m.ProjectionPage,
                        ),
                      },
                      {
                        path: 'prestacoes/credores',
                        lazy: page(
                          () => import('@/features/installments/pages/CreditorsPage'),
                          (m) => m.CreditorsPage,
                        ),
                      },
                      {
                        path: 'prestacoes/:planId',
                        lazy: page(
                          () => import('@/features/installments/pages/InstallmentPlanPage'),
                          (m) => m.InstallmentPlanPage,
                        ),
                      },
                      {
                        path: 'pessoas',
                        lazy: page(
                          () => import('@/features/people/pages/PeoplePage'),
                          (m) => m.PeoplePage,
                        ),
                      },
                      {
                        path: 'pessoas/:personId',
                        lazy: page(
                          () => import('@/features/people/pages/PersonStatementPage'),
                          (m) => m.PersonStatementPage,
                        ),
                      },
                      {
                        path: 'o-que-devo',
                        lazy: page(
                          () => import('@/features/debts/pages/DebtsPage'),
                          (m) => m.DebtsPage,
                        ),
                      },
                      {
                        path: 'o-que-devo/:personId',
                        lazy: page(
                          () => import('@/features/debts/pages/DebtPage'),
                          (m) => m.DebtPage,
                        ),
                      },
                      {
                        path: 'reservas',
                        lazy: page(
                          () => import('@/features/goals/pages/GoalsPage'),
                          (m) => m.GoalsPage,
                        ),
                      },
                      {
                        path: 'reservas/:goalId',
                        lazy: page(
                          () => import('@/features/goals/pages/GoalPage'),
                          (m) => m.GoalPage,
                        ),
                      },
                      {
                        path: 'pre-pagos',
                        lazy: page(
                          () => import('@/features/prepaid/pages/PrepaidCardsPage'),
                          (m) => m.PrepaidCardsPage,
                        ),
                      },
                      {
                        path: 'pre-pagos/:cardId',
                        lazy: page(
                          () => import('@/features/prepaid/pages/PrepaidCardPage'),
                          (m) => m.PrepaidCardPage,
                        ),
                      },
                      {
                        path: 'cadastros',
                        element: <RegistersLayout />,
                        children: [
                          { index: true, element: <Navigate to="contas" replace /> },
                          {
                            path: 'contas',
                            lazy: page(
                              () => import('@/features/accounts/pages/AccountsPage'),
                              (m) => m.AccountsPage,
                            ),
                          },
                          {
                            path: 'categorias',
                            lazy: page(
                              () => import('@/features/categories/pages/CategoriesPage'),
                              (m) => m.CategoriesPage,
                            ),
                          },
                          {
                            path: 'orcamentos',
                            lazy: page(
                              () => import('@/features/budgets/pages/BudgetsPage'),
                              (m) => m.BudgetsPage,
                            ),
                          },
                          {
                            path: 'divisao',
                            lazy: page(
                              () => import('@/features/split-rules/pages/SplitRulesPage'),
                              (m) => m.SplitRulesPage,
                            ),
                          },
                          {
                            path: 'recorrentes',
                            lazy: page(
                              () => import('@/features/recurring/pages/RecurringPage'),
                              (m) => m.RecurringPage,
                            ),
                          },
                          { path: '*', element: <NotFoundPage /> },
                        ],
                      },
                      {
                        path: 'configuracoes',
                        lazy: page(
                          () => import('@/features/settings/pages/SettingsPage'),
                          (m) => m.SettingsPage,
                        ),
                      },
                      {
                        path: 'configuracoes/agentes',
                        lazy: page(
                          () => import('@/features/agents/pages/AgentsPage'),
                          (m) => m.AgentsPage,
                        ),
                      },
                      {
                        path: 'configuracoes/membros',
                        lazy: page(
                          () => import('@/features/members/pages/MembersPage'),
                          (m) => m.MembersPage,
                        ),
                      },
                      {
                        path: 'configuracoes/historico',
                        lazy: page(
                          () => import('@/features/audit/pages/AuditPage'),
                          (m) => m.AuditPage,
                        ),
                      },
                      { path: '*', element: <NotFoundPage /> },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
];

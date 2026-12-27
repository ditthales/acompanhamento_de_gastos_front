import {
  Button,
  Center,
  Container,
  Group,
  Loader,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from '@mantine/core';
import { IconCheck } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { errorMessage } from '@/api/errors';
import { UserMenu } from '@/app/UserMenu';
import { toast } from '@/components/Toast';
import { useCan } from '@/features/auth/guards';
import { useSession } from '@/features/auth/session';
import {
  useShowsSwitcher,
  WorkspaceSwitcher,
} from '@/features/workspace/components/WorkspaceSwitcher';
import { useDebtsOnly } from '@/features/debts/hooks/useDebts';
import { t } from '@/i18n/pt-BR';
import classes from '../components/Onboarding.module.css';
import { useOnboardingProgress } from '../hooks/useOnboardingProgress';
import {
  firstPending,
  readSkipped,
  visibleSteps,
  writeSkipped,
  type StepCounts,
  type StepId,
} from '../lib/progress';
import { AccountsStep } from '../steps/AccountsStep';
import { FirstCycleStep } from '../steps/FirstCycleStep';
import { PeopleStep } from '../steps/PeopleStep';
import { RecurringStep } from '../steps/RecurringStep';
import { SplitRuleStep } from '../steps/SplitRuleStep';

const STEP_COMPONENTS = {
  accounts: AccountsStep,
  people: PeopleStep,
  split: SplitRuleStep,
  recurring: RecurringStep,
};

/**
 * `/bem-vindo` (FE-014): da conta vazia ao primeiro ciclo aberto. Quem já tem ciclo (ou só pode
 * ver) não passa por aqui.
 */
export function WelcomePage() {
  const { counts, cyclesCount, error, retry } = useOnboardingProgress();
  const canEdit = useCan('editor', { evenOffline: true });

  if (!canEdit) return <Navigate to="/ciclos" replace />;
  if (counts && cyclesCount !== undefined) {
    return <WelcomeFlow counts={counts} cyclesCount={cyclesCount} />;
  }
  if (error) {
    return (
      <Container size="xs" py="xl">
        <Stack gap="sm" align="flex-start">
          <Text role="alert">{errorMessage(error)}</Text>
          <Button variant="default" onClick={retry}>
            {t('actions.retry')}
          </Button>
        </Stack>
      </Container>
    );
  }
  return (
    <Center mih="100dvh" role="status" aria-live="polite">
      <Loader aria-label={t('app.loading')} />
    </Center>
  );
}

function WelcomeFlow({ counts, cyclesCount }: { counts: StepCounts; cyclesCount: number }) {
  const navigate = useNavigate();
  const { user, workspaceId } = useSession();
  const showsSwitcher = useShowsSwitcher();
  const debtsOnly = useDebtsOnly();
  // Decidido ao abrir: o ciclo criado no último passo navega sozinho para o painel dele.
  const [hadCycles] = useState(cyclesCount > 0);
  const [skipped, setSkipped] = useState(() => readSkipped(workspaceId));
  // Ao abrir ou recarregar, o primeiro passo vazio; depois, só muda quando o usuário avança.
  const [current, setCurrent] = useState<StepId>(() => firstPending(counts, skipped));
  const titleRef = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // Trocar de passo leva o foco ao título, para o leitor de tela anunciar.
  useEffect(() => {
    if (moved.current) titleRef.current?.focus();
  }, [current]);

  if (hadCycles) return <Navigate to="/" replace />;

  const steps = visibleSteps(counts);
  const index = steps.indexOf(current);
  const go = (step: StepId) => {
    moved.current = true;
    setCurrent(step);
  };
  const back = () => go(steps[index - 1]!);
  const skip = () => {
    const next = [...new Set([...skipped, current])];
    setSkipped(next);
    writeSkipped(workspaceId, next);
    go(steps[index + 1]!);
  };
  // Quem só via o que deve veio por escolha: volta para a conta, e não para um espaço vazio (FE-143).
  const later = () => {
    if (debtsOnly) return void navigate('/o-que-devo');
    toast.success(t('onboarding.laterToast'));
    void navigate('/ciclos');
  };

  const detail = (step: StepId): string | null => {
    if (step === 'cycle') return null;
    const count = counts[step];
    if (count === 0) return skipped.includes(step) ? t('onboarding.skipped') : null;
    return count === 1
      ? t(`onboarding.${step}.countOne`)
      : t(`onboarding.${step}.count`, { count });
  };

  let content;
  if (current === 'cycle') {
    content = <FirstCycleStep onBack={back} />;
  } else {
    const Step = STEP_COMPONENTS[current];
    content = (
      <Step
        footer={
          <Group justify="space-between">
            {index > 0 ? (
              <Button variant="default" onClick={back}>
                {t('onboarding.back')}
              </Button>
            ) : (
              <span />
            )}
            {counts[current] > 0 ? (
              <Button onClick={() => go(steps[index + 1]!)}>{t('onboarding.next')}</Button>
            ) : (
              <Button variant="default" onClick={skip}>
                {t('onboarding.skip')}
              </Button>
            )}
          </Group>
        }
      />
    );
  }

  return (
    <>
      <header className={classes.header}>
        {/* Um espaço novo começa aqui (FE-140): o seletor é o caminho de volta para os outros. */}
        {showsSwitcher ? (
          <div style={{ minWidth: 0 }}>
            <WorkspaceSwitcher />
          </div>
        ) : (
          <Text fw={700} inherit>
            {t('app.name')}
          </Text>
        )}
        <Group gap="xs" wrap="nowrap" style={{ flexShrink: 0 }}>
          <Button variant="subtle" color="gray" px="xs" onClick={later}>
            {t(debtsOnly ? 'debts.backTo' : 'onboarding.later')}
          </Button>
          <UserMenu />
        </Group>
      </header>
      <main className={classes.main}>
        <Stack gap={4} className={classes.intro}>
          <Title order={1}>
            {user ? t('onboarding.title', { name: user.display_name }) : t('pages.welcome')}
          </Title>
          <Text c="dimmed" maw="60ch">
            {t('onboarding.intro')}
          </Text>
        </Stack>
        <nav aria-label={t('onboarding.steps')}>
          <ol className={classes.rail}>
            {steps.map((step, i) => {
              const done = step !== 'cycle' && counts[step] > 0;
              const info = detail(step);
              return (
                <li key={step}>
                  <UnstyledButton
                    className={classes.railStep}
                    aria-current={step === current ? 'step' : undefined}
                    data-done={done || undefined}
                    onClick={() => go(step)}
                  >
                    <span className={classes.marker} aria-hidden="true">
                      {done ? <IconCheck size={16} /> : i + 1}
                    </span>
                    <span className={classes.railText}>{t(`onboarding.${step}.short`)} </span>
                    {info && (
                      <span className={`${classes.railDetail} ${classes.railText}`}>{info}</span>
                    )}
                  </UnstyledButton>
                </li>
              );
            })}
          </ol>
        </nav>
        <section aria-labelledby="step-title">
          <Stack gap="lg">
            <Stack gap={4}>
              <Title
                order={2}
                size="h3"
                id="step-title"
                ref={titleRef}
                tabIndex={-1}
                className={classes.stepTitle}
              >
                {t(`onboarding.${current}.title`)}
              </Title>
              <Text c="dimmed">{t(`onboarding.${current}.body`)}</Text>
            </Stack>
            <div key={current}>{content}</div>
          </Stack>
        </section>
      </main>
    </>
  );
}

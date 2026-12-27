import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { appUpdate, watchForms } from '@/app/app-update';
import { watchKeyboard } from '@/app/keyboard';
import { preventPinchZoom } from '@/app/prevent-zoom';
import { toast } from '@/components/Toast';
import { t } from '@/i18n/pt-BR';
import { watchInstall } from '@/lib/install';
import { errorReporter } from '@/app/report-error';
// Valida as variáveis VITE_* no boot: sem elas o app nem renderiza.
import '@/config';

async function enableMocks(): Promise<void> {
  // A comparação direta com import.meta.env deixa o Vite remover o MSW do bundle de produção
  // quando os mocks estão desligados.
  if (import.meta.env.VITE_USE_MOCKS !== 'true') return;
  const { worker } = await import('@/test/browser');
  await worker.start({ onUnhandledFrame: 'bypass' });
}

const root = document.getElementById('root');
if (!root) throw new Error('Elemento #root não encontrado em index.html');

errorReporter.listen();
preventPinchZoom();
watchKeyboard();
watchForms();
watchInstall(() => toast.success(t('install.added')));
await enableMocks();
// Em desenvolvimento e com os mocks não há `sw.js`.
if (import.meta.env.PROD && import.meta.env.VITE_USE_MOCKS !== 'true') void appUpdate.start();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

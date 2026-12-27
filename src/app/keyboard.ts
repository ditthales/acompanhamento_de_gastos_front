/**
 * Teclado do celular (FE-151). Marca `data-keyboard` no `html` enquanto ele cobre a tela, com a parte que
 * sobrou em `--visible-top` e `--visible-height` (`safe-area.css`). E dá sentido à tecla de confirmar: leva
 * ao próximo campo e, no último, envia o formulário.
 */

/** Menos que isto é a barra do navegador aparecendo e sumindo, e não o teclado. */
const KEYBOARD_MIN_HEIGHT = 120;

const NOT_TYPED = [
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'file',
  'range',
  'color',
  'image',
];

function isField(element: unknown): element is HTMLInputElement | HTMLTextAreaElement {
  if (element instanceof HTMLTextAreaElement) return true;
  return (
    element instanceof HTMLInputElement &&
    element.type !== 'hidden' &&
    !NOT_TYPED.includes(element.type)
  );
}

/** Lista de opções: a tecla escolhe a opção, e não sai do campo. */
const isPicker = (field: Element) =>
  field.getAttribute('aria-haspopup') === 'listbox' || field.getAttribute('role') === 'combobox';

function isReachable(field: Element): boolean {
  if (field.matches(':disabled') || field.closest('[hidden], [inert]')) return false;
  // O jsdom não tem `checkVisibility`.
  return typeof field.checkVisibility === 'function' ? field.checkVisibility() : true;
}

function nextField(field: HTMLInputElement | HTMLTextAreaElement) {
  const fields = [...(field.form?.elements ?? [])].filter(isField);
  return fields.slice(fields.indexOf(field) + 1).find(isReachable);
}

/** Campo de uma linha, num formulário, sem uma tecla já escolhida na tela. */
const usesEnter = (target: EventTarget | null): target is HTMLInputElement =>
  target instanceof HTMLInputElement &&
  isField(target) &&
  target.form !== null &&
  !isPicker(target) &&
  (!target.hasAttribute('enterkeyhint') || target.dataset.enterKey !== undefined);

function labelEnterKey(event: Event) {
  if (!usesEnter(event.target)) return;
  event.target.dataset.enterKey = '';
  event.target.setAttribute('enterkeyhint', nextField(event.target) ? 'next' : 'done');
}

function onEnter(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.defaultPrevented || event.isComposing) return;
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  if (!usesEnter(event.target) || event.target.dataset.enterKey === undefined) return;
  const next = nextField(event.target);
  if (!next) return;
  event.preventDefault();
  next.focus();
}

function watchVisibleArea(viewport: VisualViewport) {
  const root = document.documentElement;
  const update = () => {
    const typing = isField(document.activeElement);
    const open = typing && window.innerHeight - viewport.height > KEYBOARD_MIN_HEIGHT;
    if (!open) {
      delete root.dataset.keyboard;
      return;
    }
    root.style.setProperty('--visible-top', `${viewport.offsetTop}px`);
    root.style.setProperty('--visible-height', `${viewport.height}px`);
    if (root.dataset.keyboard !== undefined) return;
    root.dataset.keyboard = '';
    // O diálogo encolheu: o campo pode ter ficado para fora.
    document.activeElement?.scrollIntoView({ block: 'nearest' });
  };
  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
  document.addEventListener('focusin', update);
  // O teclado se fecha pelo próprio botão dele, sem o campo perder o foco: aí é o `resize` que avisa.
  document.addEventListener('focusout', () => requestAnimationFrame(update));
}

/** Só em telas de toque. Devolve se ligou. */
export function watchKeyboard(): boolean {
  if (!window.matchMedia('(pointer: coarse)').matches) return false;
  // O rótulo da tecla precisa existir antes de o teclado abrir.
  document.addEventListener('pointerdown', labelEnterKey, { passive: true });
  document.addEventListener('focusin', labelEnterKey);
  document.addEventListener('keydown', onEnter);
  if (window.visualViewport) watchVisibleArea(window.visualViewport);
  return true;
}

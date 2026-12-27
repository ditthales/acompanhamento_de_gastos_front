import { saveFile } from './save-file';

/**
 * Como um arquivo sai do app neste aparelho (FE-137): pela folha de compartilhar no celular e no tablet,
 * por download no computador. O computador também pode ter folha de compartilhar, mas lá o que se
 * espera é o arquivo na pasta de downloads. `name`: o Chrome do Android decide também pela extensão.
 */
export function canShareFiles(type: string, name = 'arquivo'): boolean {
  if (!window.matchMedia('(pointer: coarse)').matches) return false;
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  return navigator.canShare({ files: [new File([''], name, { type })] });
}

/**
 * - `shared` e `saved`: entregue;
 * - `cancelled`: a pessoa fechou a folha;
 * - `needs_tap`: o navegador só abre a folha logo depois de um toque, e o preparo do arquivo demorou.
 *   Chame de novo num toque novo.
 */
export type DeliveryResult = 'shared' | 'saved' | 'cancelled' | 'needs_tap';

export async function deliverFile(file: File): Promise<DeliveryResult> {
  if (!canShareFiles(file.type, file.name)) {
    saveFile(file, file.name);
    return 'saved';
  }
  try {
    // Só o arquivo: com título ou texto, alguns apps mandam uma mensagem a mais.
    await navigator.share({ files: [file] });
    return 'shared';
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
    if (error instanceof DOMException && error.name === 'NotAllowedError') return 'needs_tap';
    throw error;
  }
}

import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockSharing, unmockSharing } from '@/test/sharing';
import { saveFile } from '../save-file';
import { canShareFiles, deliverFile } from '../share-file';

vi.mock('../save-file', () => ({ saveFile: vi.fn() }));
afterEach(() => {
  unmockSharing();
  vi.mocked(saveFile).mockClear();
});

const file = new File(['%PDF'], 'extrato.pdf', { type: 'application/pdf' });

describe('deliverFile (FE-137)', () => {
  it('no celular, abre a folha de compartilhar só com o arquivo', async () => {
    const share = mockSharing();
    expect(await deliverFile(file)).toBe('shared');
    expect(share).toHaveBeenCalledWith({ files: [file] });
    expect(saveFile).not.toHaveBeenCalled();
  });

  it('no computador baixa, mesmo que o navegador saiba compartilhar', async () => {
    const share = mockSharing({ touch: false });
    expect(canShareFiles(file.type)).toBe(false);
    expect(await deliverFile(file)).toBe('saved');
    expect(saveFile).toHaveBeenCalledWith(file, 'extrato.pdf');
    expect(share).not.toHaveBeenCalled();
  });

  it('celular que não compartilha arquivos baixa', async () => {
    mockSharing({ accepts: false });
    expect(await deliverFile(file)).toBe('saved');
    mockSharing();
    Reflect.deleteProperty(navigator, 'share');
    expect(await deliverFile(file)).toBe('saved');
  });

  it('fechar a folha não é erro; recusa por falta de toque pede outro; o resto é erro', async () => {
    const share = mockSharing();
    share.mockRejectedValueOnce(new DOMException('', 'AbortError'));
    expect(await deliverFile(file)).toBe('cancelled');
    share.mockRejectedValueOnce(new DOMException('', 'NotAllowedError'));
    expect(await deliverFile(file)).toBe('needs_tap');
    share.mockRejectedValueOnce(new TypeError('falhou'));
    await expect(deliverFile(file)).rejects.toThrow('falhou');
    expect(saveFile).not.toHaveBeenCalled();
  });
});

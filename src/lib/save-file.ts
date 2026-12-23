/** Entrega ao navegador um arquivo que já está na memória, como se fosse um link de download. */
export function saveFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  // O Safari lê o endereço um pouco depois do clique.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

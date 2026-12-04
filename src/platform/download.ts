export function downloadFile(content: BlobPart, type: string, extension: string, filename: string): void {
  const blob = content instanceof Blob ? content : new Blob([content], {type});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename + '.' + extension;
  try {
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

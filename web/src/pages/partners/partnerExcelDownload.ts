export function downloadPartnerExcel(file: {
  fileName?: string;
  contentType?: string;
  content?: string;
}): void {
  if (!file.fileName || !file.contentType || !file.content) {
    throw new Error('Excel 文件下载信息不完整');
  }
  const bytes = Uint8Array.from(atob(file.content), (char) =>
    char.charCodeAt(0),
  );
  const blob = new Blob([bytes], { type: file.contentType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.fileName;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    URL.revokeObjectURL(url);
  }
}

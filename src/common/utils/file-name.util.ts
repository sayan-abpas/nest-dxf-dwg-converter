/** Turns a user supplied file name into a safe base name (no path, no extension). */
export function safeBaseName(originalName: string): string {
  const name = originalName.split(/[\\/]/).pop() ?? '';
  const base = name
    .replace(/\.[^.]*$/, '')
    .replace(/[\u0000-\u001f<>:"|?*]/g, '_')
    .trim()
    .slice(0, 120);
  return base || 'drawing';
}

/**
 * Multer decodes multipart file names as latin1; browsers send UTF-8.
 * Recovers non-English (e.g. Hindi) file names.
 */
export function decodeUploadName(name: string): string {
  if ([...name].some((c) => c.charCodeAt(0) > 255)) return name;
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return decoded.includes('\uFFFD') ? name : decoded;
}

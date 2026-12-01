import path from 'node:path';

export const separarRaizes = (texto, plataforma = process.platform) => String(texto || '').split(plataforma === 'win32' ? path.win32.delimiter : path.posix.delimiter).filter(Boolean);
export const uidDaPlataforma = () => process.getuid?.() ?? 0;

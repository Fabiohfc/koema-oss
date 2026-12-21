import path from 'node:path';

export const separarRaizes = (texto, plataforma = process.platform) => String(texto || '').split(plataforma === 'win32' ? path.win32.delimiter : path.posix.delimiter).filter(Boolean);
// powershell.exe (5.1) aberto de dentro do PowerShell 7 herda o PSModulePath do 7 e não carrega Get-Acl/Get-CimInstance.
export const semPsModulePath = (amb = process.env) => Object.fromEntries(Object.entries(amb).filter(([k]) => k.toUpperCase() !== 'PSMODULEPATH'));
export const uidDaPlataforma = () => process.getuid?.() ?? 0;

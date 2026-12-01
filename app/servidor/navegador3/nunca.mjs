// NAV3 · domínios que o navegador do agente NUNCA acessa (D844): empresa e Microsoft 365. Vale no proxy (o proxy decide, não o navegador) e antes de qualquer lista de permitidos.
import { hostNorm } from '../comum_host.mjs';
export const NUNCA = Object.freeze(['empresa.example', 'sharepoint.com', 'onmicrosoft.com', 'microsoftonline.com', 'office.com', 'office365.com', 'microsoft.com', 'live.com', 'outlook.com', 'teams.microsoft.com']);
export const ehNunca = (host) => { const h = hostNorm(host); return NUNCA.some((p) => h === p || h.endsWith('.' + p)); };

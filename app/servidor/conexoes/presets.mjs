// Só documentos e opções do conector genérico. Nenhum cliente específico de provedor.
export const PRESETS_API = Object.freeze({
  microsoft: {
    nome: 'microsoft-graph', titulo: 'Microsoft Graph', base: 'https://graph.microsoft.com/v1.0',
    auth: { tipo: 'oauth2', oauth: { preset: 'microsoft', escopos: ['offline_access', 'Mail.Read', 'Calendars.Read', 'Files.Read'] } },
    documento: { openapi: '3.0.3', info: { title: 'Microsoft Graph · leituras comuns', version: '1.0' }, paths: {
      '/me/messages': { get: { operationId: 'listar_email', summary: 'Ler mensagens da sua caixa postal' } },
      '/me/events': { get: { operationId: 'listar_agenda', summary: 'Ler eventos do seu calendário' } },
      '/me/drive/root/children': { get: { operationId: 'listar_arquivos', summary: 'Ler a lista de arquivos da raiz do seu drive' } },
    } },
  },
  google: {
    nome: 'google-apis', titulo: 'Google APIs', base: 'https://www.googleapis.com',
    auth: { tipo: 'oauth2', oauth: { preset: 'google', escopos: ['https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/calendar.readonly', 'https://www.googleapis.com/auth/drive.metadata.readonly'] } },
    documento: { openapi: '3.0.3', info: { title: 'Google APIs · leituras comuns', version: '1.0' }, paths: {
      '/gmail/v1/users/me/messages': { get: { operationId: 'listar_email', summary: 'Ler a lista de mensagens da sua caixa postal' } },
      '/calendar/v3/calendars/primary/events': { get: { operationId: 'listar_agenda', summary: 'Ler eventos do calendário principal' } },
      '/drive/v3/files': { get: { operationId: 'listar_arquivos', summary: 'Ler metadados dos arquivos do seu drive' } },
    } },
  },
});

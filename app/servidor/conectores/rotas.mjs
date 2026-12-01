// Onda 18 · Rotas dos conectores (arquivos, e-mail, agenda). Leitura = GET; escrita = POST com
// confirmação (cartão). Nenhuma rota devolve credencial.
import { slack, discord } from '../canais/conectores.mjs';
import { cofreDeMemoria, cofreDoSistema } from '../cofre/cofre.mjs';
import { recusa, exigeConfirmacao } from '../onda2/comum.mjs';

export const P = '/api/k/conectores';
// Onda 19d (seção 10, item 6) · o que a tela de conectores mostra dos canais que NÃO são ligados por ela: estado e permissão que cada um
// exige. Slack e Discord seguem desligados de fábrica (a chave é do servidor, por variável de ambiente; a tela só lê o estado).
const CANAIS = [
  { id: 'slack', nome: 'Slack', conector: slack, permissao: 'Token de bot (começa por xoxb) com os escopos channels:history, para ler as mensagens dos canais em que o bot está, e chat:write, para enviar.' },
  { id: 'discord', nome: 'Discord', conector: discord, permissao: 'Token de bot com as permissões Ver canal, Ler histórico de mensagens e Enviar mensagens.' },
];
// Microsoft 365 e Teams: NÃO construído. Fonte do motivo: servidor/onda3/CALENDARIO_BLOQUEIO.md (medição de 12/11/2026).
export const DEPENDE_DO_TI = Object.freeze([{ id: 'm365', nome: 'Microsoft 365 e Teams', estado: 'depende do TI',
  motivo: 'Bloqueado pelo tenant da empresa. Medido em 12/11/2026: ler a agenda com o acesso que existe nesta máquina devolveu 403 (falta a permissão Calendars.Read), e o aplicativo registrado só alcança um site do SharePoint; caixa postal ficou fora do combinado com o TI. Teams não foi testado e precisa do mesmo tipo de liberação.',
  falta: 'Um pedido ao TI: permissão delegada com o seu consentimento, ou política de acesso restrita à sua caixa. O app não guarda credencial da Microsoft enquanto isso não existir.' }]);
export async function estadoDosCanais({ cofre, preferencia = null } = {}) {
  cofre ??= process.env.KOEMA_UI_DADOS ? cofreDeMemoria() : undefined; // ensaio sem cofre explícito: nunca o chaveiro de quem roda
  return Promise.all(CANAIS.map(async ({ id, nome, conector, permissao }) => {
    const e = await conector.estado({ ...(cofre ? { cofre } : {}), preferencia }).catch(() => ({ ligado: false, tem_token: false, motivo: 'estado não lido' }));
    return { id, nome, ligado: e.ligado === true, tem_token: e.tem_token === true, motivo: e.ligado ? null : e.motivo ?? null, permissao, de_fabrica: 'desligado' };
  }));
}
// D683 · "Ligar" combina os dois passos possíveis numa chamada só: se o token já está no cofre, só liga a
// preferência; se não está, exige o token no mesmo pedido (a tela manda os dois juntos) e guarda os dois.
// Nunca reinicia o processo nem toca em variável de ambiente — é por isso que existe (ver topo do arquivo
// canais/conectores.mjs). `cofre` é injetável (ensaio nunca usa o cofre de quem roda, igual ao resto do arquivo).
export async function ligarCanal(corpo = {}, { preferencia, cofre } = {}) {
  cofre ??= process.env.KOEMA_UI_DADOS ? cofreDeMemoria() : cofreDoSistema();
  if (!preferencia) recusa(503, 'preferência de canais não configurada nesta instância');
  const item = CANAIS.find((x) => x.id === corpo.id);
  if (!item) recusa(400, 'canal desconhecido');
  const existente = await cofre.ler(item.id);
  if (existente.ok) {
    exigeConfirmacao(corpo, `Ligar o canal ${item.nome}: a Koema passa a poder ler as mensagens dele (o token já está no cofre). Enviar mensagem continua pedindo confirmação na hora.`);
  } else {
    const token = typeof corpo.token === 'string' ? corpo.token.trim() : '';
    if (!token || token.length < 8 || token.length > 400 || /\s/.test(token)) recusa(400, 'cole o token do bot: de 8 a 400 caracteres, sem espaço');
    exigeConfirmacao(corpo, `Ligar o canal ${item.nome} com o token colado agora: ele vai para o cofre do sistema (nunca em arquivo nem em variável de ambiente); a Koema passa a poder ler as mensagens dele.`);
    const g = await cofre.guardar(item.id, token);
    if (!g.ok) recusa(503, `não consegui guardar o token no cofre (${g.motivo})`);
  }
  preferencia.gravar(item.id, true);
  return { feito: `canal ${item.nome} ligado`, id: item.id, ligado: true };
}
export async function desligarCanal(corpo = {}, { preferencia } = {}) {
  if (!preferencia) recusa(503, 'preferência de canais não configurada nesta instância');
  const item = CANAIS.find((x) => x.id === corpo.id);
  if (!item) recusa(400, 'canal desconhecido');
  exigeConfirmacao(corpo, `Desligar o canal ${item.nome}: a Koema para de ler as mensagens dele. O token continua guardado no cofre; religar não pede o token de novo.`);
  preferencia.gravar(item.id, false);
  return { feito: `canal ${item.nome} desligado`, id: item.id, ligado: false };
}
export function registrar(roteador, c, { preferencia = null, cofre } = {}) {
  roteador.leitura(`${P}/canais`, async () => ({ canais: await estadoDosCanais({ cofre, preferencia }), depende_do_ti: DEPENDE_DO_TI }));
  roteador.escrita(`${P}/canais/ligar`, (b) => ligarCanal(b, { preferencia, cofre }));
  roteador.escrita(`${P}/canais/desligar`, (b) => desligarCanal(b, { preferencia }));
  roteador.leitura(`${P}/lista`, () => c.listar());
  roteador.escrita(`${P}/ligar`, (b) => c.ligar(b));
  roteador.escrita(`${P}/desligar`, (b) => c.desligar(b));
  roteador.escrita(`${P}/modo`, (b) => c.modo(b));
  roteador.escrita(`${P}/remover`, (b) => c.remover(b));
  // Arquivos
  roteador.leitura(`${P}/arquivos/estado`, () => c.arquivos.estado());
  roteador.escrita(`${P}/arquivos/adicionar-raiz`, (b) => c.arquivos.adicionarRaiz(b));
  roteador.escrita(`${P}/arquivos/remover-raiz`, (b) => c.arquivos.removerRaiz(b));
  roteador.leitura(`${P}/arquivos/buscar`, (q) => c.arquivos.buscar(q));
  roteador.leitura(`${P}/arquivos/ler`, (q) => c.arquivos.ler(q));
  // E-mail
  roteador.leitura(`${P}/email/estado`, () => c.email.estado());
  roteador.escrita(`${P}/email/configurar`, (b) => c.email.configurar(b));
  roteador.escrita(`${P}/email/credencial`, (b) => c.email.guardarCredencial(b));
  roteador.escrita(`${P}/email/testar-leitura`, () => c.email.testarLeitura());
  roteador.escrita(`${P}/email/enviar`, (b) => c.email.enviar(b));
  // Agenda
  roteador.leitura(`${P}/agenda/estado`, () => c.agenda.estado());
  roteador.escrita(`${P}/agenda/configurar`, (b) => c.agenda.configurar(b));
  roteador.escrita(`${P}/agenda/credencial`, (b) => c.agenda.guardarCredencial(b));
  roteador.leitura(`${P}/agenda/ler`, () => c.agenda.ler());
  return c;
}

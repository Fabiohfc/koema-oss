// Onda 19d · "conectar por conversa": a pessoa diz o nome de um serviço e o app responde COMO chegar lá. Nada aqui conecta: devolve a
// proposta (o que é, o que faz, o que precisa, os passos de um clique) ou, sem servidor conhecido, o caminho do conector genérico de API.
// Nunca termina em "não é possível": toda resposta traz o próximo passo.
// A lista inicial vai embutida (funciona sem rede). ATENÇÃO: os endereços vêm da documentação pública de cada serviço e NÃO foram
// conferidos daqui (os testes só falam com 127.0.0.1): todos saem marcados "não testado" até alguém ligar um de verdade.
import { limpa } from '../onda2/comum.mjs';
import { PRESETS_API } from './presets.mjs';

const sem = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// transporte: 'http' (Streamable HTTP) · 'sse' (HTTP+SSE legado) · 'programa' (stdio)
export const INICIAL = Object.freeze([
  { id: 'notion', nome: 'Notion', sinonimos: ['notion'], faz: 'Buscar, ler e criar páginas e bancos de dados do Notion.', transporte: 'http', url: 'https://mcp.notion.com/mcp', auth: 'OAuth (login na página do Notion)', precisa: ['uma conta do Notion', 'aprovar o acesso na página deles'], testado: false },
  { id: 'linear', nome: 'Linear', sinonimos: ['linear'], faz: 'Ler e criar tarefas, projetos e comentários do Linear.', transporte: 'http', url: 'https://mcp.linear.app/mcp', auth: 'OAuth (login na página do Linear)', precisa: ['uma conta do Linear'], testado: false },
  { id: 'github', nome: 'GitHub', sinonimos: ['github', 'git hub'], faz: 'Ler repositórios, issues e pull requests; criar e comentar.', transporte: 'http', url: 'https://api.githubcopilot.com/mcp/', auth: 'token de acesso pessoal (Bearer) ou OAuth', precisa: ['um token de acesso pessoal do GitHub, de preferência só de leitura'], testado: false },
  { id: 'stripe', nome: 'Stripe', sinonimos: ['stripe'], faz: 'Consultar clientes, pagamentos e assinaturas; criar cobranças.', transporte: 'http', url: 'https://mcp.stripe.com', auth: 'OAuth ou chave restrita (Bearer)', precisa: ['uma chave RESTRITA do Stripe, só de leitura para começar'], testado: false },
  { id: 'hubspot', nome: 'HubSpot', sinonimos: ['hubspot', 'hub spot'], faz: 'Ler contatos, empresas e negócios do CRM.', transporte: 'http', url: 'https://mcp.hubspot.com', auth: 'OAuth', precisa: ['uma conta do HubSpot com acesso ao CRM'], testado: false },
  { id: 'asana', nome: 'Asana', sinonimos: ['asana'], faz: 'Ler e criar tarefas e projetos do Asana.', transporte: 'sse', url: 'https://mcp.asana.com/sse', auth: 'OAuth', precisa: ['uma conta do Asana'], testado: false },
  { id: 'atlassian', nome: 'Jira e Confluence (Atlassian)', sinonimos: ['jira', 'confluence', 'atlassian'], faz: 'Ler e criar issues do Jira e páginas do Confluence.', transporte: 'sse', url: 'https://mcp.atlassian.com/v1/sse', auth: 'OAuth', precisa: ['uma conta Atlassian com acesso ao site da empresa'], testado: false },
  { id: 'arquivos', nome: 'Pasta de arquivos', sinonimos: ['arquivos', 'pasta', 'filesystem', 'file system'], faz: 'Ler e gravar arquivos de UMA pasta que você escolher.', transporte: 'programa', comando: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem'], auth: 'nenhuma', precisa: ['escolher a pasta (um caminho) e ter o Node instalado'], testado: false },
]);
const GENERICO = { tipo: 'api', como: 'conector genérico de API',
  precisa: ['o endereço-base da API (ex.: https://api.empresa.com/v1)', 'o documento da API em JSON (openapi.json ou swagger.json): cole, envie o arquivo ou peça a quem cuida do sistema', 'a chave ou o token, se a API exigir (vai para o cofre)'],
  passos: ['Abra Configurações › MCP e conectores › Conectar uma API.', 'Cole o documento e informe o endereço e a credencial.', 'Leia o cartão da verificação (o que lê, o que muda, para onde vai o dado) e confirme.', 'Use “Testar”: o app faz uma leitura de verdade e diz o resultado.'] };

/** `guardadas()` → conexões MCP já guardadas no app; `apis()` → conectores de API já criados. Devolve sempre um próximo passo. */
export function criarConectar({ guardadas = () => ({}), apis = () => [], cache = () => [], inicial = INICIAL } = {}) {
  function propor({ servico } = {}) {
    const q = sem(servico).trim(); if (q.length < 2) return { achou: false, proximo_passo: 'Diga o nome do serviço (ex.: Notion, Outlook, o sistema de pedidos da empresa).' };
    const ja = [...Object.keys(guardadas() ?? {}).filter((n) => sem(n).includes(q)).map((n) => ({ tipo: 'mcp', nome: n })), ...apis().filter((a) => sem(`${a.nome} ${a.titulo ?? ''}`).includes(q)).map((a) => ({ tipo: 'api', nome: a.nome }))];
    if (ja.length) return { achou: true, ja_existe: ja, proximo_passo: `Já há ${ja.length === 1 ? 'uma conexão guardada' : 'conexões guardadas'} com esse nome (${ja.map((x) => x.nome).join(', ')}). Em Configurações › MCP e conectores dá para ligar, testar e ver por que está ligada assim.` };
    const preset = /microsoft|outlook|office|graph|google|gmail/.test(q) ? (/google|gmail/.test(q) ? 'google' : 'microsoft') : null;
    if (preset) return { achou: true, preset_api: preset, proposta: { nome: PRESETS_API[preset].titulo, o_que_faz: 'Leituras de e-mail, calendário e arquivos pelo conector genérico.', precisa: ['client_id próprio', 'consentimento dos escopos; se bloqueados, peça ao TI'], estado: 'não testado' }, proximo_passo: 'Abra Conectar uma API e escolha o preset. Informe o cliente, confira o cartão, entre e teste.' };
    let e = inicial.find((x) => x.sinonimos.some((s) => q.includes(sem(s)) || sem(s).includes(q)));
    if (!e) {
      const item = cache().find((i) => sem(`${i.nome} ${i.descricao}`).includes(q) && i.bloco);
      if (item) return { achou: true, proposta: { nome: item.nome, o_que_faz: limpa(item.descricao), precisa: ['conferir a origem e as permissões'], estado: 'não testado', bloco: item.bloco }, proximo_passo: 'Guarde a proposta, entre com a conta e ligue para verificar. Depois teste uma ferramenta de leitura.' };
    }
    if (!e) return { achou: false, servico: limpa(String(servico)).slice(0, 80), caminho: GENERICO,
      proximo_passo: `Não conheço um servidor pronto para "${limpa(String(servico)).slice(0, 80)}", mas dá para conectar pela API dele: preciso do endereço-base e do documento da API (openapi.json). Com isso eu gero o conector, mostro o que ele lê e o que muda, e você confirma.` };
    const atendido = true;
    return { achou: true, proposta: { id: e.id, nome: e.nome, o_que_faz: e.faz, onde: e.transporte === 'programa' ? 'roda um programa nesta máquina' : `fora desta máquina (${new URL(e.url).host}): o dado sai da máquina`, autenticacao: e.auth, precisa: e.precisa, estado: e.testado ? 'testado' : 'não testado',
      definicao: e.transporte === 'programa' ? { nome: e.id, tipo: 'local', comando: e.comando, args: e.args, variaveis: [] } : { nome: e.id, tipo: 'remoto', url: e.url },
      passos: atendido ? ['Guardar a conexão (entra desligada).', e.transporte === 'programa' ? 'Ligar: o app mostra o programa que vai rodar e roda a verificação.' : 'Consentir (o texto diz para onde o dado vai) e entrar com a sua conta ou colar o token.', 'Ligar: a verificação lê as ferramentas e diz o que pode ler e o que pode mudar; o que muda nasce desligado.', 'Testar: o app faz uma chamada de verdade e diz o resultado.'] : [] },
      ...(atendido ? {} : { limite: 'Este serviço publica o servidor no transporte antigo (HTTP+SSE), que o app ainda não atende.', caminho: GENERICO }),
      proximo_passo: atendido ? `Posso preparar a conexão com ${e.nome}: abra Configurações › MCP e conectores › Conectar um serviço e clique em "Guardar". Nada liga sem o seu clique.` : `${e.nome} ainda não liga pelo servidor pronto. O caminho que funciona hoje é a API dele pelo conector genérico: preciso do endereço-base e do documento da API.` };
  }
  return { propor, inicial: () => inicial.map(({ id, nome, faz, transporte, auth, precisa, testado }) => ({ id, nome, o_que_faz: faz, transporte, autenticacao: auth, precisa, estado: testado ? 'testado' : 'não testado', atendido: true })),
    leituras: () => ({ conectar_servico: { descricao: 'Quando a pessoa pede para conectar, integrar ou ler dados de um serviço (Notion, Outlook, um sistema da empresa), diz COMO o app chega lá: o servidor pronto, se houver, ou o conector genérico de API, com o que é preciso e o próximo passo. Não conecta nada: quem conecta é a pessoa, com um clique por etapa.',
      parametros: { servico: { type: 'string', description: 'nome do serviço, como a pessoa disse' } }, obrigatorios: ['servico'], roda: (a) => propor(a), resumo: (r) => (r.achou ? (r.proposta ? `proposta: ${r.proposta.nome}` : 'já existe no app') : 'sem servidor pronto: caminho pela API') } }) };
}

export function registrarConectar(roteador, c, P = '/api/k/mcpc/conectar') {
  roteador.leitura(P, (q) => c.propor({ servico: q.get('servico') || '' }));
  roteador.leitura(`${P}/inicial`, () => ({ servicos: c.inicial() }));
  return c;
}

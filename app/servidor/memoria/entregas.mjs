// Inventário local de metadados. As únicas leituras de conteúdo são índices de conversas
// conhecidos. Lançadores, programas e documentos são identificados por nome e stat.
import fs from 'node:fs';
import path from 'node:path';
import { guardaFisicaDocumentos } from '../documentos/privacidade.mjs';
import { dentro } from '../documentos/montagens.mjs';
import { ehCredencial } from '../importacao/seguranca_memoria.mjs';
import { nomeProibido, realAteOndeExiste } from '../harness/ferramentas.mjs';
import { limpa, tenta } from '../onda2/comum.mjs';

const normal = texto => texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const palavras = texto => normal(texto).match(/[\p{L}\d]+/gu) || [];
const comuns = new Set(palavras('a o de do da das dos para por um uma uns umas meu minha esse essa aquele aquela que eu você Koema app aplicativo aplicação atalho programa script serviço arquivo pasta projeto computador máquina acessar acesso arruma arrumar arrume conserta conserte consertar corrige corrija reparar localize localiza localizar ache achar procure encontre buscar onde está estava ficou lembra lembrar lembro tinha criado criada criamos criou fez montou instalado instalada abrir funciona funcionando preciso queria quero pode favor'));
export function assuntoDaEntrega(texto) {
  if (typeof texto !== 'string') return [];
  const t = normal(texto);
  if (!/\b(apps?|aplicativos?|aplicac(?:ao|oes)|atalhos?|programas?|scripts?|servicos?|arquivos?|pastas?|projetos?)\b/.test(t) ||
      !/\b(arrum\w*|consert\w*|corrig\w*|corrij\w*|repar\w*|localiz\w*|ach[ae]\w*|encontr\w*|procur\w*|busc\w*|onde|lembr\w*|criou|criad[oa]s?|montou|fez|instal\w*)\b/.test(t)) return [];
  return [...new Set(palavras(t).filter(p => p.length > 1 && !comuns.has(p)))].slice(-12);
}

const idExterno = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const ignoradas = new Set(['node_modules', 'vendor', 'build', 'dist', 'target', '__pycache__', 'venv']);
const nomeSeguro = nome => nome.length <= 255 && !/[\p{C}⟦⟧\[\]<>]/u.test(nome) && limpa(nome) === nome && !ehCredencial(nome) && !nomeProibido(nome);

function caudaIndice(arquivo) {
  let fd;
  try {
    fd = fs.openSync(arquivo, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.nlink !== 1) return [];
    const bytes = Math.min(st.size, 128 * 1024), buf = Buffer.alloc(bytes);
    const n = fs.readSync(fd, buf, 0, bytes, st.size - bytes);
    const linhas = buf.toString('utf8', 0, n).split('\n');
    if (bytes < st.size) linhas.shift();
    return linhas.reverse();
  } catch { return []; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}

const INSTALADOS = [
  ['.local/share/applications', 'atalho', /\.desktop$/i],
  ['.local/bin', 'executável', /./],
  ['.config/systemd/user', 'serviço', /\.(service|timer)$/i],
];

function primeirasEntradas(p, teto) {
  let d;
  try {
    d = fs.opendirSync(p);
    const itens = [];
    for (let e; itens.length < teto && (e = d.readSync());) itens.push(e);
    return itens;
  } catch { return []; }
  finally { d?.closeSync(); }
}

// Recibo privado de primeira observação. O próprio nome é o índice, e o arquivo vazio
// nasce em uma operação exclusiva. Dois processos ou uma interrupção não deixam JSON parcial.
export function observarInstalados({ casa: home, dados }) {
  const casa = path.resolve(home);
  const watchers = new Map();
  let timer, fechado = false;
  function atualizar() {
    if (fechado) return;
    const privada = guardaFisicaDocumentos(), alvos = new Map();
    for (const [base, tipo, extensao] of INSTALADOS) {
      const p = path.join(casa, base);
      if (privada(p) || tenta(() => realAteOndeExiste(p), null) !== p) continue;
      let anc = p;
      while (anc !== casa && !fs.existsSync(anc)) anc = path.dirname(anc);
      const filtro = anc === p ? null : path.relative(anc,p).split(path.sep)[0];
      if (!alvos.has(anc)) alvos.set(anc, new Set());
      alvos.get(anc).add(filtro);
      if (anc !== p) continue;
      const destino = path.join(dados, 'inventario-instalado', tipo);
      if (tenta(() => realAteOndeExiste(destino), null) !== destino || privada(destino)) continue;
      for (const e of primeirasEntradas(p, 2048)) {
        if (!e.isFile() || !nomeSeguro(e.name) || !extensao.test(e.name)) continue;
        const arquivo = path.join(p,e.name);
        if (privada(arquivo) || (tipo === 'executável' && !tenta(() => fs.lstatSync(arquivo).mode & 0o111, false))) continue;
        const recibo = path.join(destino,e.name);
        if (fs.existsSync(recibo)) continue;
        try {
          fs.mkdirSync(destino,{recursive:true,mode:0o700});
          fs.closeSync(fs.openSync(recibo,'wx',0o600));
        } catch { /* concorrência ou dados indisponíveis: reconciliar na próxima observação */ }
      }
    }
    for (const [p,w] of watchers) if (!alvos.has(p)) { w.handle.close(); watchers.delete(p); }
    for (const [p,filtros] of alvos) {
      const antigo = watchers.get(p);
      if (antigo) { antigo.filtros = filtros; continue; }
      try {
        const w = { filtros, handle: fs.watch(p, {persistent:false}, (_evento,nome) => {
          if (!nome || w.filtros.has(null) || w.filtros.has(nome) || nome === path.basename(p)) agendar();
        }) };
        watchers.set(p,w);
        w.handle.on('error', () => { w.handle.close(); watchers.delete(p); agendar(); });
      } catch { /* a consulta da conversa ainda observa o disco diretamente */ }
    }
  }
  function agendar() {
    if (fechado || timer) return;
    timer = setTimeout(() => { timer = null; atualizar(); }, 100);
    timer.unref();
  }
  atualizar();
  // Reconciliar o intervalo entre a primeira leitura e a instalação dos observadores.
  agendar();
  return { fechar() { fechado = true; clearTimeout(timer); for (const w of watchers.values()) w.handle.close(); watchers.clear(); } };
}

// Encerrar a identificação só quando o pedido inteiro cabe no nome de um único par.
// Pedidos com mais de uma ação, nomes parciais divergentes ou pastas concorrentes
// continuam com as ferramentas normais.
function lancadorIdentificado(pedido, itens) {
  const texto = normal(pedido);
  if (!/\b(app|aplicativo|atalho|programa)\b/.test(texto) ||
      !/\b(arrum\w*|consert\w*|corrig\w*|corrij\w*|localiz\w*|ache|encontre|onde)\b/.test(texto) ||
      /[;\n]|\b(e|depois|tambem|entao)\b/.test(texto)) return null;
  const atalhos = itens.filter(i => i.tipo === 'atalho'), binarios = itens.filter(i => i.tipo === 'executável');
  if (atalhos.length !== 1 || binarios.length !== 1) return null;
  const nome = path.basename(binarios[0].valor);
  const nomeAtalho = path.basename(atalhos[0].valor, '.desktop').replace(/^koema[-_.]/i, '');
  if (normal(nomeAtalho) !== normal(nome)) return null;
  const tokens = palavras(nome);
  if (!palavras(texto).filter(p => p.length > 1 && !comuns.has(p)).every(p => tokens.includes(p))) return null;
  const pastas = itens.filter(i => i.tipo === 'pasta' && tokens.every(p => palavras(path.basename(i.valor)).includes(p)));
  return pastas.length === 1 ? { pasta: pastas[0], nome } : null;
}

export function buscarEntregas({ casa: home, dir, dados, pedido, atual, fontes, entreConversas = false, eventosDaSessao }) {
  const termos = assuntoDaEntrega(pedido);
  if (!termos.length) return null;
  const casa = path.resolve(home), privada = guardaFisicaDocumentos(), achados = new Map();
  const real = p => p !== casa && dentro(p, casa) && !privada(p) && tenta(() => fs.realpathSync(p) === p, false);
  const pontos = texto => termos.filter(t => palavras(texto).includes(t)).length;
  const anotar = (tipo, valor, peso) => {
    if (peso > 0) achados.set(tipo + valor, { tipo, valor, peso });
  };
  const caminho = (tipo, p, peso) => {
    if (p.length > 500 || !real(p) || ehCredencial(p)) return;
    const relativo = path.relative(casa, p);
    if (relativo.split(path.sep).every(nomeSeguro)) anotar(tipo, '~/' + relativo.split(path.sep).join('/'), peso); // ~/ é notação POSIX: barra também no Windows
  };
  const listar = (p, teto) => real(p) ? primeirasEntradas(p, teto) : [];
  for (const [base, tipo, extensao] of INSTALADOS) {
    const raiz = path.join(casa, base);
    for (const e of listar(raiz, 2048)) {
      if (!e.isFile() || !extensao.test(e.name) || !nomeSeguro(e.name)) continue;
      const peso = pontos(e.name), p = path.join(raiz, e.name);
      if (peso && (tipo !== 'executável' || tenta(() => (fs.statSync(p).mode & 0o111) !== 0, false))) caminho(tipo, p, peso);
    }
  }
  if (dados) {
    for (const [base, tipo, extensao] of INSTALADOS) {
      const registros = path.join(dados, 'inventario-instalado', tipo);
      for (const e of listar(registros, 2048)) {
        if (!e.isFile() || !nomeSeguro(e.name) || !extensao.test(e.name)) continue;
        const p = path.join(casa,base,e.name), peso = pontos(e.name);
        if (peso && !fs.existsSync(p) && !privada(p)) anotar(tipo + ' observado anteriormente, ausente agora', '~/' + path.relative(casa,p).split(path.sep).join('/'), peso);
      }
    }
  }
  for (const base of ['Documents', 'Documentos', 'work', 'Koema-area']) {
    const fila = [[path.join(casa, base), 0]];
    for (let i = 0; i < fila.length && i < 128; i++) {
      const [p, nivel] = fila[i];
      for (const e of listar(p, 512)) {
        if (!e.isDirectory() || e.name.startsWith('.') || ignoradas.has(e.name) || !nomeSeguro(e.name)) continue;
        const filho = path.join(p, e.name), peso = pontos(e.name);
        if (peso) caminho('pasta', filho, peso);
        if (nivel < 3 && fila.length < 384) fila.push([filho, nivel + 1]);
      }
    }
  }

  if (entreConversas) {
    // No app, só usar o log da sessão original. Um file.changed isolado precede a escrita.
    // Limitar o volume ANTES de pedir o log evita materializar históricos inteiros sem teto.
    const pastaLogs = path.join(dir, 'sessoes');
    const candidatos = listar(pastaLogs, 2048).filter(e => e.isFile() && /^s_[a-f0-9]{16}\.jsonl$/.test(e.name))
      .map(e => ({ id: e.name.slice(0, -6), st: tenta(() => fs.lstatSync(path.join(pastaLogs, e.name)), null) }))
      .filter(x => x.id !== atual && x.st?.isFile() && x.st.nlink === 1 && x.st.size <= 2 * 1024 * 1024)
      .sort((a, b) => b.st.mtimeMs - a.st.mtimeMs);
    let bytes = 0;
    for (const {id, st} of candidatos.slice(0, 48)) {
      if (!fontes.ignorar || !fontes.marcasDe || tenta(() => fontes.ignorar(id) || fontes.marcasDe(id).length > 0, true)) continue;
      bytes += st.size;
      if (bytes > 8 * 1024 * 1024) break;
      const ev = tenta(() => eventosDaSessao(id), null);
      if (!ev) continue;
      const titulo = ev.find(e => e.type === 'message.user' || e.type === 'ui.assinatura');
      anotar('menção em conversa do app', id, pontos(String(titulo?.payload.text ?? titulo?.payload.pergunta ?? '').slice(0, 160)));
      const chamadas = new Map(), arquivos = new Map();
      for (const e of ev) {
        if (e.origin !== 'servidor') continue;
        const d = e.payload;
        if (e.type === 'tool.start') chamadas.set(d.call_id, d.name);
        if (e.type === 'file.changed' && !d.existia) arquivos.set(d.call_id, d.caminho);
        if (e.type === 'tool.end' && d.ok === true && chamadas.get(d.call_id) === 'gravar_arquivo') {
          const p = d.entrega || arquivos.get(d.call_id);
          if (typeof p === 'string' && pontos(path.basename(p)) && real(p) && tenta(() => fs.lstatSync(p).isFile(), false))
            caminho('criação registrada no app', p, pontos(path.basename(p)));
        }
      }
    }
    for (const [base, nome, titulo, chave] of [
      ['.codex/session_index.jsonl', 'Codex', 'thread_name', 'id'], ['.claude/history.jsonl', 'Claude Code', 'display', 'sessionId'],
    ]) {
      const p = path.join(casa, base);
      if (!real(p)) continue;
      for (const linha of caudaIndice(p)) {
        const item = tenta(() => JSON.parse(linha), null);
        if (idExterno.test(item?.[chave]) && typeof item[titulo] === 'string' && pontos(item[titulo].slice(0, 500))) {
          anotar('menção em ' + nome, item[chave], 1);
          break;
        }
      }
    }
  }
  // Reservar lugar para cada origem, mesmo quando há muitas pastas com o mesmo nome.
  const ordenados = [...achados.values()].sort((a,b) => b.peso-a.peso || a.valor.localeCompare(b.valor));
  const alvo = lancadorIdentificado(pedido, ordenados), pastaIdentificada = alvo?.pasta;
  const porTipo = new Map();
  const itens = ordenados.filter(x => {
    if (x === pastaIdentificada) return true;
    const n = (porTipo.get(x.tipo) || 0) + 1; porTipo.set(x.tipo, n);
    const limite = x.tipo === 'pasta' && pastaIdentificada ? 3 : 4;
    return n <= limite;
  }).map(({tipo, valor}) => ({tipo, valor}));
  return { itens, identificado: alvo !== null, alvo: alvo?.nome ?? null };
}

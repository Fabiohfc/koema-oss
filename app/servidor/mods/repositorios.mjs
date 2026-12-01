// Transferência isolada -> mesmo leitor e scanner -> confirmação dos bytes -> adaptador nativo. Nunca importa código do pacote.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { baixarRepositorio, enderecoRemoto } from '../git/git.mjs';
import { criarQuarentenaPacotes, verificarPacote } from './pacotes.mjs';
import { verificarTexto } from './verificacao.mjs';
import { analisarPlugin } from './conteudos.mjs';
import { exigeArvoreSemLinks } from './armazenamento.mjs';
import { validaManifesto } from '../modulos/manifesto.mjs';
import { CATALOGO } from '../modulos/catalogo.mjs';
import { protecaoPrograma } from '../conexoes/quarentena.mjs';
import { recusa, exigeConfirmacao, tokenInterno } from '../onda2/comum.mjs';

function escanear(arqs) {
  const riscos = [];
  for (const a of arqs) {
    if (/\.png$/i.test(a.rel)) continue;
    let t = a.dados.toString('utf8');
    if (t.includes('\ufffd') || t.includes('\0')) riscos.push(`${a.rel}: conteúdo binário não aceito.`);
    if (/\.json$/i.test(a.rel)) {
      try { const textos = []; const anda = (v) => { if (typeof v === 'string') textos.push(v); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { textos.push(k); anda(x); } }; anda(JSON.parse(t)); t += '\n' + textos.join('\n'); } catch { /* o adaptador valida o formato */ }
    }
    const v = verificarTexto(a.rel, t);
    if (v.riscos.some((r) => r.regra === 'injecao' || r.regra === 'definicao_instrucao')) riscos.push(...v.cartao.riscos.map((r) => `${a.rel}: ${r}`));
  }
  return riscos;
}
const encadear = (fn, c) => {
  let e; try { fn(c); } catch (x) { if (x.status !== 428) throw x; e = x; }
  if (!e) throw new Error('O adaptador não pediu confirmação.');
  return fn({ ...c, confirmacao: tokenInterno(e.extra.resumo) });
};
export function criarRepositorios({ dir, mods, pacotes, conteudos, modulos, soLeitura = false, baixar = baixarRepositorio }) {
  const q = criarQuarentenaPacotes(dir), origens = new Map(), propostas = new Map(); let emTransferencia = false;
  const exige = () => { if (soLeitura || !mods.ligada) recusa(403, 'Habilite os mods numa instância que permite alterações.'); exigeArvoreSemLinks(dir); };
  const candidataDe = (id) => path.join(dir, 'candidatas-modulos', id);
  function separarModulo(id, arquivos) {
    const m = JSON.parse(arquivos.find((a) => a.rel === 'manifesto.json').dados.toString('utf8'));
    // Primeiro valida os nomes; nenhuma chave bruta do remoto vira caminho.
    validaManifesto(m);
    const base = candidataDe(id); exigeArvoreSemLinks(base); fs.rmSync(base, { recursive: true, force: true });
    fs.mkdirSync(base, { recursive: true, mode: 0o700 });
    for (const nome of ['manifesto.json', ...Object.keys(m.arquivos)]) {
      const a = arquivos.find((a) => a.rel === nome); if (!a) recusa(422, `Arquivo ausente: ${nome}`);
      const p = path.join(base, nome); fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 }); fs.writeFileSync(p, a.dados, { mode: 0o600, flag: 'wx' });
    }
    return base;
  }
  function conferir(id) {
    const r = q.reler(id), origem = origens.get(id); if (!origem) recusa(404, 'Conferência vencida. Confira o endereço novamente.');
    const arquivos = r.arqs, tem = (n) => arquivos.some((a) => a.rel === n), riscos = escanear(arquivos);
    const tipo = tem('mod.json') ? 'mod' : tem('manifesto.json') ? 'modulo' : tem('.claude-plugin/plugin.json') ? 'plugin' : tem('.mcp.json') ? 'mcp' : 'desconhecido';
    let detalhe = null;
    try {
      if (tipo === 'mod') { const v = verificarPacote(arquivos); detalhe = v.cartao; if (v.veredito === 'nao_ligo') riscos.push(...v.cartao.riscos); }
      else if (tipo === 'modulo') detalhe = modulos.previa(separarModulo(id, arquivos));
      else if (tipo === 'plugin') { detalhe = analisarPlugin(arquivos, r.sha); if (detalhe.itens.some((i) => i.recusado)) riscos.push('O plugin contém item recusado; este repositório não será instalado.'); }
      else if (tipo === 'mcp') {
        const j = JSON.parse(arquivos.find((a) => a.rel === '.mcp.json').dados.toString('utf8')), es = Object.entries(j.mcpServers ?? {});
        if (es.length !== 1) throw new Error('Use uma única conexão por repositório.');
        const [nome, cfg] = es[0];
        if (!/^[a-z][a-z0-9-]{1,31}$/.test(nome) || !['node', 'python3'].includes(cfg.command) || !Array.isArray(cfg.args) || !cfg.args.length || cfg.args.length > 20 || cfg.args.some((a) => typeof a !== 'string' || a.length > 500 || /[\x00-\x1f]/.test(a)) || !tem(cfg.args[0]) || !/\.(mjs|cjs|js|py)$/.test(cfg.args[0]) || cfg.env || cfg.url) throw new Error('Conexão de repositório: use node ou python3, arquivo de entrada do pacote e nenhum segredo na definição.');
        detalhe = { nome, comando: cfg.command, args: cfg.args };
      } else riscos.push('Não reconheci um formato instalável.');
    } catch (e) { riscos.push(e.message, ...(e.extra?.problemas ?? [])); }
    const licenca = arquivos.find((a) => /^(licen[cs]e|copying)(\.[a-z]+)?$/i.test(a.rel))?.dados.toString('utf8').slice(0, 4000) || 'Nenhum arquivo de licença encontrado. Confira com o autor antes de distribuir.';
    const destinos = [...new Set(arquivos.filter((a) => !/\.png$/i.test(a.rel)).flatMap((a) => [...a.dados.toString('utf8').matchAll(/https?:\/\/[^\s"'<>`\\)]+/g)].map((m) => { try { return new URL(m[0]).host; } catch { return ''; } })))].filter(Boolean).slice(0, 40);
    const cartao = { o_que_e: `Repositório ${origem.url}. Tipo: ${{ mod: 'regras e painéis', modulo: 'tela com código próprio', plugin: 'plugin de textos', mcp: 'programa de conexão' }[tipo] || 'não reconhecido'}.`,
      pode_ler: tipo === 'modulo' ? (detalhe?.declarou?.map((id) => CATALOGO[id].frase).join('; ') || 'Nenhum dado do app.') : tipo === 'mcp' ? 'Programa local: veja a proteção informada antes de ligar em Conexões.' : 'Só o conteúdo declarado no pacote.',
      pode_mudar: tipo === 'mcp' ? 'Copia os arquivos para uma pasta própria. Nada roda até a decisão em Conexões.' : 'Acrescenta conteúdo ao app. O que pode ser ligado entra desligado.',
      para_onde: tipo === 'modulo' ? `Sem internet até decidir cada site. Sites solicitados: ${detalhe?.manifesto?.rede?.join(', ') || 'nenhum'}. Endereços encontrados no texto não concedem acesso.` : tipo === 'mcp' ? protecaoPrograma().nota : 'Esta instalação não executa programas nem abre conexões.',
      quarentena: 'Arquivos separados e conferidos. Nenhum programa do repositório foi executado.', riscos,
      desfecho: riscos.length ? 'Não instalo. Confira os motivos.' : 'Confira antes de instalar.', o_que_mudaria: null };
    return { ...r, origem, tipo, detalhe, licenca, destinos, verificacao: { veredito: riscos.length ? 'nao_ligo' : 'com_limites', cartao } };
  }
  const publico = ({ arqs, ...r }) => r;
  const api = {
    propor(c) { const remoto = enderecoRemoto(c.url); if (!remoto) recusa(400, 'Endereço recusado.'); if (propostas.size >= 40) propostas.delete(propostas.keys().next().value); const id = crypto.randomBytes(16).toString('hex'); propostas.set(id, { id, url: remoto.url }); return { id, url: remoto.url, feito: 'Endereço proposto em Mods. Nada foi baixado.' }; },
    propostas: () => ({ propostas: [...propostas.values()] }),
    async previa(c) {
      exige(); const remoto = enderecoRemoto(c.url); if (!remoto) recusa(400, 'Endereço recusado pelo portão Git.');
      if (emTransferencia) recusa(409, 'Aguarde a conferência em andamento.'); emTransferencia = true;
      let tmp;
      try {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); tmp = fs.mkdtempSync(path.join(dir, 'transferencia-'));
        const r = await baixar(remoto.url, tmp), pre = q.preparar({ pasta: r.pasta }); origens.set(pre.id, remoto);
        try { return publico(conferir(pre.id)); } catch (e) { q.descartar(pre.id); fs.rmSync(candidataDe(pre.id), { recursive: true, force: true }); origens.delete(pre.id); throw e; }
      } finally { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); emTransferencia = false; }
    },
    instalar(c) {
      exige(); const r = conferir(c.id);
      if (c.sha !== r.sha) recusa(409, 'Os arquivos mudaram. Confira novamente.');
      if (r.verificacao.veredito === 'nao_ligo') recusa(422, 'Repositório recusado. Nenhuma confirmação ignora os achados.', { verificacao: r.verificacao });
      exigeConfirmacao(c, `Instalar de ${r.origem.url}.\n${r.verificacao.cartao.o_que_e}\n${r.verificacao.cartao.pode_ler}\n${r.verificacao.cartao.pode_mudar}\n${r.verificacao.cartao.para_onde}\nLicença encontrada:\n${r.licenca}\nEndereços encontrados (não são permissões): ${r.destinos.join(', ') || 'nenhum'}\nDetalhe técnico: sha256 ${r.sha}\n${r.arquivos.map((a) => `${a.nome} (${a.bytes} bytes)`).join('\n')}\nNada liga sozinho.`);
      let resultado;
      if (r.tipo === 'modulo') resultado = encadear((c) => modulos.instalar(c), { candidata: candidataDe(c.id) });
      else if (r.tipo === 'mod' || r.tipo === 'plugin') {
        const adaptador = r.tipo === 'mod' ? pacotes : conteudos, pre = adaptador.previa({ pasta: q.pasta(c.id) });
        try { resultado = encadear((c) => r.tipo === 'mod' ? adaptador.instalar(c) : adaptador.importar(c), { id: pre.id, sha: pre.sha }); }
        catch (e) { adaptador.descartar({ id: pre.id }); throw e; }
      } else if (r.tipo === 'mcp') {
        const destino = path.join(dir, 'instalados', c.id); exigeArvoreSemLinks(destino); fs.mkdirSync(destino, { recursive: true, mode: 0o700 });
        for (const a of r.arqs) { const p = path.join(destino, a.rel); fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 }); fs.writeFileSync(p, a.dados, { mode: 0o600, flag: 'wx' }); }
        const d = r.detalhe;
        resultado = { feito: 'Arquivos instalados. Reveja a conexão antes de guardar e ligar; nada foi executado.', bloco: { mcpServers: { [d.nome]: { command: d.comando, args: [path.join(destino, d.args[0]), ...d.args.slice(1)] } } } };
      }
      q.descartar(c.id); fs.rmSync(candidataDe(c.id), { recursive: true, force: true }); origens.delete(c.id); return resultado;
    },
    descartar(c) { exige(); q.descartar(c.id); fs.rmSync(candidataDe(c.id), { recursive: true, force: true }); origens.delete(c.id); return { feito: 'Conferência descartada.' }; },
    limpar(c) {
      exige(); if (emTransferencia) recusa(409, 'Aguarde a conferência em andamento.');
      const base = path.join(dir, 'quarentena'); exigeArvoreSemLinks(base);
      const ids = fs.existsSync(base) ? fs.readdirSync(base).filter((n) => /^[a-f0-9]{32}$/.test(n)).sort() : [];
      if (!ids.length) return { feito: 'Nenhuma conferência antiga para descartar.' };
      exigeConfirmacao(c, `Descartar ${ids.length} conferências de repositórios ainda não instaladas. Nenhuma instalação muda.\nDetalhe técnico: ${ids.join(', ')}`);
      for (const id of ids) { q.descartar(id); exigeArvoreSemLinks(candidataDe(id)); fs.rmSync(candidataDe(id), { recursive: true, force: true }); origens.delete(id); }
      return { feito: 'Conferências antigas descartadas. Instalações preservadas.' };
    },
  };
  return api;
}
export function registrarRepositorios(r, api) {
  r.leitura('/api/k/mods/repositorios/propostas', () => api.propostas());
  for (const acao of ['previa', 'instalar', 'descartar', 'limpar']) r.escrita(`/api/k/mods/repositorios/${acao}`, (c) => api[acao](c));
}

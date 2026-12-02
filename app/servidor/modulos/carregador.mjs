// D490 · carregador de módulos: lista, confere, liga/desliga, serve arquivo, atende leitura do catálogo, instala, remove, desfaz.
// Módulo desta versão é só TELA + leitura por lista fechada. Nada daqui executa, importa ou interpreta código de módulo:
// arquivo de módulo é sempre dado (bytes conferidos por sha256 e entregues ao navegador dentro de um quadro isolado).
// Pasta única (`raiz`, em produção ~/.koema/modulos/):
//   <nome>/<versão>/manifesto.json + arquivos   · um módulo instalado
//   _estado.json    · registro de instalados (sha256 do manifesto aprovado, ligado/desligado, defeito, último uso), avisos, última operação
//   _lixeira/       · o que foi removido ou substituído, inteiro, com o manifesto
//   _registro.jsonl · trilha de instalar, remover, desfazer, ligar, desligar
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { exigeConfirmacao, recusa, semLinkDoSistema } from '../onda2/comum.mjs';
import { CATALOGO, temLeitura } from './catalogo.mjs';
import { confere, estatica, usa, Defeito, LIMITES, MIME, RE_NOME, RE_VERSAO, TIPOS_DE_MENSAGEM } from './manifesto.mjs';

const dentro = (filho, pai) => filho === pai || filho.startsWith(pai + path.sep);

// raiz: pasta dos módulos · candidatas: raízes de onde uma pasta candidata pode vir (em produção, a pasta isolada da Forja)
// fontes: { hoje, motor, ... } funções da ponte que alimentam o catálogo · modoSeguro: sobe com tudo desligado, sem mexer no registro
// soLeitura: instância de verificação, nunca grava
// semDado (onda servidor 2): texto do motivo = NENHUM módulo recebe leitura do catálogo (403 com esse texto), mesmo ligado e com a leitura
// aprovada no manifesto. É a guarda enquanto o furo de rede de baixo nível do quadro (INTEGRACAO.md, seção 3) não estiver fechado e provado:
// sem dado do dono dentro do quadro, não há o que sair por ele.
export function criarModulos({ raiz, candidatas = [], fontes = {}, agora = Date.now, limites = LIMITES, modoSeguro = false, soLeitura = false, semDado = null }) {
  const ARQ_ESTADO = path.join(raiz, '_estado.json'), LIXEIRA = path.join(raiz, '_lixeira'), REGISTRO = path.join(raiz, '_registro.jsonl');
  const vazio = () => ({ formato: 1, instalados: {}, avisos: [], ultima: null });

  // Estado ilegível = tudo desligado (fecha, não abre) e nenhuma escrita por cima.
  function lerEstado() {
    if (!fs.existsSync(ARQ_ESTADO)) return vazio();
    try {
      const e = JSON.parse(fs.readFileSync(ARQ_ESTADO, 'utf8'));
      if (!e || e.formato !== 1 || typeof e.instalados !== 'object' || Array.isArray(e.instalados) || !Array.isArray(e.avisos)) throw new Error('forma');
      for (const [n, r] of Object.entries(e.instalados)) if (!RE_NOME.test(n) || !RE_VERSAO.test(r?.versao || '') || !/^[0-9a-f]{64}$/.test(r?.manifesto_sha || '')) throw new Error('registro');
      return e;
    } catch { return { ...vazio(), torto: true }; }
  }
  function gravarEstado(e) {
    if (soLeitura || e.torto) return;
    fs.mkdirSync(raiz, { recursive: true, mode: 0o700 });
    const tmp = `${ARQ_ESTADO}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(e, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, ARQ_ESTADO);
  }
  const trilha = (linha) => { if (!soLeitura) try { fs.appendFileSync(REGISTRO, JSON.stringify({ em: new Date(agora()).toISOString(), ...linha }) + '\n', { mode: 0o600 }); } catch { /* trilha não derruba operação */ } };
  const exigeEscrita = (e) => { if (soLeitura) recusa(403, 'modo só leitura: módulos não mudam nesta instância'); if (e.torto) recusa(409, 'o registro de módulos (_estado.json) está ilegível; nada é alterado até ele ser consertado'); };

  // Confere UM módulo contra o registro. Nunca lança: defeito vira { ok: false, motivo }.
  function verifica(e, nome) {
    try {
      const reg = e.instalados[nome], pasta = path.join(raiz, nome);
      const st = fs.lstatSync(pasta);
      if (st.isSymbolicLink() || !st.isDirectory()) return { ok: false, motivo: 'a pasta do módulo virou link ou sumiu' };
      const irmaos = fs.readdirSync(pasta);
      if (irmaos.length !== 1 || irmaos[0] !== reg.versao) return { ok: false, motivo: `a pasta do módulo tem item fora do registro: ${irmaos.filter((i) => i !== reg.versao).join(', ').slice(0, 120) || 'versão registrada ausente'}` };
      const c = confere(path.join(pasta, reg.versao), limites);
      if (c.manifestoSha !== reg.manifesto_sha) return { ok: false, motivo: 'o manifesto mudou depois de aprovado' };
      if (c.manifesto.nome !== nome || c.manifesto.versao !== reg.versao) return { ok: false, motivo: 'nome ou versão do manifesto não batem com a pasta' };
      return { ok: true, ...c };
    } catch (x) {
      return { ok: false, motivo: x instanceof Defeito ? x.message : x?.code === 'ENOENT' ? 'a pasta do módulo sumiu' : 'falha ao ler o módulo' };
    }
  }
  // Confere e aplica a consequência: defeito desliga e avisa (uma vez por motivo). Módulo que volta a conferir fica DESLIGADO até religarem.
  function checa(e, nome) {
    const reg = e.instalados[nome], v = verifica(e, nome);
    if (!v.ok && (reg.ligado || reg.defeito !== v.motivo)) {
      reg.ligado = false; reg.defeito = v.motivo;
      e.avisos.push({ em: agora(), nome, versao: reg.versao, motivo: `módulo desligado: ${v.motivo}` });
      e.avisos = e.avisos.slice(-50);
      gravarEstado(e); trilha({ acao: 'desligado por defeito', nome, versao: reg.versao, motivo: v.motivo });
    } else if (v.ok && reg.defeito) { reg.defeito = null; gravarEstado(e); }
    return v;
  }
  const noAr = (reg) => reg.ligado && !modoSeguro;
  const frases = (ids) => ids.map((id) => ({ id, frase: CATALOGO[id].frase }));

  function listar() {
    const e = lerEstado(), modulos = [];
    for (const nome of Object.keys(e.instalados)) {
      const reg = e.instalados[nome];
      try {
        const v = checa(e, nome);
        const base = { nome, versao: reg.versao, ligado: noAr(reg), ligado_no_registro: reg.ligado, defeito: reg.defeito || null, instalado_em: reg.instalado_em, ultimo_uso: reg.ultimo_uso || null };
        if (!v.ok) { modulos.push(base); continue; } // com defeito, nada do manifesto (que pode ter mudado) vai para a tela
        const m = v.manifesto;
        modulos.push({ ...base, descricao: m.descricao, autor: m.autor, origem: m.origem, licenca: m.licenca, titulo: m.acrescenta.tela.titulo, rotulo: m.acrescenta.tela.lateral.rotulo,
          entrada: m.acrescenta.tela.entrada, leituras: frases(m.leituras), rede: m.rede ?? [], rede_aprovada: (reg.rede_aprovada ?? []).filter((h) => m.rede?.includes(h)), bytes: v.bytes, arquivos: Object.keys(m.arquivos).sort().map((a) => ({ caminho: a, sha256: m.arquivos[a], bytes: v.arquivos.get(a).length })) });
      } catch { modulos.push({ nome, versao: reg?.versao, ligado: false, defeito: 'falha ao carregar' }); }
    }
    const fora = (() => { try { return fs.readdirSync(raiz).filter((d) => !d.startsWith('_') && !Object.hasOwn(e.instalados, d)).slice(0, 50); } catch { return []; } })();
    return { modulos, fora_do_registro: fora, avisos: e.avisos.slice(-20), modo_seguro: modoSeguro, ...(semDado ? { sem_dado: String(semDado) } : {}), estado_ilegivel: Boolean(e.torto), desfazer: e.ultima ? { tipo: e.ultima.tipo, nome: e.ultima.nome } : null };
  }

  // Arquivo para servir em /m/<nome>/<versão>/<rel>. A chave é procurada numa lista fechada (o que o manifesto aprovado lista):
  // o caminho pedido nunca é juntado a pasta nenhuma. Confere o módulo INTEIRO a cada pedido.
  function arquivo(nome, versao, rel) {
    try {
      const e = lerEstado(), reg = Object.hasOwn(e.instalados, nome) ? e.instalados[nome] : null;
      if (!reg || reg.versao !== versao) return null;
      const v = checa(e, nome);
      if (!v.ok || !noAr(reg) || !Object.hasOwn(v.manifesto.arquivos, rel)) return null;
      if (rel === v.manifesto.acrescenta.tela.entrada && agora() - (reg.ultimo_uso || 0) > 60_000) { reg.ultimo_uso = agora(); gravarEstado(e); }
      return { dado: v.arquivos.get(rel), tipo: MIME[rel.split('.').pop()] };
    } catch { return null; }
  }

  // Leitura pedida pelo app hospedeiro em nome do módulo: tem de estar no catálogo E no manifesto aprovado, com o módulo ligado e íntegro.
  async function ler(nome, leitura) {
    const e = lerEstado(), reg = typeof nome === 'string' && Object.hasOwn(e.instalados, nome) ? e.instalados[nome] : null;
    if (!reg) recusa(404, 'módulo não instalado');
    const v = checa(e, nome);
    if (!v.ok || !noAr(reg)) recusa(403, 'módulo desligado');
    if (semDado) recusa(403, String(semDado), { sem_dado: true });
    if (!temLeitura(leitura)) recusa(403, 'leitura fora do catálogo');
    if (!v.manifesto.leituras.includes(leitura)) recusa(403, 'leitura fora do manifesto aprovado');
    const item = CATALOGO[leitura], fonte = fontes[item.fonte];
    if (typeof fonte !== 'function') recusa(503, 'fonte indisponível');
    let relogio;
    try {
      const bruto = await Promise.race([Promise.resolve().then(() => fonte()), new Promise((_, nao) => { relogio = setTimeout(() => nao(new Error('prazo')), 4000); })]);
      return { leitura, dado: item.recorta(bruto) };
    } catch { return recusa(503, 'fonte indisponível'); } finally { clearTimeout(relogio); }
  }

  function alterna(nome, ligar) {
    const e = lerEstado(); exigeEscrita(e);
    const reg = typeof nome === 'string' && Object.hasOwn(e.instalados, nome) ? e.instalados[nome] : null;
    if (!reg) recusa(404, 'módulo não instalado');
    if (ligar) {
      if (modoSeguro) recusa(409, 'modo seguro: o app subiu com todos os módulos desligados');
      const v = checa(e, nome);
      if (!v.ok) recusa(409, `não dá para ligar: ${v.motivo}. Instale de novo para aprovar o conteúdo atual.`);
    }
    reg.ligado = Boolean(ligar); gravarEstado(e); trilha({ acao: ligar ? 'ligar' : 'desligar', nome, versao: reg.versao });
    return { feito: `módulo ${nome} ${ligar ? 'ligado' : 'desligado'}`, nome, ligado: reg.ligado };
  }

  function rede(corpo) {
    const e = lerEstado(); exigeEscrita(e);
    const nome = corpo.nome, reg = typeof nome === 'string' && Object.hasOwn(e.instalados, nome) ? e.instalados[nome] : null;
    if (!reg) recusa(404, 'Módulo não instalado.');
    const v = checa(e, nome);
    if (!v.ok || !v.manifesto.rede?.includes(corpo.host) || typeof corpo.permitir !== 'boolean') recusa(422, 'Site não declarado pelo módulo ou decisão inválida.');
    exigeConfirmacao(corpo, `${corpo.permitir ? 'PERMITIR' : 'REVOGAR'} internet para ${corpo.host}, somente HTTPS na porta 443, no módulo "${nome}" versão ${reg.versao}.\n${corpo.permitir ? 'Esse site poderá receber os dados das leituras que você concedeu ao módulo. Nenhum outro site é liberado.' : 'O módulo volta a bloquear esse site.'}\nFeche e abra a tela do módulo para aplicar a decisão.\nDetalhe técnico: manifesto sha256 ${v.manifestoSha}`);
    const hosts = new Set(reg.rede_aprovada ?? []);
    if (corpo.permitir) hosts.add(corpo.host); else hosts.delete(corpo.host);
    reg.rede_aprovada = [...hosts].filter((h) => v.manifesto.rede.includes(h));
    gravarEstado(e); trilha({ acao: corpo.permitir ? 'permitir rede' : 'revogar rede', nome, host: corpo.host });
    return { feito: `Internet ${corpo.permitir ? 'permitida' : 'revogada'} para ${corpo.host}. Reabra a tela do módulo.`, nome };
  }

  // Valida a pasta candidata por inteiro e monta o resumo EXATO que o Fábio confirma. Nada é gravado aqui.
  function proposta(candidata) {
    if (typeof candidata !== 'string' || !path.isAbsolute(candidata) || candidata.length > 400) recusa(400, 'candidata: caminho absoluto de uma pasta');
    let real; try { real = fs.realpathSync(candidata); } catch { recusa(404, 'pasta candidata não encontrada'); }
    if (real !== semLinkDoSistema(candidata)) recusa(403, 'pasta candidata passa por link simbólico');
    const raizes = candidatas.map((c) => { try { return fs.realpathSync(c); } catch { return null; } }).filter(Boolean);
    if (!raizes.some((r) => real !== r && dentro(real, r))) recusa(403, 'pasta candidata fora da área de construção');
    if (dentro(real, semLinkDoSistema(raiz)) || dentro(semLinkDoSistema(raiz), real)) recusa(403, 'pasta candidata não pode ser a pasta de módulos');
    let c; try { c = confere(real, limites); } catch (x) { if (x instanceof Defeito) recusa(422, `módulo reprovado: ${x.message}`); throw x; }
    const problemas = estatica(c.arquivos, { rede: c.manifesto.rede }), u = usa(c.arquivos), m = c.manifesto;
    problemas.push(...u.problemas);
    for (const l of u.leituras) if (!m.leituras.includes(l)) problemas.push(`usa a leitura "${l}" sem declarar no manifesto`);
    for (const t of u.mensagens) if (!TIPOS_DE_MENSAGEM.includes(t)) problemas.push(`manda ao app a mensagem "${t.slice(0, 40)}", que não existe (só existe: ${TIPOS_DE_MENSAGEM.join(', ')})`);
    if (problemas.length) recusa(422, 'módulo reprovado na checagem estática', { problemas: problemas.slice(0, 40) });
    const e = lerEstado(), atual = Object.hasOwn(e.instalados, m.nome) ? e.instalados[m.nome] : null;
    if (!atual && fs.existsSync(path.join(raiz, m.nome))) recusa(409, 'já existe uma pasta com esse nome fora do registro; remova-a à mão antes');
    if (atual?.versao === m.versao) recusa(409, 'essa versão já está instalada; mudança de conteúdo pede número de versão novo');
    const antes = atual ? verifica(e, m.nome) : null, leiturasAntes = antes?.ok ? antes.manifesto.leituras : [];
    const novas = atual ? m.leituras.filter((l) => !leiturasAntes.includes(l)) : [];
    const lista = Object.keys(m.arquivos).sort().map((a) => ({ caminho: a, sha256: m.arquivos[a], bytes: c.arquivos.get(a).length }));
    const resumo = [
      `INSTALAR o módulo "${m.nome}" versão ${m.versao}. Ele entra DESLIGADO; ligar é um segundo passo seu.`,
      `Descrição: ${m.descricao}`,
      `Autor: ${m.autor} · Origem: ${m.origem.tipo}${m.origem.nivel !== undefined ? ` (nível ${m.origem.nivel})` : ''}${m.origem.referencia ? ` · ${m.origem.referencia}` : ''} · Licença: ${m.licenca}`,
      `Acrescenta: uma tela "${m.acrescenta.tela.titulo}" com o item de lateral "${m.acrescenta.tela.lateral.rotulo}". Nada mais.`,
      `Declarou que lê: ${m.leituras.length ? m.leituras.join(', ') : 'nada'}`,
      `O código usa:    ${u.leituras.length ? u.leituras.join(', ') : 'nada'}${m.leituras.some((l) => !u.leituras.includes(l)) ? ` (declarou e não usa: ${m.leituras.filter((l) => !u.leituras.includes(l)).join(', ')})` : ''}`,
      ...m.leituras.map((l) => `  pode ${CATALOGO[l].frase}${novas.includes(l) ? '  [NOVA nesta versão]' : ''}`),
      'Não pode: escrever, usar a rede, ler arquivo, usar o token do app, responder aprovação, desenhar fora do próprio quadro.',
      ...(m.rede?.length ? [`Sites solicitados: ${m.rede.join(', ')}. A instalação não libera nenhum. Depois, cada site exige sua confirmação individual. Se liberar, ele poderá receber os dados concedidos ao módulo.`] : []),
      `Arquivos (${lista.length}, ${c.bytes} bytes):`,
      ...lista.map((a) => `  ${a.caminho} · ${a.bytes} bytes · sha256 ${a.sha256}`),
      `Manifesto: sha256 ${c.manifestoSha}`,
      atual ? `Substitui: versão ${atual.versao} (vai inteira para a lixeira de módulos; desfazer devolve).` : 'Substitui: nada (módulo novo).',
    ].join('\n');
    return { resumo, manifesto: m, arquivos: lista, bytes: c.bytes, declarou: m.leituras, usa: u.leituras, leituras_novas: novas, substitui: atual?.versao || null, _c: c, _e: e, _atual: atual };
  }

  const carimbo = () => `${new Date(agora()).toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}`;
  function paraLixeira(nome, versao) { // move a pasta inteira do módulo; nunca apaga
    fs.mkdirSync(LIXEIRA, { recursive: true, mode: 0o700 });
    const destino = path.join(LIXEIRA, `${nome}__${versao}__${carimbo()}`);
    fs.renameSync(path.join(raiz, nome), destino);
    return destino;
  }

  // corpo = { candidata, confirmacao }. Sem confirmação: 428 com o resumo. Confirmação diferente do resumo recalculado agora: 409.
  function instalar(corpo) {
    const p = proposta(corpo.candidata), { _c: c, _e: e, _atual: atual, manifesto: m } = p;
    exigeEscrita(e);
    exigeConfirmacao(corpo, p.resumo);
    // grava exatamente os bytes que foram conferidos e resumidos (não relê a pasta candidata)
    fs.mkdirSync(raiz, { recursive: true, mode: 0o700 });
    const entrada = path.join(raiz, `_entrada-${crypto.randomBytes(4).toString('hex')}`);
    try {
      for (const [rel, dado] of [['manifesto.json', c.manifestoBruto], ...c.arquivos]) {
        fs.mkdirSync(path.dirname(path.join(entrada, rel)), { recursive: true, mode: 0o700 });
        fs.writeFileSync(path.join(entrada, rel), dado, { mode: 0o600, flag: 'wx' });
      }
      if (confere(entrada, limites).manifestoSha !== c.manifestoSha) recusa(409, 'a pasta candidata mudou durante a instalação; confira de novo');
    } catch (x) { fs.rmSync(entrada, { recursive: true, force: true }); throw x; }
    const lixeira = atual ? paraLixeira(m.nome, atual.versao) : null;
    fs.mkdirSync(path.join(raiz, m.nome), { mode: 0o700 });
    fs.renameSync(entrada, path.join(raiz, m.nome, m.versao));
    e.instalados[m.nome] = { versao: m.versao, manifesto_sha: c.manifestoSha, instalado_em: agora(), ligado: false, defeito: null, ultimo_uso: null };
    e.ultima = { tipo: 'instalar', nome: m.nome, versao: m.versao, antes: atual ? { reg: atual, lixeira } : null };
    gravarEstado(e); trilha({ acao: 'instalar', nome: m.nome, versao: m.versao, manifesto_sha: c.manifestoSha, substitui: atual?.versao || null });
    return { feito: `módulo ${m.nome} ${m.versao} instalado, desligado`, nome: m.nome, versao: m.versao, ligado: false };
  }

  function remover(corpo) {
    const e = lerEstado(); exigeEscrita(e);
    const nome = corpo.nome, reg = typeof nome === 'string' && Object.hasOwn(e.instalados, nome) ? e.instalados[nome] : null;
    if (!reg) recusa(404, 'módulo não instalado');
    const resumo = `REMOVER o módulo "${nome}" versão ${reg.versao}. A pasta vai inteira para a lixeira de módulos (nada é apagado); desfazer devolve.`;
    exigeConfirmacao(corpo, resumo);
    const lixeira = fs.existsSync(path.join(raiz, nome)) ? paraLixeira(nome, reg.versao) : null;
    delete e.instalados[nome];
    e.ultima = { tipo: 'remover', nome, versao: reg.versao, reg, lixeira };
    gravarEstado(e); trilha({ acao: 'remover', nome, versao: reg.versao, lixeira });
    return { feito: `módulo ${nome} removido para a lixeira`, nome, lixeira };
  }

  // Uma chamada: devolve registro e pasta ao que eram antes da última instalação ou remoção. O que volta é conferido pelo sha do registro, como sempre.
  function desfazer() {
    const e = lerEstado(); exigeEscrita(e);
    const u = e.ultima;
    if (!u) recusa(409, 'nada a desfazer');
    const pasta = path.join(raiz, u.nome), volta = u.tipo === 'instalar' ? u.antes : u;
    if (volta?.lixeira && (!dentro(path.resolve(volta.lixeira), LIXEIRA) || !fs.existsSync(volta.lixeira))) recusa(409, 'a cópia guardada na lixeira não está mais lá; nada foi alterado');
    if (u.tipo === 'instalar') {
      if (e.instalados[u.nome]?.versao !== u.versao) recusa(409, 'o módulo mudou depois dessa instalação; nada a desfazer');
      if (fs.existsSync(pasta)) paraLixeira(u.nome, u.versao);
      delete e.instalados[u.nome];
    } else if (fs.existsSync(pasta) || e.instalados[u.nome]) recusa(409, 'já existe um módulo com esse nome; nada foi alterado');
    if (volta?.lixeira) { fs.renameSync(volta.lixeira, pasta); e.instalados[u.nome] = volta.reg; }
    e.ultima = null;
    gravarEstado(e); trilha({ acao: 'desfazer', de: u.tipo, nome: u.nome, versao: u.versao });
    return { feito: `desfeito: ${u.tipo} de ${u.nome} ${u.versao}`, nome: u.nome, voltou: volta?.reg?.versao || null };
  }

  const previa = (candidata) => { const { _c, _e, _atual, ...p } = proposta(candidata); return p; };
  return { listar, arquivo, ler, rede, ligar: (n) => alterna(n, true), desligar: (n) => alterna(n, false), previa, instalar, remover, desfazer, modoSeguro };
}

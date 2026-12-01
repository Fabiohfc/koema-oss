// Destino exclusivo do servidor. Injeção de IO/plataforma serve aos ensaios, nunca ao HTTP.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { recusa } from '../onda2/comum.mjs';
import { conferirRaiz, pastasSincronizadas, PROIBIDOS } from '../harness/ferramentas.mjs';

const localWindows = caminho => typeof caminho === 'string' && /^[a-z]:[\\/][^:]*$/i.test(caminho);

export function conferirArea(alvo, { casa = os.homedir(), plataforma = process.platform, io = fs, sincronizadas, dados, dentroDoPerfil = true } = {}, ausente = false) {
  const p = plataforma === 'win32' ? path.win32 : path.posix;
  const igual = (a, b) => plataforma === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
  const comp = v => plataforma === 'win32' ? p.normalize(v).toLowerCase() : p.normalize(v);
  const dentro = (a, b) => {
    const A = comp(a), B = comp(b);
    return A === B || A.startsWith(B.endsWith(p.sep) ? B : B + p.sep);
  };
  const motivos = [...(sincronizadas?.falhas || [])];
  const negar = m => ({ ok: false, motivos: [...motivos, m], real: null });
  if (typeof alvo !== 'string' || !p.isAbsolute(alvo) || (plataforma === 'win32' && !localWindows(alvo))) return negar('destino local absoluto inválido; UNC e namespace de dispositivo não são permitidos');
  if (alvo.split(/[\\/]/).some(s => s === '..' || /[. ]$/.test(s))) return negar('segmento de caminho inválido');
  alvo = p.normalize(alvo);
  if ((dentroDoPerfil && !dentro(alvo, casa)) || dentro(casa, alvo)) return negar('destino deve ficar abaixo do perfil, ou ser a área local existente já configurada');
  if (dados && (dentro(alvo, dados) || dentro(dados, alvo))) return negar('destino cruza o estado da aplicação');
  if (alvo.split(/[\\/]/).some(s => /onedrive|^(windows|program files(?: \(x86\))?|programdata|\$recycle.bin|system volume information)$/i.test(s) || PROIBIDOS.nomes.some(r => r.test(s)))) return negar('segmento protegido ou sincronizado');
  for (const n of PROIBIDOS.casa) if (dentro(alvo, p.join(casa, n))) return negar('destino em caminho de controle');
  for (const n of PROIBIDOS.absolutos) if (p.isAbsolute(n) && (dentro(alvo, n) || dentro(n, alvo))) return negar('destino em caminho de controle');
  try {
    // Cada ancestral é lstat + realpath: junction/link mesmo quando retorna à mesma árvore é recusado.
    let cur = ausente ? p.dirname(alvo) : alvo;
    for (;;) {
      const st = io.lstatSync(cur);
      if (!st.isDirectory() || st.isSymbolicLink() || !igual(io.realpathSync(cur), cur)) return negar('pai ou raiz não canônico: link ou junction');
      if (p.dirname(cur) === cur) break;
      cur = p.dirname(cur);
    }
    for (const s of sincronizadas?.pastas || []) if (dentro(alvo, s.caminho) || dentro(s.caminho, alvo)) return negar(`destino cruza pasta sincronizada (${s.por})`);
    if (plataforma !== 'win32') {
      const c = conferirRaiz(alvo, { home: casa, sincronizadas });
      motivos.push(...c.motivos.filter(m => !(ausente && m.startsWith('a pasta-raiz não existe ('))));
    }
    return { ok: motivos.length === 0, motivos, real: alvo };
  } catch (e) { return negar(`não foi possível conferir pai/raiz (${e.code || 'IO'})`); }
}

export function areaPortatil({ casa = os.homedir(), plataforma = process.platform, env = process.env, io = fs, dados, soLeitura = false, sincronizadas = pastasSincronizadas({ home: casa, plataforma, env, io }) } = {}) {
  const p = plataforma === 'win32' ? path.win32 : path.posix;
  const opc = { casa, plataforma, io, dados, sincronizadas };
  const avaliar = (raiz, opcoes = opc) => {
    if (plataforma === 'win32' && !localWindows(raiz)) return { raiz, pronta: false, preparar: false, motivos: ['destino fora de uma unidade local ou em namespace não permitido'] };
    raiz = p.normalize(raiz);
    let ausente = false;
    try { io.lstatSync(raiz); } catch (e) { if (e.code === 'ENOENT') ausente = true; else return { raiz, pronta: false, preparar: false, motivos: [`acesso ao destino negado (${e.code})`] }; }
    const c = conferirArea(raiz, opcoes, ausente);
    return { raiz, pronta: !ausente && c.ok, preparar: ausente && c.ok && !soLeitura, motivos: c.motivos };
  };
  if (env.KOEMA_HARNESS_RAIZ) {
    const a = avaliar(env.KOEMA_HARNESS_RAIZ, { ...opc, dentroDoPerfil: false });
    return { ...a, preparar: false, motivos: [...a.motivos, ...(!a.pronta ? ['Override manual: confira e prepare a pasta fora deste botão.'] : [])] };
  }
  const padrao = avaliar(p.join(casa, 'Koema-area'));
  let a = padrao;
  // Alternativa só para casa sincronizada, não para mascarar falhas de coleta ou acesso.
  let casaReal = casa;
  try { if (plataforma !== 'win32' || localWindows(casa)) casaReal = io.realpathSync(casa); } catch { /* avaliação do destino já conserva a negativa */ }
  const redirecionada = /onedrive/i.test(casaReal) || sincronizadas.pastas.some(s => casaReal.toLowerCase() === s.caminho.toLowerCase() || casaReal.toLowerCase().startsWith(s.caminho.toLowerCase() + p.sep));
  if (!padrao.pronta && !padrao.preparar && plataforma === 'win32' && redirecionada && env.LOCALAPPDATA) {
    // O perfil físico pode diferir da casa redirecionada; USERPROFILE vem apenas do servidor.
    a = areaLocal();
  }
  function areaLocal() {
    const perfil = env.USERPROFILE;
    if (!perfil || !p.isAbsolute(perfil)) return { ...padrao, preparar: false, motivos: [...padrao.motivos, 'perfil local indisponível'] };
    return avaliar(p.join(env.LOCALAPPDATA, 'Koema-area'), { ...opc, casa: perfil });
  }
  if (soLeitura) return { ...a, preparar: false, motivos: [...a.motivos, 'instância explicitamente só leitura'] };
  return a;
}

export function prepararArea(opc, { corpo = {}, ocupado = false } = {}) {
  if (!corpo || Array.isArray(corpo) || typeof corpo !== 'object' || Object.keys(corpo).length) recusa(400, 'corpo deve ser vazio; destino decidido pelo servidor');
  if (ocupado) recusa(409, 'há um turno em curso; conclua antes de preparar');
  const a = areaPortatil(opc);
  const plataforma = opc.plataforma ?? process.platform, env = opc.env ?? process.env;
  const p = plataforma === 'win32' ? path.win32 : path.posix;
  if (opc.soLeitura || env.KOEMA_HARNESS_RAIZ || (!a.preparar && !a.pronta)) recusa(403, a.motivos.join('; ') || 'preparo indisponível');
  // Última checagem no ponto de efeito. A opção manual nunca cria, e o Windows
  // não acessa UNC/namespace ou caminho relativo, mesmo no caso LOCALAPPDATA.
  if (!p.isAbsolute(a.raiz) || p.normalize(a.raiz) !== a.raiz || (plataforma === 'win32' && !localWindows(a.raiz))) {
    recusa(403, 'destino não é uma pasta absoluta local normalizada; nenhuma pasta foi criada');
  }
  if (!a.pronta) try { (opc.io || fs).mkdirSync(a.raiz, { mode: 0o700 }); } catch (e) { if (e.code !== 'EEXIST') recusa(403, `não foi possível preparar a pasta (${e.code || 'IO'}); escrita permanece bloqueada`); }
  const depois = areaPortatil(opc);
  if (!depois.pronta || depois.raiz !== a.raiz) recusa(409, 'destino mudou ou falhou após criar; escrita permanece bloqueada');
  return { feito: 'Pasta preparada. Reabra o app para conferir o serviço e concluir. A conversa continua em leitura; seu rascunho permanece nesta janela. Guarde-o antes de fechar.', recarga: 'reabrir_app', raiz: a.raiz };
}

// Abrir o portátil prepara apenas o destino padrão já validado. Falha não
// impede abrir o app e não libera escrita, nem altera o modo da conversa.
export function areaNaAbertura(opc) {
  const antes = areaPortatil(opc);
  if (!antes.preparar) return antes;
  try { prepararArea(opc); }
  catch {
    return { ...antes, preparar: false, motivos: ['Não consegui preparar a pasta de trabalho. Confira as permissões da pasta.'] };
  }
  return areaPortatil(opc);
}

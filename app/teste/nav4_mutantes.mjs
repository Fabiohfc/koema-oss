// NAV4 · cada mutação tem de derrubar a prova. Restaura sempre. Rodar: TMPDIR=$HOME/work/nav1_tmp node teste/nav4_mutantes.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const raiz = fileURLToPath(new URL('..', import.meta.url));
const T = ['teste/nav4_leitura_teste.mjs'], D = 'servidor/navegador4/decidir_leitura.mjs', L = 'servidor/navegador4/leitor.mjs';
const M = [
  ['aceita método que não é GET', D, "if (String(req.method).toUpperCase() !== 'GET') return", "if (false) return", T],
  ['método comparado sem normalizar', D, "String(req.method).toUpperCase() !== 'GET'", "String(req.method) !== 'GET'", T],
  ['aceita GET com corpo', D, "if (req.hasPostData || req.postData != null) return", "if (false) return", T],
  ['ignora postData vazio', D, "req.hasPostData || req.postData != null", "req.hasPostData", T],
  ['"nunca" não vale na decisão', D, "if (ehNunca(u.hostname)) return nega('domínio em nunca (empresa/Microsoft 365)');", "", T],
  ['lista não vale na decisão', D, "if (!noLista(u.hostname, permitidos)) return nega('destino fora da lista');", "", T],
  ['loopback do Steel passa', D, "if (INTERNOS_STEEL.includes(u.host)) return", "if (false) return", T],
  ['usuário/senha na URL passam (pedido)', D, "if (u.username || u.password) return nega('usuário/senha na URL não');", "", T],
  ['esquemas estranhos passam', D, "if (!/^https?:$/.test(u.protocol)) return nega(`esquema ${u.protocol} não`);", "", T],
  ['documento data: passa', D, "return req.resourceType === 'Document' ? nega('documento data: não') : { ok: true };", "return { ok: true };", T],
  ['curinga sem ponto (evilexemplo)', D, "h.endsWith(p.slice(1))", "h.endsWith(p.slice(2))", T],
  ['abrir sem checar "nunca"', D, "  if (ehNunca(u.hostname)) throw falha(403, 'domínio em nunca (empresa/Microsoft 365)');\n  if (!noLista(u.hostname, permitidos)) throw falha(403, 'destino fora da lista');\n  return u.href;", "  if (!noLista(u.hostname, permitidos)) throw falha(403, 'destino fora da lista');\n  return u.href;", T],
  ['abrir sem checar a lista', D, "  if (!noLista(u.hostname, permitidos)) throw falha(403, 'destino fora da lista');\n  return u.href;", "  return u.href;", T],
  ['abrir aceita usuário/senha', D, "if (u.username || u.password) throw falha(400, 'url com usuário/senha não');", "", T],
  ['abrir sem teto de tamanho', D, "|| url.length > 2000", "", T],
  ['abrir aceita qualquer esquema', D, "if (!/^https?:$/.test(u.protocol)) throw falha(400, 'só http/https');", "", T],
  ['downloads não são negados', L, "await cdp('Browser.setDownloadBehavior', { behavior: 'deny' });", "", T],
  ['Fetch só na aba (não em worker/iframe)', L, "          await cdp('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, s2);", "          if (ti.type === 'page') await cdp('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, s2);", T],
  ['WebSocket não é bloqueado', L, "await cdp('Network.setBlockedURLs', { urls: BLOQUEAR_WS }, s2);", "", T],
  ['falha de Fetch libera o alvo (falha aberta)', L, "void cdp('Target.closeTarget', { targetId: ti.targetId }).catch(() => {}); return; }\n        if (ti.type === 'page' && sessoes.has(s2)) ativa = s2;", "}\n        if (ti.type === 'page' && sessoes.has(s2)) ativa = s2;", T],
  ['aba extra (popup) não é fechada', L, "if (jaTem) { void cdp('Target.closeTarget', { targetId: ti.targetId }).catch(() => {}); observar({ evento: 'aba-extra-fechada' }); return; }", "", T],
  ['diálogo de JS aceito', L, "{ accept: false }, sid)", "{ accept: true }, sid)", T],
  ['pedido negado é continuado', L, "else negar(m.params, sid, d.motivo);", "else cdp('Fetch.continueRequest', { requestId: m.params.requestId }, sid).catch(() => {});", T],
  ['erro na decisão libera o pedido (falha aberta)', L, "d = { ok: false, motivo: 'erro na decisão' };", "d = { ok: true };", T],
  ['negação não usa BlockedByClient', L, "errorReason: 'BlockedByClient' }, sid)", "errorReason: 'Failed' }, sid)", T],
  ['sem fila (operações simultâneas)', L, "const p = fila.then(() => { viva(); return fn(); }); fila = p.catch(() => {}); return p;", "viva(); return fn();", T],
  ['leitor fechado ainda opera', L, "const viva = () => { if (fechado) throw falha(409, 'o leitor está fechado'); };", "const viva = () => {};", T],
  ['texto fora da lista é lido', L, "const sid = await esperaAtiva(); if (hostProibido(urlAtual(sid))) throw falha(403, 'a página atual está fora da lista');\n      const r = await avaliar(`({ u: location.href, t:", "const sid = await esperaAtiva();\n      const r = await avaliar(`({ u: location.href, t:", T],
  ['texto: o documento mudou durante a leitura', L, "if (hostProibido(r?.u ?? '')) throw falha(403, 'o documento mudou para fora da lista durante a leitura'); // o dado vem", "// o dado vem", T],
  ['print fora da lista é tirado', L, "if (hostProibido(urlAtual(sid))) throw falha(403, 'a página atual está fora da lista');\n      const r = await cdp('Page.captureScreenshot'", "const r = await cdp('Page.captureScreenshot'", T],
  ['print sai mesmo se o documento mudou (pós-checagem)', L, "if (hostProibido(String(await avaliar('location.href', sid) ?? ''))) throw falha(403, 'o documento mudou para fora da lista durante o print');", "", T],
  ['URL desconhecida é lida (falha aberta)', L, "} catch { return true; } };", "} catch { return false; } };", T],
  ['esquema estranho na página é lido', L, "if (!/^https?:$/.test(x.protocol)) return u !== 'about:blank';", "if (!/^https?:$/.test(x.protocol)) return false;", T],
  ['seguir ignora a versão da lista', L, "if (versaoDe(l) !== versao) throw falha(409, 'a página mudou: liste os links de novo');", "", T],
  ['seguir ignora o índice inexistente', L, "if (!Number.isInteger(i) || i < 0 || i >= l.length) throw falha(404, 'link inexistente');", "", T],
  ['seguir clica em vez de abrir o href', L, "return abrirInterno(l[i].h);", "return cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: 1, y: 1 }, sid);", T],
  ['links aceitam mailto/javascript', L, "/^https?:\\/\\//i.test(x.h)", "true", T],
  ['link fora da lista aparece como seguível', L, "seguivel: Boolean(h) && !ehNunca(h) && noLista(h, permitidos)", "seguivel: true", T],
  ['rolar sem validação', L, "if (typeof dy !== 'number' || !Number.isFinite(dy) || Math.abs(dy) > TETO_ROLAR) throw", "if (false) throw", T],
  ['rolar injeta texto sem truncar', L, "scrollBy(0, ${Math.trunc(dy)})", "scrollBy(0, ${dy})", T],
  ['URL do estado sem máscara', L, "pagina: sessoes.get(ativa)?.url ? mascararUrl(sessoes.get(ativa).url) : null", "pagina: sessoes.get(ativa)?.url ?? null", T],
  ['texto sem limpar', L, "texto: limpar(String(r.t ?? ''))", "texto: String(r.t ?? '')", T],
  ['aba nova é aceita como segunda', L, "const jaTem = [...sessoes.values()].find((x) => x.tipo === 'page');", "const jaTem = null;", T],
  ['worker não é fechado', L, "if (TIPOS_WORKER.includes(ti.type)) { void cdp('Target.closeTarget'", "if (false) { void cdp('Target.closeTarget'", T],
  ['script anti-WebSocket não é injetado', L, "await cdp('Page.addScriptToEvaluateOnNewDocument', { source: NEUTRALIZA_WS, runImmediately: true }, s2);", "", T],
  ['script sem runImmediately', L, "runImmediately: true", "runImmediately: false", T],
  ['script deixa a página recuperar o WebSocket', L, "writable: false, configurable: false", "writable: true, configurable: true", T],
  ['script só na aba, não no iframe', L, "if (ti.type === 'page' || ti.type === 'iframe') { await cdp('Page.enable'", "if (ti.type === 'page') { await cdp('Page.enable'", T],
  ['aba fica ativa antes do portão pronto', L, "sessoes.set(s2, ent);", "sessoes.set(s2, ent); if (ti.type === 'page') ativa = s2;", T],
  ['sem autoattach recursivo', L, "if (ti.type === 'page' || ti.type === 'iframe') await cdp('Target.setAutoAttach'", "if (false) await cdp('Target.setAutoAttach'", T],
  ['texto de outro documento sai', L, "if (hostProibido(r?.u ?? '')) throw falha(403, 'o documento mudou para fora da lista durante a leitura'); // o dado vem", "// o dado vem", T],
  ['print de outro documento sai', L, "if (hostProibido(String(await avaliar('location.href', sid) ?? ''))) throw falha(403, 'o documento mudou para fora da lista durante o print');", "", T],
  ['versão da lista sem a URL do documento', L, "JSON.stringify([l.doc ?? '', l.map((x) => x.h)])", "JSON.stringify(l.map((x) => x.h))", T],
  ['título sem limpar', L, "titulo: limpar(String(sessoes.get(sid)?.titulo ?? '')).slice(0, 200)", "titulo: String(sessoes.get(sid)?.titulo ?? '').slice(0, 200)", T],
  ['sessoes() cru', L, "url: mascararUrl(String(v.url ?? '')), titulo: limpar(String(v.titulo ?? ''))", "url: String(v.url ?? ''), titulo: String(v.titulo ?? '')", T],
  ['leitor expõe o cdp cru', L, "    sessoes: () => [...sessoes.entries()].map", "    cdp, sessoes: () => [...sessoes.entries()].map", T],
  ['anexo repetido não é retomado', L, "(sessoes.has(jaTem.sid) ? cdp('Runtime.runIfWaitingForDebugger', {}, s2).catch(() => {}) : null)", "null", T],
  ['href do link sem máscara', L, "href: mascararUrl(x.h)", "href: x.h", T],
  ['abrir não espera o documento pronto', L, "['loading', 'interactive'].includes(await avaliar('document.readyState', sid).catch(() => null))", "false", T],
  ['abrir não marca o documento anterior', L, "await avaliar(`window.__nav4 = '${marca}'`, sid).catch(() => {});", "", T],
  ['abrir aceita load event do documento anterior', L, "(await avaliar('window.__nav4', sid).catch(() => null)) === marca", "false", T],
  ['anexo repetido retoma sem esperar o portão original', L, "void Promise.resolve(jaTem.pronto).catch(() => {}).then(() =>", "void Promise.resolve().then(() =>", T],
  ['superfície ganha digitar', L, "    abrir: (url) => serie(() => abrirInterno(url)),", "    abrir: (url) => serie(() => abrirInterno(url)),\n    digitar: (t) => cdp('Input.insertText', { text: t }),", T],
];
const roda = (t) => spawnSync(process.execPath, ['--test', ...t], { cwd: raiz, encoding: 'utf8', timeout: 100000, env: process.env });
const base = roda(T); if (base.status !== 0 || /^not ok/m.test(base.stdout || '')) { console.log('ABORTADO: a prova não está verde sem mutação'); process.exit(2); }
let vivos = 0;
for (const [nome, arq, de, para, testes] of M) {
  const f = raiz + arq, orig = fs.readFileSync(f, 'utf8');
  if (!orig.includes(de)) { console.log(`INVÁLIDO   ${nome}`); vivos++; continue; }
  let morto = false; try { fs.writeFileSync(f, orig.replace(de, () => para)); const r = roda(testes); morto = r.status !== 0 && (/^not ok/m.test(r.stdout || '') || r.signal === 'SIGTERM' || r.error?.code === 'ETIMEDOUT'); } finally { fs.writeFileSync(f, orig); }
  if (!morto) vivos++; console.log(`${morto ? 'MORTO     ' : 'SOBREVIVEU'} ${nome}`);
}
console.log(`# mutantes: ${M.length}, sobreviventes/inválidos: ${vivos}`); process.exit(vivos ? 1 : 0);

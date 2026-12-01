// Item 7.2 · filho do executor de capacidades: roda `function rodar(entrada)` no QuickJS-WASM, sem API de host.
// Pedido JSON no stdin { codigo, entrada, paredeMs, quickjs }; resposta JSON no stdout { ok, saida } | { ok:false, motivo }.
// Iniciado pela ponte com --permission (leitura só do pacote QuickJS e deste arquivo; sem escrita, filho nem worker).
'use strict';
// TIME-PORTATIL 1.1.4 (R13): também roda como thread da ponte quando o app empacotado não tem ELECTRON_RUN_AS_NODE (fuse desligado).
// Na thread o RSS é o da ponte inteira: o teto vale sobre o crescimento desde a linha de base `rssBase`.
const wt = require('node:worker_threads'), emThread = !wt.isMainThread;
const TETO_MALLOC = 32 * 1024 ** 2, TETO_RSS = 256 * 1024 ** 2, BASE_RSS = emThread ? wt.workerData.rssBase || 0 : 0;
// Dois tetos: a saída JSON (UTF-8) ≤ 64 KB; o quadro de transporte (envelope { ok, saida }) ≤ 96 KB.
const TETO_SAIDA = 64 * 1024, TETO_QUADRO = 96 * 1024, TETO_ERRO = 2048;
const ACIMA = { ok: false, motivo: 'saída acima de 64 KB' };
const responde = (r) => {
  const t = Buffer.byteLength(JSON.stringify(r)) > TETO_QUADRO ? { ok: false, motivo: 'resposta acima do quadro de 96 KB' } : r;
  emThread ? wt.parentPort.postMessage(t) : process.stdout.write(JSON.stringify(t));
};

// Prelúdio (evalCode próprio, antes do código recebido): relógio fixo novo (sem herdar nem guardar o Date original),
// aleatório com semente fixa, globais não graváveis e um ADAPTADOR com estado privado. As referências que medem o resultado
// (JSON, Promise, slice, Object.create) são capturadas aqui, ligadas com bind: trocar JSON/Promise/protótipos depois não
// altera a medida. O resultado volta numa caixa sem protótipo que só o host recebe; nenhum global serve de canal.
// O valor do prelúdio é [adaptador, fatia]; o host retém as duas alças.
const PRELUDIO = `(() => { const ISO = '1970-01-01T00:00:00.000Z', fixo = (o, k, value) => Object.defineProperty(o, k, { value, writable: false, enumerable: false, configurable: false });
  class Date { getTime() { return 0; } valueOf() { return 0; } toISOString() { return ISO; } toJSON() { return ISO; } toString() { return ISO; } static now() { return 0; } }
  fixo(globalThis, 'Date', Date);
  let s = 0x2545f491; fixo(Math, 'random', () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; });
  const chama = Function.prototype.call, liga = (f) => chama.bind(f);
  const stringify = JSON.stringify, parse = JSON.parse, resolver = Promise.resolve.bind(Promise), entao = liga(Promise.prototype.then);
  const fatia = liga(String.prototype.slice), Texto = String, caixaNova = Object.create.bind(Object, null), tipo = (x) => typeof x;
  const textoDe = (e) => { try { const t = Texto(e); return tipo(t) === 'string' ? fatia(t, 0, ${TETO_ERRO}) : '(erro sem mensagem textual)'; } catch { return '(erro sem mensagem textual)'; } };
  const adaptador = (entradaTxt) => {
    const caixa = caixaNova();
    const ok = (v) => { let t; try { t = stringify(v); } catch (e) { caixa.erro = textoDe(e); return; } if (tipo(t) === 'string') caixa.saida = t; else caixa.erro = 'retorno não serializável em JSON'; };
    try { entao(resolver(rodar(parse(entradaTxt))), ok, (e) => { caixa.erro = textoDe(e); }); } catch (e) { caixa.erro = textoDe(e); }
    return caixa;
  };
  return [adaptador, (x, n) => fatia(x, 0, n)]; })()`;
const CONFERE = "Date.now() === 0 && new Date().getTime() === 0 && typeof fetch === 'undefined' && typeof require === 'undefined' && typeof process === 'undefined'";

function executa({ codigo, entrada, paredeMs, quickjs }) {
  require(quickjs).getQuickJS().then((QJS) => {
    const rt = QJS.newRuntime(); rt.setMemoryLimit(TETO_MALLOC);
    const vm = rt.newContext();
    const fim = Date.now() + paredeMs; let motivo = null, ultima = 0;
    rt.setInterruptHandler(() => {
      if (Date.now() > fim) return (motivo = `tempo esgotado (${paredeMs / 1000} s)`);
      if (process.memoryUsage.rss() - BASE_RSS > TETO_RSS) return (motivo = 'memória acima do teto (256 MB)');
      if (Date.now() - ultima < 20) return false; // medir o runtime aloca dentro dele: no máximo a cada 20 ms
      // 0.23.0 não expõe malloc_size. memory_used_size cresce ao menos o volume alocado (medido no teste: string, array,
      // Uint8Array): é um substituto conservador. O teto que vale de fato é o de RSS acima.
      ultima = Date.now(); const h = rt.computeMemoryUsage(); const m = vm.getProp(h, 'memory_used_size'), u = vm.getNumber(m); m.dispose(); h.dispose();
      return u > TETO_MALLOC && (motivo = 'memória acima do teto (32 MB)');
    });

    // Corte interno (interrupt handler: tempo ou memória) leva corte:'interno'; a morte pela ponte é marcada lá como 'externo'.
    const sai = (r) => responde(motivo ? { ok: false, motivo, corte: 'interno' } : r);
    const pre = vm.evalCode(PRELUDIO);
    if (pre.error) { pre.error.dispose(); return sai({ ok: false, motivo: 'executor falhou: prelúdio não rodou' }); }
    const adaptador = vm.getProp(pre.value, 0), fatia = vm.getProp(pre.value, 1); pre.value.dispose();
    const conf = vm.evalCode(CONFERE); const certo = !conf.error && vm.typeof(conf.value) === 'boolean' && vm.dump(conf.value) === true; // ainda sem código do usuário
    (conf.error || conf.value).dispose();
    if (!certo) return sai({ ok: false, motivo: 'executor falhou: prelúdio não se confirmou' });

    // Valores vindos do código são não confiáveis: tipo e tamanho (unidades UTF-16) conferidos ANTES de converter para o host.
    // Texto longo é cortado pela fatia capturada no prelúdio; o corte é conferido uma vez, sem recursão.
    const comprimento = (h) => { const l = vm.getProp(h, 'length'), n = vm.getNumber(l); l.dispose(); return n; };
    const texto = (h, teto) => {
      if (vm.typeof(h) !== 'string') return null;
      if (comprimento(h) <= teto) return vm.getString(h);
      const t = vm.newNumber(teto), r = vm.callFunction(fatia, vm.undefined, h, t); t.dispose();
      if (r.error) { r.error.dispose(); return null; }
      const c = vm.typeof(r.value) === 'string' && comprimento(r.value) <= teto ? vm.getString(r.value) : null; r.value.dispose(); return c;
    };
    const mensagem = (h) => {
      let m = texto(h, TETO_ERRO);
      if (m === null && vm.typeof(h) === 'object') { try { const p = vm.getProp(h, 'message'); m = texto(p, TETO_ERRO); p.dispose(); } catch { m = null; } } // getter pode lançar
      h.dispose(); return m ?? '(erro sem mensagem textual)';
    };

    const r = vm.evalCode(codigo);
    if (r.error) return sai({ ok: false, motivo: `erro no código: ${mensagem(r.error)}` });
    r.value.dispose();
    const ent = vm.newString(JSON.stringify(entrada)), chamada = vm.callFunction(adaptador, vm.undefined, ent); ent.dispose();
    if (chamada.error) return sai({ ok: false, motivo: `erro no código: ${mensagem(chamada.error)}` });
    const caixa = chamada.value;
    const jobs = rt.executePendingJobs(); if (jobs.error) return sai({ ok: false, motivo: `erro no código: ${mensagem(jobs.error)}` });
    if (motivo) return sai({});
    const erro = vm.getProp(caixa, 'erro'), saida = vm.getProp(caixa, 'saida'); caixa.dispose();
    if (vm.typeof(erro) !== 'undefined') { saida.dispose(); return sai({ ok: false, motivo: `erro no código: ${mensagem(erro)}` }); }
    erro.dispose();
    if (vm.typeof(saida) !== 'string') { saida.dispose(); return sai({ ok: false, motivo: 'capacidade não terminou (promessa pendente)' }); }
    // ≤ 64 K unidades UTF-16 → no máximo 192 KB na conversão; depois o teto exato em bytes UTF-8.
    if (comprimento(saida) > TETO_SAIDA) { saida.dispose(); return sai(ACIMA); }
    const s = vm.getString(saida); saida.dispose();
    if (Buffer.byteLength(s) > TETO_SAIDA) return sai(ACIMA);
    sai({ ok: true, saida: JSON.parse(s) });
  }).catch((e) => responde({ ok: false, motivo: `executor falhou: ${e?.message || e}` }));
}
if (emThread) executa(wt.workerData);
else { let txt = ''; process.stdin.setEncoding('utf8').on('data', (d) => { txt += d; }).on('end', () => executa(JSON.parse(txt))); }

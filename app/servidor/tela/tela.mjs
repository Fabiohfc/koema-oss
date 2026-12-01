// Onda 19c (seção 12) · painel "Uso do computador". O uso do computador (ver a tela, mouse, teclado) mora FORA do app, no mod do kernel
// koema-tela. Esta ponte só LÊ o que o mod deixa em disco (o log de ações e os prints) e mexe em duas coisas: o arquivo PAUSAR (a parada de
// emergência que o próprio mod obedece) e a lista de apps e janelas permitidos, que fica na pasta de dados do app.
// Pastas por variável de ambiente (o teste aponta para uma pasta de mentira): KOEMA_TELA_DIR (a mesma do mod; padrão ~/.koema/tela) e
// KOEMA_TELA_PRINTS (padrão <KOEMA_TELA_DIR>/prints). Convenção dos prints: <prints>/<screenshot_id>.png. O "antes" de uma ação é o print do
// `screenshot_id` que ela usou; o "depois" é o campo `depois` da linha (se o mod anotar) ou o print usado pela ação seguinte em até 15 s.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exigeConfirmacao, recusa, tenta, limpa } from '../onda2/comum.mjs';
import { julgarPng } from './juiz.mjs';

const NOME_PRINT = /^[A-Za-z0-9_-]{1,64}$/, TETO_PRINT = 12e6, JANELA_DEPOIS_MS = 15000;
const ROTULO = { tela_click: 'clique', tela_type: 'digitou', tela_key: 'tecla', tela_scroll: 'rolagem', tela_move: 'moveu o mouse', tela_screenshot: 'captura' };
const texto = (v, max = 120) => limpa(String(v ?? '')).replace(/[\x00-\x1f]+/g, ' ').slice(0, max);
function alvoDe(f, a = {}) {
  const ponto = Number.isFinite(a.x) && Number.isFinite(a.y) ? `(${a.x}, ${a.y})` : '';
  if (f === 'tela_type') return typeof a.text === 'string' ? `"${texto(a.text, 60)}"` : '';
  if (f === 'tela_key') return texto(a.combo, 40);
  if (f === 'tela_scroll') return `${ponto} ${a.dy > 0 ? 'para baixo' : 'para cima'}`.trim();
  return f === 'tela_click' && a.button && a.button !== 'left' ? `${ponto} botão ${texto(a.button, 10)}` : ponto;
}

export function dirTela(env = process.env) { return env.KOEMA_TELA_DIR ? path.resolve(env.KOEMA_TELA_DIR) : path.join(os.homedir(), '.koema/tela'); }

export function criarTela({ dados, env = process.env, dir = dirTela(env), prints = env.KOEMA_TELA_PRINTS ? path.resolve(env.KOEMA_TELA_PRINTS) : path.join(dir, 'prints') }) {
  const arqPausar = path.join(dir, 'PAUSAR'), arqLog = path.join(dir, 'acoes.log'), arqPermitidos = path.join(dados, 'tela_permitidos.json');
  const vereditos = new Map(); // "antes|depois|ferramenta|x|y" → veredito (a comparação lê dois PNG inteiros: uma vez só por par)

  const permitidos = () => { const l = tenta(() => JSON.parse(fs.readFileSync(arqPermitidos, 'utf8')).permitidos, null); return Array.isArray(l) ? l.filter((x) => typeof x === 'string' && x.trim()).slice(0, 50) : []; };
  const arqPrint = (id) => (typeof id === 'string' && NOME_PRINT.test(id) ? path.join(prints, `${id}.png`) : null);
  const temPrint = (id) => { const a = arqPrint(id); return Boolean(a && tenta(() => fs.lstatSync(a).isFile(), false)); };
  const lePrint = (id) => {
    const a = arqPrint(id); if (!a) return null;
    return tenta(() => {
      const fd = fs.openSync(a, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
      try { const s = fs.fstatSync(fd); return s.isFile() && s.size <= TETO_PRINT ? fs.readFileSync(fd) : null; }
      finally { fs.closeSync(fd); }
    }, null);
  };
  // só o fim do arquivo: o log é append-only e cresce para sempre
  const linhas = (n) => tenta(() => { const t = fs.statSync(arqLog).size, de = Math.max(0, t - 400e3), fd = fs.openSync(arqLog, 'r'); try { const b = Buffer.alloc(t - de); fs.readSync(fd, b, 0, b.length, de); return b.toString('utf8').split('\n').slice(de ? 1 : 0).filter(Boolean).slice(-n); } finally { fs.closeSync(fd); } }, []);

  function juiz(a, novos) {
    if (!a.antes || !a.depois) return null;
    const chave = `${a.antes}|${a.depois}|${a.ferramenta}|${a.args?.x}|${a.args?.y}`;
    if (!vereditos.has(chave)) {
      if (novos.n >= 8) return { veredito: 'pendente', rotulo: 'comparando…' }; // teto por leitura: a tela pede de novo e o resto vem do cache
      novos.n++;
      const b1 = lePrint(a.antes), b2 = lePrint(a.depois);
      const v = b1 && b2 ? julgarPng(b1, b2, { ferramenta: a.ferramenta, args: a.args }) : null;
      if (v) vereditos.set(chave, v); // captura ainda sendo gravada é tentada novamente na próxima leitura
      if (vereditos.size > 400) vereditos.delete(vereditos.keys().next().value);
    }
    return vereditos.get(chave) || null;
  }

  return {
    dir, prints,
    estado() {
      const lista = permitidos(), baixo = lista.map((x) => x.toLowerCase());
      const cru = linhas(80).map((l) => tenta(() => JSON.parse(l), null)).filter((x) => x && typeof x.ferramenta === 'string');
      const acoes = cru.map((x, i) => {
        const em = Date.parse(x.ts) || null, ok = x.resultado === 'ok', antes = typeof x.args?.screenshot_id === 'string' && temPrint(x.args.screenshot_id) ? x.args.screenshot_id : null;
        let depois = typeof x.depois === 'string' && temPrint(x.depois) ? x.depois : null;
        if (!depois && ok) { // a ação seguinte usa o print que esta devolveu
          const prox = cru.slice(i + 1).find((y) => typeof y.args?.screenshot_id === 'string' && y.args.screenshot_id !== x.args?.screenshot_id);
          if (prox && em && (Date.parse(prox.ts) || Infinity) - em <= JANELA_DEPOIS_MS && temPrint(prox.args.screenshot_id)) depois = prox.args.screenshot_id;
        }
        const janela = typeof x.janela === 'string' ? texto(x.janela, 80) : null;
        return { n: i, em, ferramenta: x.ferramenta, args: x.args, acao: ROTULO[x.ferramenta] || texto(x.ferramenta, 30), alvo: alvoDe(x.ferramenta, x.args), janela, ok,
          motivo: ok ? null : texto(String(x.resultado || '').replace(/^recusado:\s*/, ''), 160), recusada: /^recusado/.test(String(x.resultado || '')),
          fora_da_lista: Boolean(ok && janela && baixo.length && !baixo.some((p) => janela.toLowerCase().includes(p))), antes, depois };
      }).reverse();
      const novos = { n: 0 };
      for (const a of acoes) { a.juiz = a.ok && a.ferramenta !== 'tela_screenshot' ? juiz(a, novos) : null; delete a.args; delete a.ferramenta; }
      const ultimo = tenta(() => fs.readdirSync(prints).filter((n) => n.endsWith('.png') && NOME_PRINT.test(n.slice(0, -4)) && temPrint(n.slice(0, -4))).map((n) => ({ id: n.slice(0, -4), em: fs.statSync(path.join(prints, n)).mtimeMs })).sort((a, b) => b.em - a.em)[0], null) || null;
      const pausa = tenta(() => fs.statSync(arqPausar).mtimeMs, null);
      return { instalado: fs.existsSync(dir), pausado: pausa !== null, pausado_desde: pausa, ultimo_print: ultimo, acoes: acoes.slice(0, 60), permitidos: lista,
        guarda_prints: fs.existsSync(prints), fora_da_lista: acoes.filter((a) => a.fora_da_lista).length };
    },
    print(id) { const b = lePrint(String(id || '')); return { id, imagem: b ? `data:image/png;base64,${b.toString('base64')}` : null }; },
    /** Parada de emergência: cria o PAUSAR (o mod recusa toda entrada enquanto ele existir). Vale na hora, sem confirmação. */
    pausar() { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(arqPausar, `pausado pelo app em ${new Date().toISOString()}\n`, { flag: 'a', mode: 0o600 }); return { feito: 'uso do computador pausado: mouse e teclado recusados até você retomar', pausado: true }; },
    /** Retomar devolve mouse e teclado ao agente: pede confirmação. */
    retomar(c = {}) {
      if (!fs.existsSync(arqPausar)) return { feito: 'já estava ativo', pausado: false };
      exigeConfirmacao(c, 'Retomar o uso do computador: o agente volta a poder mexer no mouse e no teclado desta máquina (as outras travas do koema-tela continuam valendo).');
      fs.rmSync(arqPausar, { force: true });
      return { feito: 'uso do computador retomado', pausado: false };
    },
    gravarPermitidos(c = {}) {
      if (!Array.isArray(c.permitidos) || c.permitidos.length > 50 || !c.permitidos.every((x) => typeof x === 'string' && x.trim() && x.length <= 80 && !/[\x00-\x1f]/.test(x))) recusa(400, 'a lista aceita até 50 nomes de app ou janela, cada um com até 80 caracteres');
      const lista = [...new Set(c.permitidos.map((x) => x.trim()))];
      fs.mkdirSync(dados, { recursive: true }); fs.writeFileSync(`${arqPermitidos}.tmp`, JSON.stringify({ permitidos: lista }, null, 1), { mode: 0o600 }); fs.renameSync(`${arqPermitidos}.tmp`, arqPermitidos);
      return { feito: lista.length ? `lista guardada: ${lista.length} ${lista.length === 1 ? 'nome' : 'nomes'}` : 'lista esvaziada: nenhuma janela é marcada', permitidos: lista };
    },
  };
}

export function registrarTela(r, t, P = '/api/k/o2/tela') {
  r.leitura(P, () => t.estado());
  r.leitura(`${P}/print`, (q) => t.print(q.get('id')));
  r.escrita(`${P}/pausar`, () => t.pausar());
  r.escrita(`${P}/retomar`, (c) => t.retomar(c));
  r.escrita(`${P}/permitidos`, (c) => t.gravarPermitidos(c));
}

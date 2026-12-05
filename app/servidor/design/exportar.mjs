// Exportar: HTML → PDF pelo Chrome headless que já está na máquina (sem rede, perfil próprio, nenhuma janela) e PDF → PNG pelo pdftoppm.
// D578: medição de contraste AA e transbordo de texto via CDP (Chrome DevTools Protocol) antes de devolver o PDF.
// Nada é baixado nem instalado: programa ausente = "não disponível: <motivo>".
import { achar } from '../plataforma/binarios.mjs';
import { classeWebSocket } from '../comum_ws.mjs';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { mataGrupo } from '../plataforma/processo.mjs';

const noPath = (nomes, env) => { for (const d of String(env.PATH || '').split(path.delimiter)) for (const n of nomes) { const p = path.join(d, n); if (d && fs.existsSync(p)) return p; } return null; };
const rodaPadrao = (cmd, args, { timeout }) => new Promise((ok) => execFile(cmd, args, { timeout, killSignal: 'SIGKILL', maxBuffer: 1 << 20 }, (e, out, err) => ok({ ok: !e, saida: `${out || ''}${err || ''}` })));

export class NaoDisponivel extends Error { constructor(motivo) { super(`não disponível: ${motivo}`); this.naoDisponivel = true; } }

/** D578: mede contraste AA e transbordo de texto via CDP no Chrome headless que já está aberto.
 *  Retorna array de erros [{ tipo, id, detalhe }], [] se mediu e está tudo OK, ou null se não conseguiu medir
 *  (quem chama marca "nao_feita": medição que não aconteceu nunca vira aprovação). */
async function medirQualidade(url, porta = 9222, timeoutMs = 8000) {
  try {
    const listar = () => new Promise((ok, falha) => {
      const req = http.get(`http://127.0.0.1:${porta}/json`, { timeout: timeoutMs }, (res) => {
        let d = ''; res.on('data', (c) => d += c); res.on('end', () => { try { ok(JSON.parse(d)); } catch { falha(new Error('CDP: resposta inválida')); } });
      }); req.on('error', falha); req.on('timeout', () => { req.destroy(); falha(new Error('CDP: timeout')); });
    });
    // A aba aparece no /json um pouco depois do DevToolsActivePort (no Windows, às vezes segundos): espera por ela.
    const mesma = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
    let alvo = null;
    for (const fim = Date.now() + timeoutMs; !alvo && Date.now() < fim;) {
      const lista = await listar().catch(() => []);
      alvo = Array.isArray(lista) && lista.find((t) => t.type === 'page' && t.webSocketDebuggerUrl && mesma(t.url, url));
      if (!alvo) await new Promise((r) => setTimeout(r, 100));
    }
    if (!alvo) return null;
    const WebSocket = await classeWebSocket(); if (!WebSocket) return null; // onda 26: pacote ws ou o WebSocket do Node
    const erros = []; let completo = false;
    await new Promise((ok) => {
      const ws = new WebSocket(alvo.webSocketDebuggerUrl);
      let id = 1; const pendentes = new Map();
      const enviar = (method, params = {}) => new Promise((res) => { const i = id++; pendentes.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
      ws.on('message', (raw) => { try { const m = JSON.parse(String(raw)); if (m.id && pendentes.has(m.id)) { pendentes.get(m.id)(m.result); pendentes.delete(m.id); } } catch {} });
      ws.on('open', async () => {
        try {
          await enviar('Runtime.enable');
          // A aba pode aparecer no /json com o documento ainda carregando: medir DOM vazio dava "nenhum erro" (falso aprovado).
          await enviar('Runtime.evaluate', { expression: `new Promise((r) => document.readyState === 'complete' ? r(true) : addEventListener('load', () => r(true), { once: true }))`, awaitPromise: true, returnByValue: true });
          await enviar('Runtime.evaluate', { expression: 'document.fonts.ready.then(() => true)', awaitPromise: true, returnByValue: true });
          const rQtd = await enviar('Runtime.evaluate', { expression: `document.querySelectorAll('[data-element-id]').length`, returnByValue: true });
          // Contraste: varre elementos com data-element-id, lê cor do texto e do fundo computados, calcula razão
          const rContraste = await enviar('Runtime.evaluate', { expression: `(() => {
            const els = [...document.querySelectorAll('[data-element-id]')].filter(el => ['titulo','texto','numero'].includes(el.dataset.elementType)).flatMap(el => el.dataset.elementType === 'numero' ? [...el.children] : [el]);
            const erros = [];
            for (const el of els) {
              const s = getComputedStyle(el);
              if (!el.textContent.trim()) continue;
              const fg = s.color; let fundo = el, bg = s.backgroundColor;
              const pos = el.getBoundingClientRect();
              window.scrollTo(0, window.scrollY + pos.top - window.innerHeight/2);
              const r = el.getBoundingClientRect();
              const camadas = document.elementsFromPoint(r.left+r.width/2, r.top+r.height/2);
              const solida = camadas.find(a => { const c = getComputedStyle(a).backgroundColor; return c !== 'transparent' && !/rgba\\([^)]*,\\s*0\\)/.test(c); });
              if (solida) bg = getComputedStyle(solida).backgroundColor;
              while (bg === 'transparent' || /rgba\\([^)]*,\\s*0\\)/.test(bg)) { fundo = fundo.parentElement; bg = fundo ? getComputedStyle(fundo).backgroundColor : 'rgb(255, 255, 255)'; }
              const parse = (c) => { const m = /rgba?\\(([^)]+)\\)/.exec(c); if (!m) return null; const p = m[1].split(',').map(Number); return [p[0], p[1], p[2]]; };
              const f = parse(fg), b = parse(bg);
              if (!f || !b) continue;
              const lum = ([r,g,b]) => { const a = [r,g,b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126*a[0] + 0.7152*a[1] + 0.0722*a[2]; };
              const l1 = lum(f), l2 = lum(b);
              const razao = (Math.max(l1,l2) + 0.05) / (Math.min(l1,l2) + 0.05);
              const tamanho = parseFloat(s.fontSize);
              const minRazao = tamanho >= 36 ? 3 : 4.5;
              if (razao < minRazao) erros.push({ tipo: 'contraste', id: el.closest('[data-element-id]').dataset.elementId, detalhe: \`razão \${razao.toFixed(1)}:1 < \${minRazao}:1 (texto \${tamanho}px)\` });
            }
            return JSON.stringify(erros);
          })()`, returnByValue: true });
          if (rContraste?.result?.value) for (const e of JSON.parse(rContraste.result.value)) erros.push(e);
          // Transbordo: compara scrollHeight vs clientHeight em elementos de texto
          const rTransbordo = await enviar('Runtime.evaluate', { expression: `(() => {
            const tiposTexto = ['titulo','texto','numero','legenda'];
            const els = document.querySelectorAll('[data-element-id]');
            const erros = [];
            for (const el of els) {
              if (!tiposTexto.includes(el.dataset.elementType)) continue;
              if (el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2) erros.push({ tipo: 'transbordo', id: el.dataset.elementId, detalhe: \`scrollHeight=\${el.scrollHeight} > clientHeight=\${el.clientHeight}\` });
            }
            return JSON.stringify(erros);
          })()`, returnByValue: true });
          if (rTransbordo?.result?.value) for (const e of JSON.parse(rTransbordo.result.value)) erros.push(e);
          completo = rQtd?.result?.value > 0 && typeof rContraste?.result?.value === 'string' && typeof rTransbordo?.result?.value === 'string';
        } catch {} finally { ws.close(); ok(); }
      });
      ws.on('error', () => ok());
      setTimeout(() => { try { ws.close(); } catch {} ok(); }, timeoutMs);
    });
    return completo ? erros : null;
  } catch { return null; } // falha na medição não bloqueia a exportação, mas sai como "nao_feita"
}

export function criarExportador({ env = process.env, chrome = env.KOEMA_DESIGN_CHROME || noPath(['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'], env) || achar('chrome', { env }).caminho, // + lugares conhecidos (Windows, macOS)
  pdftoppm = noPath(['pdftoppm'], env), perfil = env.KOEMA_DESIGN_PERFIL || path.join(os.tmpdir(), 'koema-design-chrome'), roda = rodaPadrao, timeout = 45000, medir = medirQualidade } = {}) {
  let fila = Promise.resolve(); // um Chrome por vez: dois no mesmo perfil brigam pela trava
  const emFila = (fn) => { const p = fila.then(fn, fn); fila = p.catch(() => {}); return p; };

  async function pdf(html, destino, { medirQualidade: habilitarMedicao = true } = {}) {
    if (!chrome || !fs.existsSync(chrome)) throw new NaoDisponivel('não achei o Chrome nem o Chromium nesta máquina (aponte em KOEMA_DESIGN_CHROME)');
    fs.mkdirSync(perfil, { recursive: true, mode: 0o700 });
    const tmp = fs.mkdtempSync(path.join(perfil, 'peca-')), arq = path.join(tmp, 'peca.html'), saida = path.join(tmp, 'peca.pdf');
    let medido = !habilitarMedicao; // medição pedida e não feita vira aviso explícito, nunca aprovação silenciosa
    try {
      fs.writeFileSync(arq, html);
      // D578: abre com remote-debugging-port para medição via CDP antes de gerar PDF
      const pastaPerfil = path.join(tmp, 'perfil');
      const argsBase = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-sync',
        '--disable-component-update', '--host-resolver-rules=MAP * ~NOTFOUND'];
      // Perfil próprio para cada passada: o Chrome da medição morre por SIGKILL e deixa a trava do perfil (macOS derrubava o PDF).
      const comPerfil = (pasta) => [...argsBase, `--user-data-dir=${pasta}`];
      // Abre a página primeiro para medição, depois gera PDF em segunda passada (Chrome headless não faz ambos num único comando)
      if (habilitarMedicao) {
        // Mede enquanto o Chrome está vivo; a versão anterior esperava o processo
        // vencer o timeout antes de consultar o CDP, e a medição ficava sem navegador.
        const filho = spawn(chrome, [...comPerfil(pastaPerfil), '--remote-debugging-port=0', pathToFileURL(arq).href], { stdio: 'ignore', detached: true });
        const fechado = new Promise((r) => filho.once('close', r));
        let falha = null; filho.on('error', (e) => { falha = e; });
        try {
          const ate = Date.now() + timeout, arquivoPorta = path.join(pastaPerfil, 'DevToolsActivePort');
          // Windows: o Chrome cria o arquivo antes de escrever a porta e o segura aberto (EBUSY ou vazio): lê até sair uma porta válida.
          const lerPorta = () => { try { const p = Number(fs.readFileSync(arquivoPorta, 'utf8').split('\n')[0]); return p > 0 && p < 65536 ? p : 0; } catch { return 0; } };
          let portaDebug = 0;
          while (!(portaDebug = lerPorta()) && !falha && filho.exitCode === null && filho.signalCode === null && Date.now() < ate) await new Promise((r) => setTimeout(r, 50));
          if (portaDebug) {
            const errosMedicao = await medir(pathToFileURL(arq).href, portaDebug);
            if (Array.isArray(errosMedicao)) { medido = true; if (errosMedicao.length) return { arquivo: null, erros: errosMedicao }; }
          }
        } finally {
          mataGrupo(filho.pid, 'SIGKILL'); // Windows: sem grupo de processo, o kill(-pid) falhava calado e o await do fechamento travava
          await fechado;
        }
      }
      const r = await roda(chrome, [...comPerfil(path.join(tmp, 'perfil-pdf')), '--no-pdf-header-footer', `--print-to-pdf=${saida}`, pathToFileURL(arq).href], { timeout });
      if (!r.ok) throw new Error(`o Chrome falhou ou excedeu o tempo de exportação${r.saida ? `: ${String(r.saida).trim().slice(-400)}` : ''}`);
      if (!fs.existsSync(saida) || fs.statSync(saida).size < 200) throw new Error(`o Chrome não gerou o PDF${r.ok ? '' : ' (saiu com erro ou passou do tempo)'}`);
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      fs.copyFileSync(saida, destino);
      return { arquivo: destino, bytes: fs.statSync(destino).size, ...(medido ? {} : { medicao: 'nao_feita' }) };
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }

  async function png(html, destino) { // só a primeira página; 96 pontos por polegada = 1 unidade do quadro por pixel
    if (!pdftoppm) throw new NaoDisponivel('PNG sai do PDF pelo pdftoppm (poppler), que não está nesta máquina');
    const tmpPdf = `${destino}.tmp.pdf`;
    try {
      await pdf(html, tmpPdf);
      const r = await roda(pdftoppm, ['-png', '-r', '96', '-f', '1', '-l', '1', '-singlefile', tmpPdf, destino.replace(/\.png$/, '')], { timeout });
      if (!r.ok || !fs.existsSync(destino)) throw new Error('o pdftoppm não gerou o PNG');
      return { arquivo: destino, bytes: fs.statSync(destino).size };
    } finally { fs.rmSync(tmpPdf, { force: true }); }
  }

  return {
    disponivel: () => ({ pdf: chrome && fs.existsSync(chrome) ? { ok: true } : { ok: false, motivo: 'não disponível: Chrome ou Chromium não encontrado' },
      png: pdftoppm ? { ok: true } : { ok: false, motivo: 'não disponível: pdftoppm não encontrado' }, html: { ok: true } }),
    pdf: (html, destino, opcoes) => emFila(() => pdf(html, destino, opcoes)),
    png: (html, destino) => emFila(() => png(html, destino)),
  };
}

// Teste do navegador controlado pelo agente (onda 18) · Chrome via CDP, perfil isolado.
// Usa página HTML local em .tmp_testes/ para validar abrir, ler, clicar, digitar e print.
// Roda com: node --test teste/navegador_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const TMP = path.join(process.cwd(), '.tmp_testes', 'navegador');
const PAGINA_HTML = path.join(TMP, 'pagina.html');

let servidor;
let nav;

async function iniciarServidor() {
  fs.mkdirSync(TMP, { recursive: true });
  fs.writeFileSync(PAGINA_HTML, '<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>Página de Teste Koema</title></head>\n<body>\n<h1 id="titulo">Olá, Koema!</h1>\n<p id="texto">Texto visível para leitura.</p>\n<input id="campo" type="text" placeholder="Digite aqui" />\n<button id="botao" onclick="document.getElementById(\'resultado\').textContent=\'clicado\'">Clique</button>\n<div id="resultado"></div>\n</body></html>', 'utf8');

  return new Promise((ok) => {
    servidor = http.createServer((req, res) => {
      if (req.url === '/' || req.url === '/index.html') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(fs.readFileSync(PAGINA_HTML));
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    servidor.listen(0, '127.0.0.1', () => ok());
  });
}

before(async () => {
  await iniciarServidor();
  nav = await import('../servidor/navegador/navegador.mjs');
});

after(() => {
  nav?.fecharSessao();
  servidor?.close();
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
});

describe('navegador controlado pelo agente', () => {
  const opts = () => ({ dadosDir: TMP, env: { ...process.env } }); // o Chrome vem do achador do app (PATH ou lugar conhecido; Windows: Program Files)

  it('estado inicial mostra desligado ou liga', async () => {
    const est = await nav.estado(opts());
    assert.ok(typeof est.ligado === 'boolean');
  });

  it('abre página local via file://', async () => {
    const r = await nav.abrir(pathToFileURL(PAGINA_HTML).href, opts());
    assert.equal(r.ok, true);
    assert.equal(r.url, pathToFileURL(PAGINA_HTML).href);
  });

  it('lê texto da página', async () => {
    const r = await nav.lerTexto(opts());
    assert.ok(r.texto.includes('Olá, Koema!'), `esperava "Olá, Koema!" no texto, recebeu: ${r.texto.slice(0, 200)}`);
    assert.ok(r.texto.includes('Texto visível para leitura.'));
  });

  it('clica em botão e vê efeito', async () => {
    const r = await nav.clicar('#botao', opts());
    assert.equal(r.ok, true);
    const texto = await nav.lerTexto(opts());
    assert.ok(texto.texto.includes('clicado'), `esperava "clicado" após clique, recebeu: ${texto.texto.slice(0, 300)}`);
  });

  it('digita em campo de input', async () => {
    const r = await nav.digitar('#campo', 'teste koema', opts());
    assert.equal(r.ok, true);
    assert.equal(r.caracteres, 11);
    // Lê o valor do campo via CDP direto (lerTexto pega innerText, não value)
    const s = await nav.garantirSessao(opts());
    const val = await new Promise((ok) => {
      const ws = s.ws;
      const id = s.idRef.current++;
      const handler = (raw) => {
        try {
          const m = JSON.parse(String(raw));
          if (m.id === id) { ws.removeListener('message', handler); ok(m.result?.result?.value); }
        } catch {}
      };
      ws.on('message', handler);
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: "document.querySelector('#campo').value", returnByValue: true } }));
    });
    assert.equal(val, 'teste koema');
  });

  it('tira print e salva arquivo PNG válido', async () => {
    const r = await nav.tirarPrint(opts());
    assert.equal(r.ok, true);
    assert.ok(r.bytes > 0, 'print deve ter bytes > 0');
    assert.ok(fs.existsSync(r.arquivo), `arquivo de print deve existir: ${r.arquivo}`);
    const buf = fs.readFileSync(r.arquivo);
    assert.ok(buf[0] === 0x89 && buf[1] === 0x50, 'deve ser PNG válido');
  });

  it('urlSegura bloqueia protocolos perigosos', () => {
    assert.equal(nav.urlSegura('javascript:alert(1)'), false);
    assert.equal(nav.urlSegura('data:text/html,<h1>x</h1>'), false);
    assert.equal(nav.urlSegura('ftp://evil.com'), false);
    assert.equal(nav.urlSegura('http://localhost'), true);
    assert.equal(nav.urlSegura('https://example.com'), true);
    assert.equal(nav.urlSegura('file:///tmp/x.html'), true);
  });

  it('seletorSeguro bloqueia injeção', () => {
    assert.equal(nav.seletorSeguro('#botao'), true);
    assert.equal(nav.seletorSeguro('.classe > div'), true);
    assert.equal(nav.seletorSeguro('expression(alert(1))'), false);
    assert.equal(nav.seletorSeguro('javascript:void(0)'), false);
    assert.equal(nav.seletorSeguro('a'.repeat(201)), false);
  });

  it('estado mostra URL e título após abrir', async () => {
    const est = await nav.estado(opts());
    assert.equal(est.ligado, true);
    assert.ok(est.url.includes('pagina.html'));
    assert.equal(est.titulo, 'Página de Teste Koema');
  });
});
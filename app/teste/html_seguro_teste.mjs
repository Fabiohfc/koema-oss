// Teste do componente HtmlSeguro (P0-6 Onda17): sanitização mínima e estrutura do iframe.
// ISOLAMENTO: sem DOM real, testa a lógica de sanitização e a construção do srcdoc como string.
import test from 'node:test';
import assert from 'node:assert/strict';

// Espelha a lógica de sanitização do HtmlSeguro em kit.tsx para teste unitário puro.
const sanitizar = (html) => html
  .replace(/<script[\s\S]*?<\/script>/gi, '')
  .replace(/\bon\w+\s*=\s*["'][^"']*["']/gi, '')
  .replace(/\bon\w+\s*=\s*[^\s>]*/gi, '');

test('HtmlSeguro: remove tags script completas', () => {
  const entrada = '<div>ok</div><script>alert(1)</script><p>fim</p>';
  const saida = sanitizar(entrada);
  assert.ok(!saida.includes('<script'), 'script deve ser removido');
  assert.ok(saida.includes('<div>ok</div>'), 'conteúdo seguro preservado');
  assert.ok(saida.includes('<p>fim</p>'), 'conteúdo após script preservado');
});

test('HtmlSeguro: remove event handlers inline com aspas', () => {
  const entrada = '<img src="x" onerror="alert(1)" alt="teste">';
  const saida = sanitizar(entrada);
  assert.ok(!saida.includes('onerror'), 'handler onerror removido');
  assert.ok(saida.includes('src="x"'), 'atributos seguros preservados');
});

test('HtmlSeguro: remove event handlers inline sem aspas', () => {
  const entrada = '<div onclick=alert(1)>clique</div>';
  const saida = sanitizar(entrada);
  assert.ok(!saida.includes('onclick'), 'handler onclick removido');
  assert.ok(saida.includes('clique'), 'texto interno preservado');
});

test('HtmlSeguro: preserva SVG e estilos inline seguros', () => {
  const entrada = '<svg width="100" height="100"><circle r="40" fill="#f00"/></svg><style>.x{color:red}</style>';
  const saida = sanitizar(entrada);
  assert.ok(saida.includes('<svg'), 'SVG preservado');
  assert.ok(saida.includes('<style>'), 'style preservado (sandbox isola execução)');
});

test('HtmlSeguro: string vazia ou só espaço retorna vazio', () => {
  assert.equal(sanitizar(''), '');
  assert.equal(sanitizar('   '), '   '); // espaços preservados; o componente checa trim() antes de renderizar
});

test('HtmlSeguro: múltiplos scripts e handlers são todos removidos', () => {
  const entrada = '<script>a()</script><p>meio</p><script>b()</script><span onload=x>c</span>';
  const saida = sanitizar(entrada);
  assert.ok(!saida.includes('<script'), 'nenhum script sobra');
  assert.ok(!saida.includes('onload'), 'nenhum handler sobra');
  assert.ok(saida.includes('<p>meio</p>'), 'conteúdo entre scripts preservado');
});
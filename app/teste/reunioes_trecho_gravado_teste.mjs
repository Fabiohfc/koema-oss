import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const codigo=fs.readFileSync(new URL('../src/v2/ReunioesEntrada.tsx',import.meta.url),'utf8');
test('a gravação de trecho tem teto de 15 s, prévia e envio explícito no fluxo da reunião',()=>{
  assert.match(codigo,/Gravar trecho/);
  assert.match(codigo,/Transcrever trecho/);
  assert.match(codigo,/TETO_TRECHO_MS\s*=\s*15_000/);
  assert.match(codigo,/data-reuniao-previa/);
});

test('revogação síncrona da prévia e recusa de trecho fora dos limites antes do POST',()=>{
  assert.match(codigo,/URL\.revokeObjectURL\(urlPrevia\.current\)/);
  assert.match(codigo,/function soltar\(\)\s*\{\s*limparPrevia\(\)/);
  assert.match(codigo,/transcorrido > TETO_TRECHO_MS \|\| blob.size > TETO_BYTES_TRECHO/);
});

test('a liberação do microfone precede o fechamento tolerante do AudioContext',()=>{
  const limpeza=codigo.split('function pararMedicao()')[1].split('function soltar()')[0];
  const trilha=limpeza.indexOf('t.stop()'), medidor=limpeza.indexOf('.ctx.close()');
  assert.ok(trilha>=0 && medidor>trilha,'trilhas devem encerrar antes de fechar o medidor');
  assert.match(limpeza,/try\s*\{\s*void (?:\w+\.)+close\(\)\.catch\(/);
  assert.match(codigo,/try\s*\{\s*const tipo = [^\n]+MediaRecorder\.isTypeSupported[^\n]+\n\s+const gravador = new MediaRecorder/);
});

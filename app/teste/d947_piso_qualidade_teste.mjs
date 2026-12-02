// D947 · o aprendizado vira piso e skills, sem dado real: um usuário novo (casa fictícia, sem kernel) recebe o piso em
// toda fala, vê todas as skills do pacote, e nada do pacote nem da identidade pública leva nome, valor ou caminho real.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACOTE, textoIdentidade, identidadeParaFalar, naAssinatura, instalarIndice, leiturasDoPacote, habilidadesDoPacote } from '../servidor/identidade/identidade.mjs';
import { carregarTermos, carregarTermosPrivados, varrerArquivo } from '../scripts/protecao/termos_proibidos_time.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PISO = path.join(PACOTE, 'PISO_DE_QUALIDADE.md');
const TRILHAS = ['Itá', 'Ybyrá', 'Uirapuru', 'Curupira', 'Boitatá'];

test('o piso existe, é curto o bastante para ir em toda fala e traz as cinco trilhas', () => {
  const t = fs.readFileSync(PISO, 'utf8');
  assert.ok(t.length <= 4500, `piso com ${t.length} caracteres`);
  for (const n of TRILHAS) assert.ok(t.includes(n), `faltou a trilha ${n}`);
});

test('usuário novo (casa fictícia, sem kernel): o piso entra na identidade dos dois motores', () => {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'd947-'));
  try {
    const piso = fs.readFileSync(PISO, 'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '').trim();
    const trecho = piso.split('\n').find((l) => l.trim().length > 40);
    assert.ok(textoIdentidade().startsWith('# Koema: identidade inicial'));
    assert.ok(textoIdentidade().includes(trecho), 'textoIdentidade sem o piso');
    assert.ok(identidadeParaFalar({ casaKoema: path.join(casa, '.koema') }).includes(trecho.replace(/\s+—\s+/g, ', ')), 'motor local sem o piso'); // a fala troca travessão por vírgula
    assert.ok(naAssinatura({ mensagens: [{ role: 'user', content: 'oi' }] }).mensagens[0].content.includes(trecho), 'assinatura sem o piso');
  } finally { fs.rmSync(casa, { recursive: true, force: true }); }
});

test('sem o arquivo do piso a identidade continua sendo só o IDENTIDADE.md (instalação antiga não quebra)', () => {
  const p = fs.mkdtempSync(path.join(os.tmpdir(), 'd947-pacote-'));
  try {
    fs.writeFileSync(path.join(p, 'IDENTIDADE.md'), '# Koema: identidade inicial\nx\n');
    assert.equal(textoIdentidade(p), '# Koema: identidade inicial\nx');
  } finally { fs.rmSync(p, { recursive: true, force: true }); }
});

test('toda skill do pacote está no índice que acompanha o app, com o nome igual ao da pasta, e aparece para o usuário novo', () => {
  const hs = habilidadesDoPacote();
  assert.ok(hs.length >= 28, `esperava o pacote ampliado (>= 28 skills), veio ${hs.length}`);
  for (const h of hs) assert.equal(h.nome, h.pasta, `name do frontmatter ≠ pasta em ${h.pasta}`);
  const tsv = fs.readFileSync(path.join(PACOTE, 'indice_habilidades.tsv'), 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t')[1]);
  assert.deepEqual([...tsv].sort(), hs.map((h) => h.nome).sort());
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'd947-indice-'));
  try {
    const destino = path.join(casa, 'dados', 'indice.tsv');
    instalarIndice(destino);
    assert.equal(fs.readFileSync(destino, 'utf8').trim().split('\n').length - 1, hs.length);
    assert.equal(leiturasDoPacote().habilidades_iniciais.roda().length, hs.length);
  } finally { fs.rmSync(casa, { recursive: true, force: true }); }
});

test('nada do pacote nem da identidade pública leva nome real, valor, e-mail, caminho pessoal ou data real', () => {
  const termos = carregarTermos(), privados = carregarTermosPrivados();
  const md = (dir) => fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.md')).map((f) => path.join(dir, f));
  const arquivos = [...md(PACOTE), ...md(path.join(RAIZ, '..', 'identidade'))];
  assert.ok(arquivos.length >= 20);
  const sujos = [];
  for (const a of arquivos) {
    const achados = varrerArquivo(a, { termos, privados, raiz: RAIZ });
    const datas = fs.readFileSync(a, 'utf8').match(/\b20\d{2}-\d{2}-\d{2}\b/g);
    if (achados.length || datas) sujos.push({ arquivo: path.relative(RAIZ, a), achados: achados.map((x) => x.termo), datas });
  }
  assert.deepEqual(sujos, []);
});

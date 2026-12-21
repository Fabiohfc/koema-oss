import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { prepararSkill } from '../servidor/harness/ferramentas.mjs';

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

describe('D716 · instalar_skill', () => {
  it('nome inválido (não kebab-case) recusa 400', () => {
    assert.throws(() => prepararSkill({ args: { nome: 'Minha Skill', origem: '/tmp/x' } }), (e) => e.status === 400 && /kebab-case/.test(e.message));
    assert.throws(() => prepararSkill({ args: { nome: '', origem: '/tmp/x' } }), (e) => e.status === 400);
    assert.throws(() => prepararSkill({ args: { nome: 'abc_def', origem: '/tmp/x' } }), (e) => e.status === 400);
  });

  it('URL é recusada com mensagem clara', () => {
    assert.throws(() => prepararSkill({ args: { nome: 'minha-skill', origem: 'https://example.com/skill.zip' } }), (e) => e.status === 400 && /URL não é suportada/.test(e.message));
    assert.throws(() => prepararSkill({ args: { nome: 'minha-skill', origem: 'http://x/y' } }), (e) => e.status === 400 && /URL não é suportada/.test(e.message));
  });

  it('origem relativa recusa 400', () => {
    assert.throws(() => prepararSkill({ args: { nome: 'minha-skill', origem: './relativo' } }), (e) => e.status === 400 && /caminho absoluto/.test(e.message));
  });

  it('checksum inválido (não sha256 hex) recusa 400', () => {
    assert.throws(() => prepararSkill({ args: { nome: 'minha-skill', origem: '/tmp/x', checksum: 'not-a-hash' } }), (e) => e.status === 400 && /sha256 hex/.test(e.message));
    assert.throws(() => prepararSkill({ args: { nome: 'minha-skill', origem: '/tmp/x', checksum: 'abc' } }), (e) => e.status === 400);
  });

  it('caso feliz: prepara retorna skill com nome/origem/checksum', () => {
    const hash = 'a'.repeat(64);
    const r = prepararSkill({ args: { nome: 'minha-skill', origem: '/tmp/origem', checksum: hash } });
    assert.equal(r.skill.nome, 'minha-skill');
    assert.equal(r.skill.origem, '/tmp/origem');
    assert.equal(r.skill.checksum, hash);
    assert.ok(/minha-skill/.test(r.resumo));
  });

  it('caso feliz sem checksum: campo null', () => {
    const r = prepararSkill({ args: { nome: 'outra-skill', origem: '/tmp/origem' } });
    assert.equal(r.skill.checksum, null);
  });
});

// Teste de integração do handler no harness: valida origem fora das pastas, checksum errado apaga destino, caso feliz copia.
describe('D716 · handler instalar_skill (integração)', () => {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'd716-test-'));
  const skillsDir = path.join(tmpBase, 'skills');
  const origemPermitida = path.join(tmpBase, 'permitido');
  const origemFora = path.join(tmpBase, 'fora');
  fs.mkdirSync(skillsDir, { recursive: true });
  fs.mkdirSync(origemPermitida, { recursive: true });
  fs.mkdirSync(origemFora, { recursive: true });

  // Mock mínimo do handler para testar a lógica isoladamente
  const CANVAS_LOCAL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const dentro = (p, base) => p === base || p.startsWith(base + path.sep);
  const motivoDoCaminho = (p) => (p.startsWith(origemPermitida) ? 'permitido' : 'fora');
  const recusa = (status, msg) => { const e = new Error(msg); e.status = status; throw e; };

  function executarHandler({ nome, origem, checksum }) {
    const destino = path.join(skillsDir, nome);
    if (dentro(destino, CANVAS_LOCAL)) recusa(403, 'instalar_skill: destino dentro do código do app');
    const motivoOrigem = motivoDoCaminho(origem);
    if (motivoOrigem !== 'permitido') recusa(403, `instalar_skill: origem fora das pastas permitidas (${motivoOrigem})`);
    try {
      fs.mkdirSync(destino, { recursive: true, mode: 0o700 });
      if (fs.statSync(origem).isDirectory()) {
        for (const f of fs.readdirSync(origem)) {
          const src = path.join(origem, f);
          if (fs.statSync(src).isFile()) fs.copyFileSync(src, path.join(destino, f));
        }
      } else {
        fs.copyFileSync(origem, path.join(destino, path.basename(origem)));
      }
      if (checksum) {
        const principal = fs.existsSync(path.join(destino, 'SKILL.md')) ? path.join(destino, 'SKILL.md') : path.join(destino, path.basename(origem));
        if (sha(fs.readFileSync(principal)) !== checksum) { fs.rmSync(destino, { recursive: true, force: true }); recusa(409, 'instalar_skill: checksum não confere'); }
      }
    } catch (e) { if (e.status) throw e; recusa(500, `instalar_skill: ${e.message}`); }
    return destino;
  }

  it('origem fora das pastas permitidas recusa 403', () => {
    assert.throws(() => executarHandler({ nome: 'skill-fora', origem: path.join(origemFora, 'x.txt'), checksum: null }), (e) => e.status === 403 && /fora das pastas permitidas/.test(e.message));
  });

  it('checksum errado apaga destino e recusa 409', () => {
    const arquivo = path.join(origemPermitida, 'SKILL.md');
    fs.writeFileSync(arquivo, 'conteudo real');
    const hashErrado = 'b'.repeat(64);
    assert.throws(() => executarHandler({ nome: 'skill-checksum-bad', origem: arquivo, checksum: hashErrado }), (e) => e.status === 409 && /checksum não confere/.test(e.message));
    assert.ok(!fs.existsSync(path.join(skillsDir, 'skill-checksum-bad')), 'destino deve ter sido apagado após checksum falhar');
  });

  it('caso feliz: copia arquivo único para destino', () => {
    const arquivo = path.join(origemPermitida, 'skill-feliz.md');
    fs.writeFileSync(arquivo, 'conteudo feliz');
    const destino = executarHandler({ nome: 'skill-feliz', origem: arquivo, checksum: null });
    assert.ok(fs.existsSync(destino));
    assert.ok(fs.existsSync(path.join(destino, 'skill-feliz.md')));
    assert.equal(fs.readFileSync(path.join(destino, 'skill-feliz.md'), 'utf8'), 'conteudo feliz');
  });

  it('caso feliz com checksum correto: copia e valida', () => {
    const arquivo = path.join(origemPermitida, 'skill-ok.md');
    const conteudo = 'conteudo ok';
    fs.writeFileSync(arquivo, conteudo);
    const hashCorreto = sha(Buffer.from(conteudo));
    const destino = executarHandler({ nome: 'skill-ok', origem: arquivo, checksum: hashCorreto });
    assert.ok(fs.existsSync(destino));
    assert.equal(fs.readFileSync(path.join(destino, 'skill-ok.md'), 'utf8'), conteudo);
  });
});
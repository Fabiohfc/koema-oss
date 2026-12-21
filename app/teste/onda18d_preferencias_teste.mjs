// Onda 18d (P0-1) · os controles de Configurações têm efeito. HOME isolada (pasta temporária): ~/.config real nunca é tocado.
// Rodar: node --test teste/onda18d_preferencias_teste.mjs
import './_tmp_isolado.mjs'; // primeiro: TMPDIR só deste arquivo, apagado no fim
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
const R = fileURLToPath(new URL('..', import.meta.url));
const carrega = async (rel) => import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(fs.readFileSync(path.join(R, rel), 'utf8'))).toString('base64'));
const { estadoAutostart, gravaAutostart, arquivoAutostart, conteudoAutostart } = await import(pathToFileURL(path.join(R, 'electron/autostart.ts')).href);
const { avisaRespostaConcluida } = await carrega('src/v2/avisoResposta.ts');
const le = (rel) => fs.readFileSync(path.join(R, rel), 'utf8');

test('Iniciar com o sistema (Linux): liga grava o .desktop em ~/.config/autostart, desliga apaga; arquivo de outra pessoa não é tocado', () => {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'autostart-'));
  assert.equal(estadoAutostart(casa).ligado, false);
  const e = gravaAutostart(casa, true, '/opt/Koema Canvas/koema-canvas');
  assert.equal(e.ligado, true); assert.equal(e.arquivo, path.join(casa, '.config', 'autostart', 'koema-canvas.desktop'));
  const t = fs.readFileSync(e.arquivo, 'utf8');
  assert.match(t, /^Exec="\/opt\/Koema Canvas\/koema-canvas"$/m); assert.match(t, /^Type=Application$/m); assert.match(t, /^X-Koema-Canvas=1$/m);
  assert.equal(gravaAutostart(casa, false, 'x').ligado, false); assert.equal(fs.existsSync(e.arquivo), false);
  fs.writeFileSync(arquivoAutostart(casa), '[Desktop Entry]\nExec=outro\n');
  assert.throws(() => gravaAutostart(casa, true, '/x'), /outra pessoa/);
  assert.equal(gravaAutostart(casa, false, '/x').existe, true, 'desligar não apaga .desktop que não é nosso');
  assert.match(conteudoAutostart('/a/$b'), /Exec="\/a\/\\\$b"/);
});

test('Fechar minimiza: o close da janela respeita a chave (padrão ligado); IPC exposto só pelos canais da lista', () => {
  const main = le('electron/main.ts'), pre = le('electron/preload.ts');
  assert.match(main, /if \(guardado\.fecharMinimiza !== false\) \{\s*event\.preventDefault\(\);\s*mainWindow\?\.hide\(\);/);
  assert.match(main, /quitting = true;[\s\S]{0,120}app\.quit\(\)/);
  assert.match(main, /ipcMain\.handle\('app:fecharMinimiza'/); assert.match(main, /ipcMain\.handle\('app:autostart'/);
  assert.match(main, /gravaAutostart\(app\.getPath\('home'\)/);
  assert.match(pre, /'app:fecharMinimiza', 'app:autostart'/);
});

test('Notificações e som: avisam só com o app fora de vista e conforme cada chave', () => {
  const mostradas = []; let toques = 0;
  class N { static permission = 'granted'; constructor(t, o) { mostradas.push([t, o.body]); } }
  const amb = (x) => ({ escondido: true, comFoco: false, Notificacao: N, som: () => toques++, ...x });
  assert.deepEqual(avisaRespostaConcluida('A', { notifDesktop: true, notifSom: true }, amb({ escondido: false, comFoco: true })), ['em foco']);
  assert.deepEqual(avisaRespostaConcluida('Minha conversa', { notifDesktop: true, notifSom: false }, amb()), ['notificacao']);
  assert.deepEqual(mostradas.at(-1), ['Koema: resposta pronta', 'Minha conversa']); assert.equal(toques, 0);
  assert.deepEqual(avisaRespostaConcluida('B', { notifDesktop: false, notifSom: true }, amb()), ['som']); assert.equal(toques, 1);
  assert.deepEqual(avisaRespostaConcluida('C', { notifDesktop: false, notifSom: false }, amb()), []);
  class Bloq { static permission = 'denied'; }
  assert.deepEqual(avisaRespostaConcluida('D', { notifDesktop: true, notifSom: false }, amb({ Notificacao: Bloq })), ['notificacao bloqueada pelo sistema']);
  assert.match(le('src/v2/conversas.ts'), /tipo === 'turn\.end'\) \{ avisoDeFim\(id\);/);
  assert.match(le('src/v2/conversas.ts'), /import\('\.\/prefs'\)\.then\(\(\{ prefs \}\) => avisaRespostaConcluida/);
});

test('Ordenar conversas e Mostrar etapas têm leitor fora de Config.tsx; "Uso do computador" saiu (sem efeito real)', () => {
  assert.match(le('src/components/layout/Sidebar.tsx'), /usePrefs\(\)\.ordenarConversas/);
  assert.match(le('src/v2/Conversa.tsx'), /usePrefs\(\)\.mostrarEtapasAgente/);
  for (const arq of ['src/v2/prefs.ts', 'src/v2/Config.tsx']) assert.doesNotMatch(le(arq), /usoComputador|Uso do computador pelos agentes/);
  // toda chave de prefs.ts é lida fora de Config.tsx/prefs.ts (exceto as de aparência, que o próprio prefs.ts aplica)
  const chaves = [...le('src/v2/prefs.ts').matchAll(/^\s{4}(\w+): /gm)].map((m) => m[1]).filter((k) => !['tema', 'densidade', 'fonte'].includes(k));
  const fora = ['src/App.tsx', 'src/components/layout/Sidebar.tsx', 'src/v2/Conversa.tsx', 'src/v2/conversas.ts', 'src/v2/Hoje.tsx', 'src/main.tsx'].map((f) => (fs.existsSync(path.join(R, f)) ? le(f) : '')).join('\n');
  for (const k of chaves) assert.ok(new RegExp(`\\b${k}\\b|prefs\\(\\)`).test(fora) && (fora.includes(k) || k === 'notifDesktop' || k === 'notifSom'), `chave sem efeito fora de Config: ${k}`);
});

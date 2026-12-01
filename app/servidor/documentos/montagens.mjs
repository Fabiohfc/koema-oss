// realpath resolve links simbólicos. No Linux, um bind mantém outra grafia
// para a mesma árvore. mountinfo associa cada ponto à sua raiz no dispositivo.
import fs from 'node:fs';
import path from 'node:path';

export const dentro = (p, raiz) => p === raiz || p.startsWith(raiz.endsWith(path.sep) ? raiz : raiz + path.sep);
export const cruza = (a, b) => dentro(a, b) || dentro(b, a);
const desescapar = s => s.replace(/\\([0-7]{3})/g, (_, octal) => String.fromCharCode(parseInt(octal, 8)));

export function montagensAtuais() {
  const linhas = fs.readFileSync('/proc/self/mountinfo', 'utf8').trimEnd().split('\n');
  const montagens = linhas.map(linha => {
    const [, , dev, raiz, ponto] = linha.split(' ', 5);
    if (!/^\d+:\d+$/.test(dev) || !raiz?.startsWith('/') || !ponto?.startsWith('/')) throw Error('mountinfo inválido');
    return { dev, raiz: desescapar(raiz), ponto: desescapar(ponto) };
  });
  return montagens.sort((a, b) => b.ponto.length - a.ponto.length);
}

// Inclui aliases de ancestrais (mesmo para um caminho futuro) e binds de
// descendentes, como um slot de outro perfil montado sob uma raiz de trabalho.
export function aliasesFisicos(caminho, montagens) {
  const base = montagens.find(m => dentro(caminho, m.ponto));
  if (!base || montagens.some(m => m.ponto === base.ponto && (m.dev !== base.dev || m.raiz !== base.raiz))) throw Error('montagem ambígua');
  const origem = path.join(base.raiz, path.relative(base.ponto, caminho));
  const aliases = new Set([caminho]);
  for (const m of montagens) {
    if (m.dev !== base.dev) continue;
    if (dentro(origem, m.raiz)) aliases.add(path.join(m.ponto, path.relative(m.raiz, origem)));
    else if (dentro(m.raiz, origem)) aliases.add(m.ponto);
  }
  return [...aliases];
}

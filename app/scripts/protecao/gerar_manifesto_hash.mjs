#!/usr/bin/env node
// Camada 3 · gera dist-electron/integridade.json a partir da ÁRVORE JÁ PROTEGIDA (build/servidor_protegido, saída
// de scripts/proteger.mjs): sha256 de cada .mjs/.cjs, em JSON, para o patch de electron/main.ts
// (tmp_testes/onda26d_exp/camada3.patch) conferir antes de subir a ponte. Chamado pelo script "build:time" DEPOIS
// de `node scripts/proteger.mjs` e ANTES do `electron-builder` (dist-electron/** entra no app.asar com este arquivo junto).
//
// Uso: node scripts/protecao/gerar_manifesto_hash.mjs [pasta_servidor_protegida] [destino.json]
// Sem argumento: lê build/servidor_protegido/ e grava dist-electron/integridade.json.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Lista, em ordem estável, todo *.mjs/*.cjs sob `raiz` (a pasta servidor/ protegida). Só código — os dados ao
 *  lado (identidade/pacote, catálogo, etc.) não entram: não são o que o patch confere antes de subir a ponte. */
export function listarArquivosDeCodigo(raiz) {
  const fora = [];
  const andar = (pasta) => {
    for (const e of fs.readdirSync(pasta, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(pasta, e.name);
      if (e.isDirectory()) andar(p);
      else if (/\.(mjs|cjs)$/.test(e.name)) fora.push(p);
    }
  };
  andar(raiz);
  return fora;
}

const sha256 = (caminho) => crypto.createHash('sha256').update(fs.readFileSync(caminho)).digest('hex');

/** { algoritmo, arquivos: { "<relativo a raiz, com '/'>": "<hex>" } }. Mesmo formato que o patch de main.ts lê. */
export function calcularManifesto(raizServidorProtegida) {
  const arquivos = {};
  for (const caminho of listarArquivosDeCodigo(raizServidorProtegida)) {
    arquivos[path.relative(raizServidorProtegida, caminho).split(path.sep).join('/')] = sha256(caminho);
  }
  return { algoritmo: 'sha256', arquivos };
}

/** O MESMO algoritmo que `confereIntegridadeDaPonte` em electron/main.ts (ver tmp_testes/onda26d_exp/camada3.patch):
 *  todo arquivo listado no manifesto tem de existir, com o mesmo sha256, relativo a `raiz` (dist(SCRIPT_PONTE) no
 *  app real). Função pura para o teste unitário provar a lógica isolada do processo principal do Electron. */
export function conferirManifesto(raiz, manifesto) {
  if (!manifesto || manifesto.algoritmo !== 'sha256' || !manifesto.arquivos) return true; // sem manifesto: build sem camada 3
  for (const [rel, esperado] of Object.entries(manifesto.arquivos)) {
    let real;
    try { real = sha256(path.join(raiz, ...rel.split('/'))); } catch { return false; }
    if (real !== esperado) return false;
  }
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const origem = path.resolve(process.argv[2] || path.join(RAIZ, 'build', 'servidor_protegido'));
  const destino = path.resolve(process.argv[3] || path.join(RAIZ, 'dist-electron', 'integridade.json'));
  const manifesto = calcularManifesto(origem);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, JSON.stringify(manifesto));
  console.log(`[gerar_manifesto_hash] ${origem} → ${destino} (${Object.keys(manifesto.arquivos).length} arquivo(s))`);
}

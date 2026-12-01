// Harness (D488, onda 1) · registro durável de aprovação. Nega por padrão; prazo vencido fecha negado; primeira resposta vence;
// a resposta só vale com o TEXTO EXATO do pedido (mesma régua de `exigeConfirmacao` da D484); aprovação usada não serve de novo.
// Escopos: negar · uma_vez · sessao. Não existe "sempre" nesta onda.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { sha, recusa, exigeConfirmacao } from '../onda2/comum.mjs';
import { classeDe, escolhasDaClasse, CLASSES } from './regras.mjs';

export const ESCOLHAS = Object.freeze(['negar', 'uma_vez', 'sessao']);

// `validas` (onda 2): a instância que liga as regras "Sempre" acrescenta 'sempre'; o padrão continua sem ela.
export function criarAprovacoes({ arquivo, agora = Date.now, prazoMs = 300_000, validas = ESCOLHAS }) {
  const pedidos = new Map();
  let bruto = '';
  try { bruto = fs.readFileSync(arquivo, 'utf8'); } catch { /* ainda não há registro */ }
  for (const l of bruto.split('\n')) {
    let o = null;
    try { o = JSON.parse(l); } catch { continue; }
    const p = pedidos.get(o?.id);
    if (o?.tipo === 'pedido') pedidos.set(o.id, { ...o, resposta: null, consumido: null });
    else if (o?.tipo === 'resposta' && p) p.resposta ??= o; // primeira resposta vence também na releitura
    else if (o?.tipo === 'consumo' && p) p.consumido ??= o.em;
  }
  const grava = (o) => {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
    fs.appendFileSync(arquivo, JSON.stringify(o) + '\n', { mode: 0o600 });
    return o;
  };
  // `origem` (rodada 10B, A8): { id, tipo } da janela que respondeu; prazo, parada e reinício não têm.
  const fecha = (p, escolha, por, origem) => (p.resposta = grava({ tipo: 'resposta', id: p.id, escolha, por, ...(origem ? { origem } : {}), em: agora() }));
  const pega = (id) => pedidos.get(String(id)) ?? recusa(404, 'pedido de aprovação não existe');
  return {
    pedir({ sessao, turno, call_id, ferramenta, texto, escolhas = ESCOLHAS, externas = [], classe }) {
      // OB4 parte P: classe decidida pelo servidor a partir do nome da ferramenta (lista fechada).
      // Ferramenta desconhecida = "gravar_aqui". A classe vai no pedido e filtra os botões disponíveis.
      const cl = CLASSES.includes(classe) ? classe : classeDe(ferramenta);
      const escolhasFiltradas = escolhasDaClasse(cl, escolhas).filter((e) => validas.includes(e));
      const p = grava({ tipo: 'pedido', id: 'a_' + crypto.randomBytes(16).toString('hex'), sessao, turno, call_id, ferramenta, texto, resumo: sha(texto),
        escolhas: escolhasFiltradas, externas, classe: cl, criado: agora(), expira: agora() + prazoMs });
      pedidos.set(p.id, { ...p, resposta: null, consumido: null });
      return pedidos.get(p.id);
    },
    // Devolve { primeira, escolha, por, em }. A segunda resposta recebe o que já ficou gravado, sem erro.
    responder(id, { escolha, texto, por, origem }) {
      const p = pega(id);
      if (p.resposta) return { primeira: false, ...p.resposta };
      if (agora() >= p.expira) return { primeira: false, ...fecha(p, 'negar', 'prazo') };
      if (!p.escolhas.includes(escolha)) recusa(400, `resposta não aceita para este pedido (vale: ${p.escolhas.join(', ')})`);
      exigeConfirmacao({ confirmacao: texto }, p.texto); // 428 sem o texto; 409 se o texto não é o deste pedido
      return { primeira: true, ...fecha(p, escolha, por, origem) };
    },
    // Fecha negado por prazo, parada ou reinício. Não mexe em pedido já respondido.
    fechar(id, por) { const p = pega(id); return p.resposta ? null : fecha(p, 'negar', por); },
    vencidos: () => [...pedidos.values()].filter((p) => !p.resposta && agora() >= p.expira),
    // A execução só segue com aprovação positiva, ainda não usada, e para o mesmo texto que foi aprovado.
    consumir(id, texto) {
      const p = pega(id);
      if (!p.resposta || p.resposta.escolha === 'negar') recusa(403, 'sem aprovação para este pedido');
      if (p.consumido) recusa(409, 'aprovação já usada');
      if (texto !== p.texto) recusa(409, 'o pedido mudou desde a aprovação: a aprovação não vale');
      p.consumido = grava({ tipo: 'consumo', id: p.id, em: agora() }).em;
    },
    ver: (id) => pedidos.get(String(id)) || null,
  };
}

// Onda ação e extensões (item 6) · proveniência e "esquecer" do que o APP mandou para a memória.
// De onde vem: o registro de cada conversa guarda o envio de proposta à quarentena (evento `side.effect`, tipo `proposta`): sessão, turno e hora.
// LIMITE (dito na tela): a memória do dono (hub e quarentena) é escrita pelo kernel, fora do app; o app não apaga nada lá. "Esquecer o que veio
// da sessão X" é uma LIXEIRA do app, dentro da pasta de dados dele: as propostas daquela sessão ficam marcadas como esquecidas (com os títulos
// exatos, para o dono tirar da quarentena/hub por lá) e podem ser restauradas. Nenhum arquivo do hub é lido nem tocado aqui.
import fs from 'node:fs';
import path from 'node:path';
import { limpa, sha, recusa as recusaPadrao, exigeConfirmacao as confirmaPadrao, tenta } from './onda2/comum.mjs';

const ID_LIXO = /^e[0-9a-f]{12}$/, ID_SESSAO = /^[\w-]{4,80}$/;
export function criarMemoriaOrigem({ harness, dir, agora = Date.now, recusa = recusaPadrao, exigeConfirmacao = confirmaPadrao } = {}) {
  const pasta = path.join(dir, 'lixeira');
  const lixeira = () => tenta(() => fs.readdirSync(pasta), []).filter((n) => ID_LIXO.test(n.replace(/\.json$/, ''))).map((n) => tenta(() => JSON.parse(fs.readFileSync(path.join(pasta, n), 'utf8')), null)).filter(Boolean).sort((a, b) => b.em - a.em);
  const grava = (o) => { fs.mkdirSync(pasta, { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(pasta, `${o.id}.tmp`), JSON.stringify(o), { mode: 0o600 }); fs.renameSync(path.join(pasta, `${o.id}.tmp`), path.join(pasta, `${o.id}.json`)); };
  // Todas as propostas que as conversas do app mandaram à memória, com a sessão e a hora. `esquecida` = está numa lixeira não restaurada.
  function notas() {
    const fora = new Map(lixeira().filter((l) => !l.restaurada).flatMap((l) => l.notas.map((n) => [n.chave, l.id]))), out = [];
    for (const s of tenta(() => harness.sessoes(), [])) for (const e of tenta(() => harness.logDe(s.sessao).eventos(), [])) {
      if (e.type !== 'side.effect' || e.payload?.tipo !== 'proposta') continue;
      const chave = sha(`${s.sessao}:${e.seq}`).slice(0, 16);
      out.push({ chave, titulo: limpa(String(e.payload.texto ?? '')).slice(0, 200), sessao: s.sessao, sessao_titulo: limpa(String(s.titulo ?? '')).slice(0, 120), turno: e.turn ?? null, em: e.ts ?? null, esquecida: fora.get(chave) ?? null });
    }
    return out.sort((a, b) => (b.em ?? 0) - (a.em ?? 0));
  }
  const daSessao = (sessao) => { if (typeof sessao !== 'string' || !ID_SESSAO.test(sessao)) recusa(400, 'sessão inválida'); return notas().filter((n) => n.sessao === sessao); };
  const LIMITE = 'O app não apaga nada na memória do dono (hub e quarentena ficam fora do app): esquecer aqui marca e guarda na lixeira do app.';
  return {
    pasta,
    lista: () => ({ notas: notas(), lixeira: lixeira().map(({ id, sessao, em, restaurada, notas: n }) => ({ id, sessao, em, restaurada: restaurada ?? null, notas: n.length })), limite: LIMITE }),
    previa({ sessao } = {}) { const todas = daSessao(sessao), saem = todas.filter((n) => !n.esquecida); return { sessao, saem, ja_esquecidas: todas.length - saem.length, limite: LIMITE }; },
    esquecer(c = {}) {
      const saem = daSessao(c.sessao).filter((n) => !n.esquecida);
      if (!saem.length) recusa(409, 'esta sessão não tem nada na memória para esquecer (ou já está tudo na lixeira)');
      exigeConfirmacao(c, `Esquecer ${saem.length} proposta(s) de memória que vieram da conversa ${c.sessao}:\n${saem.map((n) => `- ${n.titulo}`).join('\n')}\nElas vão para a lixeira do app e podem ser restauradas. ${LIMITE}`);
      const o = { id: `e${sha(`${c.sessao}${agora()}`).slice(0, 12)}`, sessao: c.sessao, em: agora(), notas: saem.map(({ chave, titulo, turno, em }) => ({ chave, titulo, turno, em })) };
      grava(o);
      return { feito: `memória: ${saem.length} proposta(s) da sessão ${String(c.sessao).slice(0, 12)} na lixeira do app (${o.id})`, lixeira: o.id, esquecidas: saem.length, titulos: saem.map((n) => n.titulo) };
    },
    restaurar(c = {}) {
      const o = typeof c.id === 'string' && ID_LIXO.test(c.id) ? lixeira().find((l) => l.id === c.id) : null;
      if (!o) recusa(404, 'não achei esse item na lixeira'); if (o.restaurada) recusa(409, 'esse item já foi restaurado');
      grava({ ...o, restaurada: agora() });
      return { feito: `memória: lixeira ${o.id} restaurada (${o.notas.length} proposta(s))`, id: o.id, restauradas: o.notas.length };
    },
  };
}
// D1026: o que a busca da Memória devolve das propostas do app (ainda na quarentena): só as não esquecidas cujo título casa com a pergunta.
export function propostasNaBusca(notas, termos) {
  if (!termos.length) return [];
  return notas.filter((p) => !p.esquecida).map((p) => {
    const baixo = p.titulo.toLowerCase(), casam = termos.filter((t) => baixo.includes(t)).length;
    return casam >= Math.min(2, termos.length) ? { id: `proposta-${p.chave}`, pontos: casam * 10, tag: 'proposta', data: p.em ? new Date(p.em - new Date(p.em).getTimezoneOffset() * 60000).toISOString().slice(0, 10) : null /* dia local, não UTC */, desc: p.titulo,
      trecho: `proposta enviada à quarentena pela conversa "${p.sessao_titulo || p.sessao}"; ainda não está no hub` } : null;
  }).filter(Boolean);
}
export const P = '/api/k/o3/memoria-origem';
export function registrarMemoriaOrigem(roteador, m) {
  roteador.leitura(`${P}/lista`, () => m.lista());
  roteador.leitura(`${P}/previa`, (q) => m.previa({ sessao: q.get('sessao') }));
  roteador.escrita(`${P}/esquecer`, (c) => m.esquecer(c));
  roteador.escrita(`${P}/restaurar`, (c) => m.restaurar(c));
  return m;
}

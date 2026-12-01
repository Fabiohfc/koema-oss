// Onda 30p (D619) · fixture do teste de tela: monta no disco, pela API REAL do servidor (criarPredador, com um lançador local
// injetado), um caso de ideia pura já em "Proposta pronta" (entregue). Existe porque este sandbox de teste não tem nenhum lançador
// de terminal instalado (claude/codex/…): despachar de verdade pela tela não dá neste ambiente — ambiente, não o código do Predador.
// A tela só RECEBE este caso pronto e mostra; nenhuma rota é chamada por fora do que a API já expõe, nenhum conteúdo do alvo muda.
// Uso: node teste/_onda30p_caso_pronto_fixture.mjs <raiz-de-casos> <arquivo-da-chave>
import fs from 'node:fs';
import path from 'node:path';
import { criarPredador, chaveEm } from './_predador_fixture.mjs';
import { clica } from './_confirmacao.mjs';

const [, , raiz, arqChave] = process.argv;
if (!raiz || !arqChave) { console.error('uso: node _onda30p_caso_pronto_fixture.mjs <raiz> <arquivo-da-chave>'); process.exit(1); }

const casa = path.join(path.dirname(arqChave), 'casa_do_fixture'); fs.mkdirSync(casa, { recursive: true });
const LANC = [{ id: 'claude-local', nome: 'Claude Code · modelo local', instalado: true }];
const P = criarPredador({ raiz, chave: () => chaveEm(arqChave), home: casa, lancadores: () => LANC, copia: async () => ({ ok: true, resumo: 'limpo' }), propor: async () => ({ ok: true }) });

async function confirma(fn, corpo) {
  let token;
  try { await fn(corpo); } catch (e) { if (e.status !== 428) throw e; token = clica(e.extra); }
  if (!token) throw new Error('a ação devia pedir confirmação');
  return fn({ ...corpo, confirmacao: token });
}

const IDEIA = 'Uma fila de pedidos com teto e recusa explicada, para o app nunca estourar em silêncio.';
const aberto = P.abrir({ itens: [{ texto: IDEIA }] });
const id = aberto.caso.id, dir = aberto.caso.dir;
await confirma(P.planoAprovar, { caso: id });
await confirma(P.despachar, { caso: id, lancador: 'claude-local' });

const ABSORCAO = '# O que vale absorver\n\n| ideia | evidência | já temos? | esforço | veredito |\n|---|---|---|---|---|\n| fila com teto | ideia do caso | não | baixo | ABSORVER |\n';
fs.writeFileSync(path.join(dir, 'ABSORCAO.md'), ABSORCAO);
fs.writeFileSync(path.join(dir, 'ESPEC.md'), '# Espec\nMecanismo: fila com teto e recusa explicada.\n');
fs.writeFileSync(path.join(dir, 'PROPOSTA.md'), '# Proposta\nOpção 1: módulo de fila dentro da Koema.\n');
fs.writeFileSync(path.join(dir, 'VERIFICACAO.md'), 'Conferi a tabela contra a ideia do caso.\n');
fs.writeFileSync(path.join(dir, 'MEMORIA.md'), '# Candidatos\n\n## Fila com teto evita estouro\nPadrão: toda fila nasce com teto.\nEvidência: caso do teste de tela.\n');
await P.conferir({ caso: id });

console.log(JSON.stringify({ id, dir }));

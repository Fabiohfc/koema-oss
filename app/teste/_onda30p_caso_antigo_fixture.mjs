// Onda 30p (D619) · fixture do teste de tela: monta no disco um caso do Predador no formato DE ANTES desta onda — o evento `aberto`
// não tem o campo `tem_alvo_terceiro` (ele só passou a existir com esta onda). Serve para provar que um caso antigo, com o portão de
// licença já preenchido, continua abrindo normalmente (item 1 do pedido do Fábio: nada que já funcionava pode quebrar).
// Uso: node teste/_onda30p_caso_antigo_fixture.mjs <raiz-de-casos> <arquivo-da-chave>
// Mesma régua de selo do servidor (servidor/predador/predador.mjs: `selo`), reproduzida aqui só com `sha` (exportado de onda2/comum.mjs)
// e a chave lida/criada por `chaveEm` (exportado de predador.mjs): nenhum código do servidor é copiado, só a fórmula do HMAC.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { sha } from '../servidor/onda2/comum.mjs';
import { chaveEm } from '../servidor/predador/predador.mjs';

const [, , raiz, arqChave] = process.argv;
if (!raiz || !arqChave) { console.error('uso: node _onda30p_caso_antigo_fixture.mjs <raiz> <arquivo-da-chave>'); process.exit(1); }

const id = crypto.randomBytes(4).toString('hex'), apelido = 'estudo-antigo', dia = '2026-01-10';
const dir = path.join(raiz, `${dia}_${apelido}_${id}`);
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
for (const s of ['alvo', 'evidencias', 'saida']) fs.mkdirSync(path.join(dir, s), { mode: 0o700 });

const chave = chaveEm(arqChave); // cria com 0600 se ainda não existir (mesma rotina do servidor)
const selo = (corpo) => crypto.createHmac('sha256', chave).update(`${id}\n${corpo}`).digest('hex');
let seq = 0;
function linha(tipo, dados, em) {
  seq += 1;
  const ev = { seq, em, tipo, dados }, corpo = JSON.stringify(ev);
  return JSON.stringify({ ...ev, mac: selo(corpo) }) + '\n';
}

const itens = [{ n: 1, guardado: 'alvo/item-1', origem: 'arquivo', tipo: 'repositorio', confianca: 'alta', tamanho: 11, assinatura: null, extensao: null, nome: 'projeto-antigo',
  listagem: null, dominio: null, licenca: { achado: 'arquivo_na_listagem', texto: 'o nome do arquivo indica licença permissiva; confirmar lendo o arquivo', nivel_provavel: 0 },
  risco: [], confidencial: { sim: false, tipos: [] }, notas: [], sha256: sha('conteudo-de-mentira-do-caso-antigo'), sha_parcial: false }];
fs.writeFileSync(path.join(dir, 'alvo', 'item-1'), 'conteudo-de-mentira-do-caso-antigo');

const planoMd = ['# Plano de estudo · caso ' + id, '', 'Gerado pelo app (fixture de teste: caso anterior à onda 30p).', '', '## O que vou ler', '- arquivo de licença', ''].join('\n');
const nivelMd = ['# NIVEL · portão de licença (koema-cleanroom, passo 0)', '', `- Alvo: caso ${id} · Repositório`, '- Nível: 0 · nosso ou aberto permissivo',
  '- Por quê: Licença permissiva lida no arquivo, registrado ANTES da onda 30p (D619).', '- Cláusula ou fonte: arquivo de licença na raiz', '- Data de leitura: 2026-01-10',
  '- Busca de patentes: não feita nesta etapa', '- Quem decidiu: a pessoa, na tela do Predador', ''].join('\n');
fs.writeFileSync(path.join(dir, 'PLANO.md'), planoMd); fs.writeFileSync(path.join(dir, 'NIVEL.md'), nivelMd);

const eventos = []
  // D619: SEM `tem_alvo_terceiro` nos dados — é exatamente o formato de antes desta onda. O item não é "ideia", então o cálculo de
  // segurança do servidor (quando o campo falta) lê `true` pelos itens, e o portão de licença continua valendo para este caso.
  + linha('aberto', { apelido, tipo: 'repositorio', intencao: 'decida', ate_onde: null, nao_fazer: null, melhorar: false, itens, risco: [], confidencial: { sim: false, tipos: [] }, ja_visto: [], herdado_de: [] }, '2026-01-10T10:00:00.000Z')
  + linha('plano', { sha: sha(planoMd) }, '2026-01-10T10:00:01.000Z')
  + linha('nivel', { nivel: 0, sha: sha(nivelMd), porque: 'Licença permissiva lida no arquivo, registrado ANTES da onda 30p (D619).', fonte: 'arquivo de licença na raiz', patentes: 'não feita nesta etapa' }, '2026-01-10T10:00:02.000Z');
fs.writeFileSync(path.join(dir, 'eventos.jsonl'), eventos);
fs.chmodSync(path.join(dir, 'eventos.jsonl'), 0o600); fs.chmodSync(path.join(dir, 'PLANO.md'), 0o600); fs.chmodSync(path.join(dir, 'NIVEL.md'), 0o600);

console.log(JSON.stringify({ id, dir }));

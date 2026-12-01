// Rodada 7 · ensaio da PRIMEIRA edição da tabela de modelos numa CÓPIA do arquivo de política do roteador (o vivo só é lido).
// Copia ~/Downloads/koema-local-models/routing-policy.json para <pasta>, acrescenta à cópia duas avaliações de mentira (o arquivo vivo
// não tem nenhuma, e sem avaliação o servidor recusa toda edição), edita a classe "código" pelo mesmo caminho da tela e diz o que mudou.
// Uso: node teste/politica_copia_ensaio.mjs <pasta temporária>   → imprime um JSON com o resultado.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { criarModelos } from '../servidor/modelos/loja.mjs';
const VIVA = path.join(os.homedir(), 'Downloads/koema-local-models/routing-policy.json'), dir = process.argv[2];
if (!dir) throw new Error('falta a pasta');
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex'), le = (p) => fs.readFileSync(p, 'utf8');
const shaVivaAntes = sha(le(VIVA));
fs.mkdirSync(path.join(dir, 'evidence'), { recursive: true });
const copia = path.join(dir, 'routing-policy.json'), original = JSON.parse(le(VIVA)), padrao = original.default_model, outro = Object.keys(original.models).find((m) => m !== padrao);
const ontem = new Date(Date.now() - 86400e3).toISOString().replace(/\.\d+Z$/, 'Z');
const registro = (model, seg) => ({ kind: 'local-task-evaluation', model, task: 'coding', measured_at: ontem, suite_sha256: 'ab'.repeat(32), case_count: 3, case_ids: ['c1', 'c2', 'c3'], repetitions_per_case: 3, pass_rate: 1.0, median_seconds: seg, backend_profile: 'ensaio', context_profile: '8k' });
const evaluations = [[padrao, 10], [outro, 5]].map(([m, seg]) => { const t = JSON.stringify(registro(m, seg)); fs.writeFileSync(path.join(dir, 'evidence', `${m}-coding.json`), t); return { path: `evidence/${m}-coding.json`, sha256: sha(t) }; });
// a cópia mantém a forma do arquivo vivo: só a lista de avaliações é trocada, no texto
const textoCopia = le(VIVA).replace(/"evaluations"\s*:\s*\[\s*\]/, `"evaluations": ${JSON.stringify(evaluations)}`);
if (textoCopia === le(VIVA)) throw new Error('não achei "evaluations": [] no arquivo vivo; o ensaio precisa ser revisto');
fs.writeFileSync(copia, textoCopia);
const m = criarModelos({ dir: path.join(dir, 'estado'), politica: copia, llm: 'http://127.0.0.1:1', buscar: async () => { throw new Error('sem motor'); }, filas: () => [] });
let resumo = null;
try { m.editarPolitica({ classe: 'codigo', modelo: outro }); } catch (e) { resumo = e.extra?.resumo ?? null; if (!resumo) throw e; }
const r = m.editarPolitica({ classe: 'codigo', modelo: outro, confirmacao: resumo });
const depois = le(copia), d = JSON.parse(depois), { tabela, ...semTabela } = d;
console.log(JSON.stringify({
  viva_intocada: sha(le(VIVA)) === shaVivaAntes, sha_viva: shaVivaAntes, resumo,
  copia_de_seguranca: fs.existsSync(r.copia) && le(r.copia) === textoCopia,
  conteudo_igual_fora_a_tabela: JSON.stringify(semTabela) === JSON.stringify(JSON.parse(textoCopia)), tabela,
  linhas_antes: textoCopia.split('\n').length, linhas_depois: depois.split('\n').length, bytes_antes: textoCopia.length, bytes_depois: depois.length,
  formatacao_mudou: depois !== JSON.stringify(d, null, 2) + '\n' ? 'inesperado' : 'vira JSON com recuo de 2 espaços, um campo por linha (objetos que estavam em uma linha se abrem)',
  ordem_das_chaves: Object.keys(d),
}));

// Ensaio da rodada 7 · monta, DENTRO da pasta do ensaio, uma política de roteador e um catálogo de mentira que casam com o motor simulado
// (modelos "simulado-teste" e "simulado-rapido"), com duas avaliações de código presas por sha256, para a tela Modelos ter uma opção
// que o servidor aceita. Nada aqui toca em ~/Downloads/koema-local-models nem em ~/.koema/modelos. Uso: node teste/modelos_ensaio.mjs <pasta>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const dir = process.argv[2]; if (!dir) throw new Error('falta a pasta');
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const ontem = new Date(Date.now() - 86400e3).toISOString().replace(/\.\d+Z$/, 'Z'), dia = ontem.slice(0, 10);
const medida = (valor) => ({ valor, fonte: 'ensaio da rodada 7 (valor de mentira)', data: dia });
const ficha = (nome, estado, tok) => ({ nome, motor: 'local', estado, capacidades: { contexto: medida(8000), ferramentas: medida(true), visao: medida(false) }, medidas: { tok_s: medida(tok), notas: {} } });
fs.mkdirSync(path.join(dir, 'evidence'), { recursive: true });
fs.writeFileSync(path.join(dir, 'semente.json'), JSON.stringify({ modelos: { 'simulado-teste': ficha('Motor simulado (teste, sem GPU)', 'residente', 12), 'simulado-rapido': ficha('Simulado rápido', 'sob_demanda', 30) } }, null, 2));
const registro = (model, seg) => ({ kind: 'local-task-evaluation', model, task: 'coding', measured_at: ontem, suite_sha256: 'ab'.repeat(32), case_count: 3, case_ids: ['c1', 'c2', 'c3'], repetitions_per_case: 3, pass_rate: 1.0, median_seconds: seg, backend_profile: 'ensaio', context_profile: '8k' });
const evaluations = [['simulado-teste', 10], ['simulado-rapido', 5]].map(([m, seg]) => { const t = JSON.stringify(registro(m, seg)); fs.writeFileSync(path.join(dir, 'evidence', `${m}-coding.json`), t); return { path: `evidence/${m}-coding.json`, sha256: sha(t) }; });
// mesma forma do arquivo de verdade (objetos em uma linha), para o ensaio mostrar o que a primeira edição muda na formatação
fs.writeFileSync(path.join(dir, 'routing-policy.json'), `{\n  "version": 1,\n  "default_model": "simulado-teste",\n  "models": {\n    "simulado-teste": {"role": "measured-standard", "context": 8000},\n    "simulado-rapido": {"role": "candidate", "context": 8000}\n  },\n  "minimum_speedup": 1.15,\n  "max_evaluation_age_days": 30,\n  "evaluations": ${JSON.stringify(evaluations)}\n}\n`);

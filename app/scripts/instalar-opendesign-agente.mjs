import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = os.homedir();
const pasta = path.join(home, '.koema/opendesign');
const arquivo = path.join(pasta, 'agents.json');
const anterior = fs.existsSync(arquivo) ? arquivo : path.join(home, '.open-design/agents.local.json');
const existente = fs.existsSync(anterior) ? JSON.parse(fs.readFileSync(anterior, 'utf8')) : [];
const perfis = Array.isArray(existente) ? existente : existente.agents;
if (!Array.isArray(perfis)) throw new Error('Formato de perfis existente não reconhecido.');
const perfil = {
    id: 'koema', name: 'Koema · harness integrado', baseAgent: 'codex',
    bin: 'koema-opendesign-agent', args: ['--koema-adapter'],
    versionArgs: ['--version'], helpArgs: ['--help'],
    defaultModel: 'koema-atual', models: [{ id: 'koema-atual', label: 'Koema · modelo padrão do harness' }],
};
fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
if (fs.existsSync(arquivo)) fs.copyFileSync(arquivo, arquivo + '.backup-' + Date.now());
fs.writeFileSync(arquivo + '.tmp', JSON.stringify([...perfis.filter(item => item.id !== 'koema'), perfil], null, 2), { mode: 0o600 });
fs.renameSync(arquivo + '.tmp', arquivo);
const executavel = path.join(home, '.local/bin', perfil.bin);
fs.mkdirSync(path.dirname(executavel), { recursive: true });
if (fs.existsSync(executavel)) fs.copyFileSync(executavel, executavel + '.backup-' + Date.now());
fs.writeFileSync(executavel, '#!/usr/bin/env bash\nset -e\nexec /usr/bin/node "$HOME/.koema/apps-proprios/canvas-v2/dist/linux-unpacked/resources/servidor/koema-opendesign-agent.mjs" "$@"\n', { mode: 0o700 });
console.log(JSON.stringify({ perfil: arquivo, executavel, agente: perfil.id }));

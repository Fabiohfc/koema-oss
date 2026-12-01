// Gera as peças de exemplo pelo caminho de verdade (rota gerar com modelo simulado → conferência → versão → exportar PDF e PNG).
// Uso: KOEMA_DESIGN_TOKENS_EMPRESA=<arquivo de tokens .css> KOEMA_DESIGN_PERFIL=<pasta> node gerar_exemplos.mjs <pasta de saída>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarDesign } from '../design.mjs';
import { criarSistemas } from '../sistemas.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url)), saida = path.resolve(process.argv[2] || path.join(aqui, 'saida'));
fs.rmSync(saida, { recursive: true, force: true }); fs.mkdirSync(path.join(saida, 'design'), { recursive: true });
const sistemas = criarSistemas({ pastas: [path.join(aqui, 'sistemas')] });
const arquivos = { 'dados_exemplo.json': JSON.parse(fs.readFileSync(path.join(aqui, 'pecas', 'dados_exemplo.json'), 'utf8')) };
for (const s of sistemas.listar()) console.log(`sistema ${s.id}: ${s.disponivel ? 'disponível' : s.motivo}`);
for (const nome of ['resultado', 'ponte']) for (const s of sistemas.listar().filter((x) => x.disponivel)) {
  const peca = JSON.parse(fs.readFileSync(path.join(aqui, 'pecas', `${nome}.json`), 'utf8'));
  const design = criarDesign({ raiz: path.join(saida, 'design'), sistemas, modelos: { local: async () => JSON.stringify({ ...peca, sistema: s.id, nome: `${nome} ${s.id}` }) } });
  const g = await design.gerar({ pedido: `exemplo ${nome}`, brief: { sistema: s.id }, dados: peca.dados, arquivos });
  for (const formato of ['pdf', 'png', 'html']) console.log((await design.exportar({ id: g.id, formato })).arquivo);
}

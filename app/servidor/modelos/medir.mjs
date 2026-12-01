// Modelos · Medição real de velocidade (D688)
// Registra tok/s medido em uso real (não bake-off). O seletor R4 já lê medidas.tok_s.valor;
// esta função alimenta esse campo sem exigir suíte completa.
// Escopo: gravar medição → catálogo. Leitura já existe em escolher.mjs:174.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const HOME = os.homedir();
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

export function criarMedidor({
  dir = process.env.KOEMA_MODELOS_DIR || path.join(HOME, '.koema/modelos'),
  agora = Date.now,
} = {}) {
  const ARQ_CATALOGO = path.join(dir, 'catalogo.json');
  const json = (p, alt) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return alt; } };
  const hoje = () => new Date(agora()).toISOString();

  // Grava medição real de tok/s no catálogo. Não troca estado do modelo, só alimenta R4.
  // fonte: origem da medição (ex: "heretic-27b local", "claude-code assinatura")
  // tarefa: classe opcional (ex: "codigo", "conversa"). Se ausente, grava como medição geral.
  function registrarMedicaoReal({ modelo, tok_s, fonte, tarefa } = {}) {
    if (!ID.test(modelo ?? '')) throw new Error('modelo inválido');
    if (typeof tok_s !== 'number' || !Number.isFinite(tok_s) || tok_s <= 0) throw new Error('tok_s deve ser número positivo');
    if (typeof fonte !== 'string' || !fonte.trim()) throw new Error('fonte é obrigatória');

    const cat = json(ARQ_CATALOGO, { modelos: {} });
    const ficha = (cat.modelos[modelo] ||= { nome: modelo, motor: 'local', estado: 'candidato', capacidades: {}, medidas: { tok_s: null, notas: {} } });
    const registro = { valor: tok_s, fonte: fonte.trim(), data: hoje().slice(0, 10), tipo: 'uso_real', ...(tarefa ? { tarefa } : {}) };
    ficha.medidas.tok_s = registro;

    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(ARQ_CATALOGO + '.tmp', JSON.stringify(cat, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(ARQ_CATALOGO + '.tmp', ARQ_CATALOGO);

    return { feito: `${modelo}: ${tok_s} tok/s registrado (${fonte})`, modelo, tok_s, fonte, data: registro.data };
  }

  // Lê todas as medições reais registradas (para tela ou diagnóstico).
  function medicoesReais() {
    const cat = json(ARQ_CATALOGO, { modelos: {} });
    const saida = [];
    for (const [id, f] of Object.entries(cat.modelos)) {
      const m = f?.medidas?.tok_s;
      if (m && m.tipo === 'uso_real') saida.push({ modelo: id, ...m });
    }
    return saida.sort((a, b) => b.data.localeCompare(a.data));
  }

  return { registrarMedicaoReal, medicoesReais };
}
// Arquivo de recibos da tela. Nunca conclui por ausência: o Kernel também pode
// remover pelo teto ou ficar temporariamente inacessível.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { exigeConfirmacao, limpa, recusa, tokenInterno } from '../onda2/comum.mjs';
import { concluirPendencia, reabrirPendencia } from '../onda2/quadro.mjs';

const MAX = 100;
const TEXTO = (x) => typeof x === 'string' && x.trim().length > 0 && x.length <= 300 && !/[\u0000-\u001f\u007f]/.test(x) && !x.includes('•••') && limpa(x) === x;
const TIMESTAMP = (t) => Number.isSafeInteger(t) && t > 0 && t <= 8_640_000_000_000_000;
export function criarArquivoQuadro({ arquivo, efeitos, agora = Date.now }) {
  const lock = arquivo + '.lock';
  const le = () => {
    const pendencias = new Map();
    let linhas;
    try { linhas = fs.readFileSync(arquivo, 'utf8').split('\n'); }
    catch (e) { if (e.code === 'ENOENT') return pendencias; throw e; }
    for (const l of linhas) {
      if (!l) continue;
      let x; try { x = JSON.parse(l); } catch { continue; } // descarta apenas linha incompleta
      if (typeof x?.id !== 'string') continue;
      if (x.op === 'reaberta') pendencias.delete(x.id);
      if (x.op === 'concluida' && TEXTO(x.texto) && TIMESTAMP(x.arquivado_em)) pendencias.set(x.id, x);
    }
    return pendencias;
  };
  const grava = (x) => {
    // A quebra inicial separa eventual linha incompleta deixada por uma interrupção.
    fs.appendFileSync(arquivo, '\n' + JSON.stringify(x) + '\n', { mode: 0o600, flush: true });
  };
  const trancado = async (fn) => {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
    let fd;
    try { fd = fs.openSync(lock, 'wx', 0o600); }
    catch (e) {
      if (e.code === 'EEXIST') recusa(423, 'outra operação está conferindo o quadro; se persistir, confira o estado do quadro antes de liberar a trava');
      throw e;
    }
    try {
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, desde: agora() }));
      return await fn();
    } finally {
      try { fs.closeSync(fd); } finally { fs.unlinkSync(lock); }
    }
  };
  const comPreparo = (x) => ({ ...efeitos, kernel: (chamadas) => {
    grava({ op: 'preparo', ...x });
    return efeitos.kernel(chamadas);
  } });
  const conclui = async (corpo) => {
    if (!TEXTO(corpo.texto) || !TIMESTAMP(corpo.em)) recusa(400, 'a pendência precisa de texto não redigido e data de criação verificável');
    const texto = corpo.texto.trim().replace(/\s+/g, ' '), em = corpo.em;
    const atuais = efeitos.lerQuadro().pendencias || [];
    const iguais = atuais.filter((p) => limpa(p.texto) === texto);
    if (iguais.length !== 1 || iguais[0].em !== em) recusa(409, 'a pendência mudou desde que você a viu ou o texto é ambíguo; atualize o quadro');
    const resumoLegado = `Concluir a pendência do quadro: "${texto}"`;
    const resumo = `${resumoLegado} (registro criado em ${new Date(em).toISOString()}).`;
    exigeConfirmacao(corpo, resumo);
    const id = randomUUID();
    const r = await concluirPendencia({ texto, confirmacao: tokenInterno(resumoLegado) }, comPreparo({ id, acao: 'concluir', em_origem: em }));
    try { grava({ op: 'concluida', id, texto, em_origem: em, arquivado_em: agora() }); }
    catch { recusa(500, 'o quadro confirmou a conclusão, mas o recibo local não foi gravado; não repita sem conferir o quadro'); }
    return { feito: r.feito };
  };
  const reabre = async (corpo) => {
    const x = le().get(corpo.id);
    if (!x) recusa(404, 'a pendência não está mais no arquivo');
    if ((efeitos.lerQuadro().pendencias || []).some((p) => p.texto === x.texto)) recusa(409, 'já existe uma pendência com esse texto no quadro');
    const resumoLegado = `Criar de novo a pendência no quadro: "${x.texto}"`;
    exigeConfirmacao(corpo, `${resumoLegado} (recibo ${x.id}).`);
    const r = await reabrirPendencia({ texto: x.texto, confirmacao: tokenInterno(resumoLegado) }, comPreparo({ id: x.id, acao: 'reabrir' }));
    try { grava({ op: 'reaberta', id: x.id }); }
    catch { recusa(500, 'o quadro confirmou a reabertura, mas o recibo local não foi gravado; não repita sem conferir o quadro'); }
    return { feito: r.feito };
  };
  return {
    listar: () => [...le().values()].slice(-MAX).reverse().map(({ id, texto, arquivado_em }) => ({ id, texto, arquivado_em })),
    concluir: (c) => trancado(() => conclui(c)),
    reabrir: (c) => trancado(() => reabre(c)),
  };
}

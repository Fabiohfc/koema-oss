// Modelos · Automático onda 1 (D494) · rotas sobre o `criarRoteador` da D484 (onda2/comum.mjs): leitura = GET;
// escrita = POST com Host, Origin, token, fora do modo só leitura. Nenhuma rota aceita classe, regra ou marca vinda da tela.
import { tenta } from '../onda1/comum.mjs';
import { exigeConfirmacao } from '../onda2/comum.mjs';

const P = '/api/k/modelos';
export function registrar(roteador, modelos, bakeoffAuto = null) {
  roteador.leitura(`${P}/catalogo`, () => modelos.telaCatalogo());
  roteador.leitura(`${P}/politica`, () => modelos.telaPolitica());
  roteador.leitura(`${P}/historico`, (q) => modelos.historico({ n: q.get('n'), classe: q.get('classe'), modelo: q.get('modelo'), regra: q.get('regra') }));
  roteador.leitura(`${P}/modo`, (q) => modelos.modo(q.get('conversa') || undefined));
  roteador.leitura(`${P}/bakeoff`, (q) => modelos.proporBakeoff({ pasta: q.get('pasta'), mapa: tenta(() => JSON.parse(q.get('mapa') || '{}'), {}) }));
  roteador.escrita(`${P}/modo`, async (c) => modelos.definirModo(c));
  roteador.escrita(`${P}/politica`, async (c) => modelos.editarPolitica(c));
  roteador.escrita(`${P}/bakeoff/aplicar`, async (c) => modelos.aplicarBakeoff(c));
  if (bakeoffAuto) { // D1034: situação do bake-off automático; o clique só antecipa a rodada (medir não muda a tabela)
    roteador.leitura(`${P}/bakeoff-auto`, () => bakeoffAuto.situacao());
    roteador.escrita(`${P}/bakeoff-auto/rodar`, async (c) => {
      const s = bakeoffAuto.situacao(); if (s.rodando) return { ja_rodando: s.rodando };
      exigeConfirmacao(c, `Medir agora os modelos locais na suíte ${s.suite.nome} (${s.suite.casos} casos × 3). O motor troca de modelo durante a medição (alguns minutos) e volta ao padrão no fim. A tabela do Automático não muda.`); bakeoffAuto.rodar({ motivo: 'pedido na tela' }); return { iniciado: true }; });
  }
  return modelos;
}

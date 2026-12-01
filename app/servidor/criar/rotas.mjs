// Onda 19a · rotas do Criar (Deck, Design system, Quadro, Animação e o guia) sobre o roteador da ponte (onda2/comum.mjs):
// leitura com Host + token; escrita com Origin, token e fora do só leitura. A ponte liga com uma linha: registrar(ONDA2, DESIGN).
import { criarCriar } from './criar.mjs';
import { criarIntencaoCriar } from './intencao.mjs';
import { criarComfyLocal } from './comfy-local.mjs';

// sob /api/k/d/ (o prefixo do Design, que a ponte já despacha para o roteador): nenhuma linha nova no despacho da ponte
export const P = '/api/k/d/criar';

/** `design` é o módulo do Design já criado na ponte: dele vêm a pasta (a mesma das lâminas) e a conferência de peça. */
export function registrar(roteador, design, { env = process.env, criar, tetoDeckHttp } = {}) {
  const c = criar || criarCriar({
    raiz: () => { const e = design.sobre().estado; return e.ok ? e.raiz : null; },
    conferir: (peca) => design.conferir(peca),
    registro: roteador.registro || (() => {}),
    comfy: criarComfyLocal({ porta: env.KOEMA_COMFY_PORT }),
    // motor desligado (KOEMA_UI_SEM_GPU=1) = regra na hora, como o Predador; só localhost
    intencao: criarIntencaoCriar({ llm: env.KOEMA_UI_SEM_GPU === '1' ? null : env.KOEMA_LLM_URL || 'http://127.0.0.1:8091' }),
  });
  const q = (s, k) => s.get(k) ?? undefined;
  roteador.leitura(`${P}/projetos`, () => ({ projetos: c.projetos() }));
  roteador.leitura(`${P}/projeto`, (s) => c.projeto(q(s, 'id')));
  roteador.leitura(`${P}/roteiro/imagem`, (s) => c.imagemRoteiro(q(s, 'id')));
  roteador.leitura(`${P}/sistema`, (s) => c.sistema(q(s, 'id')));
  roteador.escrita(`${P}/salvar`, (b) => c.salvar(b));
  roteador.escrita(`${P}/roteiro/gerar`, (b) => c.gerarImagemRoteiro(b));
  roteador.escrita(`${P}/exportar`, (b) => c.exportar(b));
  roteador.leitura(`${P}/sistema/exportar`, (s) => c.exportarSistema(q(s, 'id')));
  roteador.escrita(`${P}/sistema`, (b) => c.salvarSistema(b));
  roteador.escrita(`${P}/sistema/importar`, (b) => c.importarSistema(b));
  // p143 (correção): só a rota de criação MANUAL de deck recebe o teto elevado (peça inteira vem no corpo). As demais rotas
  // do Criar (/intencao, /salvar, /exportar, /sistema) mantêm o padrão do roteador; o gerador de deck não entra aqui.
  const opcDeck = typeof tetoDeckHttp === 'number' ? { limiteCorpo: tetoDeckHttp } : {};
  roteador.escrita(`${P}/deck`, (b) => c.novoDeck(b), opcDeck);
  roteador.escrita(`${P}/intencao`, (b) => c.intencao(b));
  return c;
}

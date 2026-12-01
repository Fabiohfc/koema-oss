// Predador P1 (D499) · liga o Predador ao roteador de escrita da D484 (`criarRoteador`, onda2/comum.mjs): toda ação que muda
// caso ou portão é POST com Host, Origin, token e fora do modo só leitura. Não há rota que aceite resposta de portão por outro caminho.
import { recusa } from '../onda2/comum.mjs';

export const P = '/api/k/p';
export function registrar(roteador, predador) {
  const id = (q) => q.get('id') ?? recusa(400, 'falta o id do caso');
  roteador.leitura(`${P}/sobre`, () => predador.sobre()); // responde mesmo com a raiz recusada: é onde a tela lê o motivo
  roteador.leitura(`${P}/casos`, (q) => predador.listar({ q: q?.get('q'), estado: q?.get('estado') }));
  roteador.leitura(`${P}/caso`, (q) => predador.caso(id(q)));
  roteador.leitura(`${P}/arquivo`, (q) => predador.arquivo(id(q), q.get('nome') ?? recusa(400, 'falta o nome do arquivo')));
  roteador.escrita(`${P}/criar-raiz`, () => predador.criarRaiz());
  roteador.escrita(`${P}/reconhecer`, (c) => ({ feito: 'Predador: alvo reconhecido (nenhum caso criado)', ...predador.reconhecer(c) }));
  roteador.escrita(`${P}/abrir`, (c) => predador.abrir(c));
  roteador.escrita(`${P}/confidencial`, (c) => predador.confidencial(c));
  roteador.escrita(`${P}/nuvem`, (c) => predador.nuvem(c)); // onda 18l (D602): abrir/fechar para nuvem; abrir pede o clique
  roteador.escrita(`${P}/nivel`, (c) => predador.nivel(c));
  roteador.escrita(`${P}/plano/editar`, (c) => predador.planoEditar(c));
  roteador.escrita(`${P}/plano/aprovar`, (c) => predador.planoAprovar(c));
  roteador.escrita(`${P}/portao/baixar`, (c) => predador.portaoFechado(c, 'baixar'));
  roteador.escrita(`${P}/portao/executar`, (c) => predador.portaoFechado(c, 'executar'));
  roteador.escrita(`${P}/despachar`, (c) => predador.despachar(c));
  roteador.escrita(`${P}/despachar-exec`, (c) => predador.despacharExec(c)); // D903: estudo pelo Codex não interativo, somente leitura
  roteador.escrita(`${P}/conferir`, (c) => predador.conferir(c));
  roteador.escrita(`${P}/encerrar`, (c) => predador.encerrar(c));
  roteador.escrita(`${P}/estender`, (c) => predador.estender(c));
  roteador.escrita(`${P}/memoria/propor`, (c) => predador.memoriaPropor(c));
  roteador.escrita(`${P}/descartar`, (c) => predador.fechar(c, 'descartado'));
  roteador.escrita(`${P}/concluir`, (c) => predador.fechar(c, 'concluido'));
  return predador;
}

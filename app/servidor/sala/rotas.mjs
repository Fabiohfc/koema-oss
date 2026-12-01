// Rotas da Sala sobre o roteador da ponte (`criarRoteador`, onda2/comum.mjs). A Sala é só leitura; a única escrita é o cadastro de colega.
import { recusa } from '../onda2/comum.mjs';
export const P = '/api/k/sala';

export function registrar(roteador, { sala, colegas }) {
  roteador.leitura(`${P}/visao`, () => sala.visao());
  roteador.leitura(`${P}/linha-do-tempo`, (s) => sala.linhaDoTempo({ limite: s.get('limite') ?? undefined, cursor: s.get('cursor') ?? undefined }));
  if (!colegas) return;
  roteador.leitura(`${P}/colegas`, () => ({ colegas: colegas.listar(), tetos: colegas.tetos }));
  roteador.escrita(`${P}/colegas/conferir`, (c) => { const { ok, erros } = colegas.validar(c); return { ok, erros }; }); // não grava: serve ao formulário
  roteador.escrita(`${P}/colegas/salvar`, (c) => colegas.salvar(c));
  roteador.escrita(`${P}/colegas/remover`, (c) => colegas.remover(c?.id));
  /** Trio pronto: cria 3 colegas (pergunta, executa, revisa) com regra dura — revisor ≠ executor, mesma família recusada pelo servidor. */
  roteador.escrita(`${P}/colegas/trio-pronto`, (c) => {
    if (!c || typeof c !== 'object') throw new Error('corpo obrigatório');
    const { prefixo, motor_pergunta, motor_executa, motor_revisa } = c;
    if (!prefixo || !motor_pergunta || !motor_executa || !motor_revisa) throw new Error('prefixo, motor_pergunta, motor_executa e motor_revisa são obrigatórios');
    const ids = { pergunta: `${prefixo}-pergunta`, executa: `${prefixo}-executa`, revisa: `${prefixo}-revisa` };
    if (motor_revisa === motor_executa) throw Object.assign(new Error('revisor e executor usam o mesmo motor'), { status: 422 });
    const base = { origem: 'subagente', confidencial: 'recusa', pode: { ler: true, gravar: false, terminal: false } };
    // Valida executa e revisa primeiro (sem dependência cruzada); pergunta valida sem pode_pedir_a para não exigir colega inexistente.
    const vE = colegas.validar({ ...base, id: ids.executa, nome: `${prefixo}-executa`, papel: 'Executa o trabalho pedido. Não revisa o próprio resultado.', motor: motor_executa, pode: { ler: true, gravar: true, terminal: false }, pode_pedir_a: [] });
    const vR = colegas.validar({ ...base, id: ids.revisa, nome: `${prefixo}-revisa`, papel: 'Revisa o resultado do executor. Regra dura: não pode ser quem executou.', motor: motor_revisa, revisado_por: null, pode_pedir_a: [] });
    const vP = colegas.validar({ ...base, id: ids.pergunta, nome: `${prefixo}-pergunta`, papel: 'Faz a pergunta inicial e encaminha ao executor. Não executa, não revisa.', motor: motor_pergunta, pode_pedir_a: [] });
    for (const [rot, v] of [['executa', vE], ['revisa', vR], ['pergunta', vP]]) {
      if (!v.ok) throw Object.assign(new Error(`validação ${rot}: ${v.erros.map((e) => e.mensagem).join('; ')}`), { status: 422, extra: { erros: v.erros } });
    }
    // Salva executa e revisa primeiro; depois pergunta com pode_pedir_a apontando para executor já existente.
    const resultados = [];
    resultados.push(colegas.salvar(vE.colega));
    resultados.push(colegas.salvar(vR.colega));
    resultados.push(colegas.salvar({ ...vP.colega, pode_pedir_a: [ids.executa] }));
    return { trio: ids, criados: resultados.map((r) => r.colega.id) };
  });
}

/** D773 · "Enviar a todos" nos terminais do koema-aba. Só grava na Conversa depois de >= 1 terminal aceitar; recusa não grava. */
export const falarTerminais = ({ terminal, bots }) => async (c) => {
  if (typeof terminal?.escreverTodas !== 'function') recusa(503, 'esta instância não vê os terminais do koema-aba'); // terminal de linha (sem tmux)
  const r = await terminal.escreverTodas(c ?? {});
  bots.anotarDono({ para: `terminais: ${r.enviados.join(', ')}`, texto: c.texto });
  return r;
};

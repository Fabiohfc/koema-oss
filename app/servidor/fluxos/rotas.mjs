// Automações F1 (D493) · liga o motor ao roteador da D484 (`criarRoteador`, onda2/comum.mjs). Toda mudança é POST e passa
// pelas travas dele (Host, Origin local, JSON, token, só leitura da instância); salvar, ativar, desativar e arquivar ainda
// pedem a confirmação pelo resumo exato (428 → resumo → mesmo pedido com `confirmacao`). Esta é a ÚNICA porta para mudar
// definição, gatilho ou estado de fluxo: nenhum passo, modelo ou conteúdo lido chega aqui.
import { recusa, exigeConfirmacao } from '../onda2/comum.mjs';
import { timers } from '../onda1/servicos.mjs';
import { ajustesDe, TIPOS, validar } from './modelo.mjs';
import { frase } from './motor.mjs';
import { pedirFluxo, montarContexto } from './pedir.mjs';
import { exportarPortavel, previaPortavel } from './portavel.mjs';

export const P = '/api/k/f';
export function registrar(roteador, motor, { exec } = {}) {
  const A = motor.acervo, falta = (o) => recusa(400, `falta ${o}`);
  const descreve = (def) => `${def.passos.length} passo(s): ${def.passos.map((p) => `${p.id} (${p.tipo}${p.tipo === 'ler_fonte' ? ` ${p.params.fonte}` : ''})`).join(' → ')}; gatilho: ${frase(def)}`;
  const curto = (s) => String(s).slice(0, 12);

  roteador.leitura(`${P}/fluxos`, () => ({ fluxos: motor.lista(), motor: motor.estado() }));
  roteador.leitura(`${P}/fluxo`, (q) => motor.detalhe(q.get('id') ?? falta('o fluxo'), q.get('versao') ? Number(q.get('versao')) : undefined));
  roteador.leitura(`${P}/tipos`, () => motor.tipos());
  roteador.leitura(`${P}/exportar`, (q) => {
    const ks=[...q.keys()], id=q.get('id'), versao=Number(q.get('versao')), formato=q.get('formato'), sha=q.get('sha');
    if (new Set(ks).size!==ks.length || ks.some(k=>!['id','versao','formato','sha','kt'].includes(k)) ||
        !id || !/^[1-9]\d*$/.test(q.get('versao')??'') || !Number.isSafeInteger(versao) ||
        !['json','svg'].includes(formato) || !/^[a-f0-9]{64}$/.test(sha??'')) return recusa(400,'Identifique a versão salva e o formato.');
    const registro=A.ler(id,versao);
    if (!registro.integra) return recusa(422,'O fluxo salvo não está íntegro.');
    if (registro.sha!==sha) return recusa(409,'A versão mudou. Reabra o fluxo antes de exportar.');
    return exportarPortavel(registro.definicao,formato);
  });
  roteador.escrita(`${P}/portavel/previa`, (c) => previaPortavel(c,A), {limiteCorpo:160*1024});

  roteador.leitura(`${P}/historico`, (q) => ({ execucoes: motor.historico(q.get('id') ?? falta('o fluxo'), { limite: q.get('limite') }) }));
  roteador.leitura(`${P}/execucao`, (q) => motor.execucao(q.get('id') ?? falta('o fluxo'), q.get('exec') ?? falta('a execução')));
  roteador.leitura(`${P}/avisos`, (q) => ({ avisos: motor.avisos({ limite: q.get('limite') }) }));
  // "Agendado fora do app": o que o systemd do usuário já roda. Só mostra; não existe rota que ligue, desligue ou crie timer.
  roteador.leitura(`${P}/fora`, async () => ({ ...((await timers({ exec })) ?? { timers: null, erro: 'systemd do usuário não respondeu' }), controle: false }));

  roteador.escrita(`${P}/salvar`, (c) => {
    // `incompleto: true` (rodada 9): a tela pede para guardar o rascunho mesmo com campo obrigatório vazio; qualquer outro erro segue 422
    const inc = c.incompleto === true, p = A.previa(c.definicao, inc); // 422 com a lista de erros se a definição não passa
    // `nova: true` = a tela está CRIANDO: nome que já tem automação (o id sai do nome) não pode cair por cima dela; "nova" é o endereço do editor vazio
    if (c.nova === true && (p.id === 'nova' || A.versoes(p.id).length)) recusa(422, 'definição reprovada', { erros: [p.id === 'nova' ? 'fluxo.nome: este nome é usado pela própria tela; escolha outro' : 'fluxo.nome: já existe uma automação com este nome (arquivada também conta); escolha outro'] });
    const ultima = A.versoes(p.id).at(-1);
    const base = c.base;
    const mudou = () => recusa(409, 'A revisão da automação mudou. Carregue a edição atual antes de salvar.', { codigo: 'revisao_divergente' });
    let sobre = '';
    if (ultima) {
      const atual = A.ler(p.id, ultima);
      if (!base || typeof base !== 'object' || Array.isArray(base) || Object.keys(base).length !== 2 ||
          !Number.isSafeInteger(base.versao) || !/^[a-f0-9]{64}$/.test(typeof base.sha === 'string' ? base.sha : '') ||
          !atual.integra || atual.versao !== base.versao || atual.sha !== base.sha) mudou();
      sobre = ` Base v${atual.versao}, SHA ${atual.sha}.`;
    } else if (Object.hasOwn(c, 'base') || c.nova === false) mudou();
    exigeConfirmacao(c, resumoDeSalvamento() + sobre);
    function resumoDeSalvamento() { return p.faltas ? `Salvar rascunho INCOMPLETO do fluxo "${p.id}", versão ${p.versao}, sha ${p.sha}. Faltam ${p.faltas.length} campo(s). Não roda, não testa e não liga até ser completado.`
      : `Salvar rascunho do fluxo "${p.id}", versão ${p.versao}, sha ${p.sha}. ${descreve(c.definicao)}. Rascunho não roda agendado; ativar é outro passo.`; }
    const s = A.salvarRascunho(c.definicao, inc);
    return { feito: `fluxos: rascunho salvo ${s.id} v${s.versao} sha ${curto(s.sha)}`, ...s };
  });
  roteador.escrita(`${P}/ativar`, (c) => {
    const v = A.ler(c.id, c.versao);
    if (!v.integra || typeof c.sha !== 'string' || v.sha !== c.sha) recusa(409, 'o sha pedido não é o desta versão; abra o fluxo de novo e confira');
    const falta = validar(v.definicao).erros; // antes de perguntar: rascunho incompleto não chega nem à confirmação
    if (falta.length) recusa(422, 'rascunho incompleto: complete os campos antes de ligar', { erros: falta });
    const def = v.definicao, fontes = [...new Set(def.passos.filter((p) => p.tipo === 'ler_fonte').map((p) => p.params.fonte))];
    exigeConfirmacao(c, `Ativar o fluxo "${c.id}", versão ${v.versao}, sha ${v.sha}. ${descreve(def)}. Lê: ${fontes.join(', ') || 'nada'}. Usa o modelo local: ${def.passos.some((p) => TIPOS[p.tipo].modelo) ? 'sim' : 'não'}. `
      + `Até ${ajustesDe(def).max_por_dia} execuções por dia. Roda sozinho, só leitura; o aviso fica dentro do app.`);
    A.ativar(c.id, c.versao, c.sha);
    return { feito: `fluxos: ativado ${c.id} v${v.versao} sha ${curto(v.sha)}`, id: c.id, versao: v.versao, sha: v.sha };
  });
  for (const [rota, verbo, fn] of [['desativar', 'Desativar', 'desativar'], ['arquivar', 'Arquivar', 'arquivar']]) roteador.escrita(`${P}/${rota}`, (c) => {
    const s = A.situacao(c.id);
    if (!s.versoes.length) recusa(404, 'fluxo não existe');
    exigeConfirmacao(c, `${verbo} o fluxo "${c.id}" (${s.estado}${s.ativa ? `, versão ativa ${s.ativa.versao}` : ''}). Sai do relógio; definições e histórico ficam no disco.`);
    A[fn](c.id);
    return { feito: `fluxos: ${rota} ${c.id}`, id: c.id, estado: A.situacao(c.id).estado };
  });
  // Testar e rodar agora não mudam definição: bastam as travas de escrita (o clique é o ato).
  roteador.escrita(`${P}/testar`, async (c) => ({ feito: `fluxos: teste de ${curto(c.id)} v${c.versao}`, ...(await motor.testar({ id: c.id, versao: c.versao, sha: c.sha, fixados: c.fixados ?? {} })) }));
  roteador.escrita(`${P}/cancelar`, (c) => ({ feito: `fluxos: cancelar a execução em curso de ${curto(c.id)}`, ...motor.cancelar(c.id) })); // onda uso diário
  roteador.escrita(`${P}/rodar`, async (c) => ({ feito: `fluxos: rodar agora ${curto(c.id)}`, ...(await motor.rodarAgora(c.id)) }));
  // F5 (D513): gerar definição de fluxo por pedido em linguagem natural. O modelo é injetado via `motor.gerarFluxo`;
  // sem ele, a rota recusa 503. A validação é sempre por código (`examina`); o modelo nunca ativa nada.
  roteador.escrita(`${P}/pedir`, async (c) => {
    if (typeof motor.gerarFluxo !== 'function') recusa(503, 'gerador de fluxo por IA não disponível nesta instância');
    const r = await pedirFluxo({ pedido: c.pedido, gerar: motor.gerarFluxo, definicao: c.definicao, conversa: c.conversa,
      contexto: montarContexto({ fontes: motor.tipos().fontes }) });
    return { ...r, feito: r.ok ? `fluxos: rascunho gerado por IA (${r.tentativas} tentativa${r.tentativas > 1 ? 's' : ''})` : 'fluxos: rascunho inválido (só leitura)' };
  });
  return roteador;
}

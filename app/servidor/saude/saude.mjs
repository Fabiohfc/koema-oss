// Onda 19e · Saúde: o app confere a si mesmo e conserta o que consegue. Cada verificação devolve o estado em português comum e, quando
// o próprio app resolve, uma ação "Consertar"; quando não resolve, UMA instrução clara. Roda na partida (sem tocar no cofre nem no motor)
// e a pedido (completa). Nada aqui apaga dado: consertar é criar pasta, acertar permissão, escolher outra porta, testar de novo, reiniciar.
import fs from 'node:fs';
import path from 'node:path';
import { recusa as recusaPadrao, tenta } from '../onda2/comum.mjs';
import { portaEstaLivre, portaLivre } from '../plataforma/portas.mjs';

const GIB = 1024 ** 3;
const item = (id, nome, estado, frase, extra = {}) => ({ id, nome, estado, frase, conserto: null, instrucao: null, ...extra }); // estado: ok | atencao | falha

/** A porta de sempre está com outro programa? → item. `atual` = a porta em que esta ponte escuta; `preferida` = a de sempre (ou a fixada). */
export async function conferirPorta({ atual, preferida, livre = portaEstaLivre }) {
  if (atual === preferida) return item('porta', 'Porta do app', 'ok', `O app está na porta de sempre (${atual}).`);
  if (await livre(preferida)) return item('porta', 'Porta do app', 'ok', `O app está na porta ${atual}; a de sempre (${preferida}) está livre e volta a valer na próxima abertura.`);
  return item('porta', 'Porta do app', 'atencao', `A porta de sempre (${preferida}) está sendo usada por outro programa. O app abriu na porta ${atual} e funciona normalmente.`,
    { conserto: { id: 'fixar_porta', rotulo: `Passar a usar sempre a porta ${atual}` } });
}

export function criarSaude({ dados, pastas = () => [], porta, portaPreferida = 3030, arquivoPorta, cofre = null, primeira = null, quemResponde = null, terminal = () => null, modo = 'dono', areaTrabalho = null, doApp = false, livre = portaEstaLivre,
  plataforma = process.platform, reiniciar = null, podeReiniciar = () => true, recusa = recusaPadrao, agora = Date.now, inicio = Date.now() } = {}) {
  const preferida = () => { const p = tenta(() => JSON.parse(fs.readFileSync(arquivoPorta, 'utf8')).porta, null); return Number.isInteger(p) && p > 1023 && p < 65536 ? p : portaPreferida; };
  let ultima = null;

  async function verPastas() {
    const faltam = pastas().filter((p) => !tenta(() => fs.statSync(p.caminho).isDirectory(), false));
    if (!faltam.length) return item('pastas', 'Pastas do app', 'ok', `As ${pastas().length} pastas de que o app precisa existem.`);
    return item('pastas', 'Pastas do app', 'falha', `${faltam.length === 1 ? 'Falta a pasta' : 'Faltam as pastas'}: ${faltam.map((p) => p.nome).join(', ')}.`, { conserto: { id: 'criar_pastas', rotulo: faltam.length === 1 ? 'Criar a pasta' : 'Criar as pastas' }, detalhe: faltam.map((p) => p.caminho) });
  }
  function verPermissoes() {
    if (!tenta(() => fs.statSync(dados).isDirectory(), false)) return item('permissoes', 'Permissões', 'atencao', 'A pasta de dados ainda não existe; as permissões serão conferidas depois de criada.');
    const escreve = tenta(() => { const t = path.join(dados, `.saude-${process.pid}`); fs.writeFileSync(t, ''); fs.unlinkSync(t); return true; }, false);
    if (!escreve) return item('permissoes', 'Permissões', 'falha', 'O app não consegue gravar na própria pasta de dados.', { instrucao: `Dê ao seu usuário permissão de escrita na pasta ${dados} (clique direito na pasta › Propriedades › Permissões) e clique em "Verificar de novo".` });
    const aberta = plataforma !== 'win32' && (fs.statSync(dados).mode & 0o077) !== 0;
    if (aberta) return item('permissoes', 'Permissões', 'atencao', 'A pasta de dados do app pode ser lida por outros usuários deste computador.', { conserto: { id: 'fechar_permissoes', rotulo: 'Deixar a pasta só para você' } });
    return plataforma === 'win32'
      ? item('permissoes', 'Permissões', 'atencao', 'O app consegue gravar na pasta de dados. As permissões de acesso do Windows não foram verificadas automaticamente.', { instrucao: 'Em Propriedades da pasta › Segurança, confira se somente a sua conta e os administradores têm acesso.' })
      : item('permissoes', 'Permissões', 'ok', 'O app grava na pasta de dados, e só o seu usuário tem acesso a ela.');
  }
  function verDisco() {
    const alvo = tenta(() => fs.statSync(dados).isDirectory(), false) ? dados : path.dirname(dados);
    const s = tenta(() => fs.statfsSync(alvo), null);
    if (!s) return item('disco', 'Espaço em disco', 'atencao', 'Não consegui medir o espaço livre no disco.');
    const livreGib = (Number(s.bavail) * Number(s.bsize)) / GIB, txt = `${livreGib.toFixed(1).replace('.', ',')} GB livres`;
    if (livreGib < 0.5) return item('disco', 'Espaço em disco', 'falha', `O disco está quase cheio (${txt}). O app pode parar de gravar conversas.`, { instrucao: 'Libere espaço no disco (esvazie a lixeira e apague arquivos grandes que não usa) e clique em "Verificar de novo".', livre_gib: livreGib });
    if (livreGib < 2) return item('disco', 'Espaço em disco', 'atencao', `Pouco espaço em disco (${txt}). Baixar um modelo local não vai caber.`, { instrucao: 'Libere espaço no disco antes de baixar modelos ou guardar arquivos grandes.', livre_gib: livreGib });
    return item('disco', 'Espaço em disco', 'ok', `Há espaço de sobra (${txt}).`, { livre_gib: livreGib });
  }
  function verTerminal() {
    const t = terminal();
    if (!t) return item('terminal', 'Terminal', 'atencao', 'Não consegui identificar o terminal disponível.');
    return t.completo ? item('terminal', 'Terminal', 'ok', 'O terminal completo está disponível.')
      : item('terminal', 'Terminal', 'atencao', `Este computador usa o terminal em modo linha: ${t.limite}.`, { instrucao: plataforma === 'win32' ? 'Para a conversa e os arquivos isso não muda nada. O terminal completo no Windows depende de uma atualização futura do app.' : 'Para ter o terminal completo, peça a quem cuida do computador para instalar o programa "tmux". Para a conversa e os arquivos isso não muda nada.' });
  }
  async function verCofre(completo) {
    if (!cofre) return item('cofre', 'Cofre das chaves', 'atencao', 'Esta instância não tem cofre (modo só leitura).');
    if (!completo) return item('cofre', 'Cofre das chaves', 'ok', `Cofre em uso: ${cofre.nome}. O teste de guardar e ler roda em "Verificar de novo".`, { testado: false });
    const id = 'saude-sonda', valor = `sonda-${agora()}`, g = await cofre.guardar(id, valor), l = g.ok ? await cofre.ler(id) : g;
    await cofre.apagar(id);
    if (g.ok && l.ok && l.segredo === valor) return item('cofre', 'Cofre das chaves', 'ok', `O cofre guardou e devolveu um valor de teste (${cofre.nome}).`, { testado: true });
    return item('cofre', 'Cofre das chaves', 'falha', `O cofre não guardou o valor de teste: ${g.ok ? l.motivo : g.motivo}.`, { testado: true, instrucao: 'Desbloqueie o chaveiro do sistema (ele pede a senha do seu usuário) e clique em "Verificar de novo". Sem o cofre, o app não guarda chave de serviço de IA.' });
  }
  async function verMotor(completo) {
    if (primeira) {
      const m = primeira.motor();
      if (!m) return item('motor', 'Motor de IA', primeira.precisa() ? 'falha' : 'ok', primeira.precisa() ? 'Nenhum motor de IA foi escolhido ainda.' : 'O motor é o desta instalação (conferido na tela de modelos).',
        primeira.precisa() ? { instrucao: 'Termine a primeira conversa: ela pede um motor e testa para você.' } : {});
      if (!completo) { const t = primeira.estado().teste; return item('motor', 'Motor de IA', t?.ok ? 'ok' : 'atencao', t?.ok ? `Motor: ${m.nome}. O último teste passou.` : `Motor: ${m.nome}. Ainda sem teste que passou.`, { conserto: { id: 'testar_motor', rotulo: 'Testar o motor agora' } }); }
      const t = (await primeira.testar()).teste;
      return item('motor', 'Motor de IA', t.ok ? 'ok' : 'falha', t.frase, t.ok ? {} : { conserto: { id: 'testar_motor', rotulo: 'Testar de novo' }, instrucao: m.local ? `Abra o programa do motor local (${m.nome}) e teste de novo.` : 'Confira a sua internet e teste de novo. Se continuar, escolha outro motor em Configurações › Modelos e contas.' });
    }
    // Fora do assistente de primeira conversa (o caso comum de toda instalação já configurada): este item existe para dizer "há alguém que
    // responde agora?" — então mede de verdade, sem depender da primeira execução (D: achado "Motor de IA: certo sempre" da auditoria onda29d).
    if (!quemResponde) return item('motor', 'Motor de IA', 'atencao', 'Não consegui medir quem responde agora (esta instância não trouxe como verificar).');
    const q = await quemResponde();
    if (q?.modeloLocal) return item('motor', 'Motor de IA', 'ok', `Responde pelo modelo local carregado${q.modeloNome ? ` (${q.modeloNome})` : ''}.`);
    if (q?.assinatura) return item('motor', 'Motor de IA', 'ok', `Sem modelo local carregado: responde pela assinatura conectada (${q.assinatura}).`);
    if (q?.fonte) return item('motor', 'Motor de IA', 'ok', `Sem modelo local carregado: responde pela fonte "${q.fonte}".`);
    return item('motor', 'Motor de IA', 'falha', 'Ninguém responde agora: sem modelo local carregado, sem assinatura conectada e sem fonte ligada.',
      { instrucao: 'Carregue um modelo local, conecte uma assinatura ou ligue uma fonte em Configurações › Modelos e contas.' });
  }
  const verPonte = () => item('ponte', 'Serviço do app', 'ok', `O serviço local do app está respondendo (no ar há ${Math.max(1, Math.round((agora() - inicio) / 60000))} min, modo ${modo === 'portatil' ? 'deste computador' : modo}).`,
    reiniciar ? { conserto: { id: 'reiniciar', rotulo: 'Reiniciar o serviço' } } : {});

  /** `completo`: também testa o cofre (guarda, lê e apaga um valor) e o motor (uma pergunta de verdade). Na partida roda sem isso. */
  async function verificar({ completo = false } = {}) {
    const itens = [verPonte(), await verMotor(completo).catch((e) => item('motor', 'Motor de IA', 'falha', `O teste do motor falhou: ${String(e?.message || e).slice(0, 160)}`, { conserto: { id: 'testar_motor', rotulo: 'Testar de novo' } })),
      await verCofre(completo), verTerminal(), await verPastas(), verPermissoes(), verDisco(), await conferirPorta({ atual: porta, preferida: preferida(), livre })];
    if (areaTrabalho) { const a = areaTrabalho(); itens.push(item('area_trabalho', 'Pasta de trabalho', a.pronta ? 'ok' : 'atencao', a.pronta ? 'Pasta conferida.' : 'Prepare pela permissão junto ao compositor. ' + a.motivos.join('; '), { detalhe: [a.raiz] })); }
    const pior = itens.some((i) => i.estado === 'falha') ? 'falha' : itens.some((i) => i.estado === 'atencao') ? 'atencao' : 'ok';
    ultima = { em: new Date(agora()).toISOString(), completo, estado: pior, itens,
      frase: pior === 'ok' ? 'Está tudo funcionando.' : pior === 'atencao' ? 'Funciona, com pontos de atenção.' : 'Há algo que precisa de conserto.' };
    return ultima;
  }

  const CONSERTOS = {
    criar_pastas: () => { const feitas = []; for (const p of pastas()) if (!tenta(() => fs.statSync(p.caminho).isDirectory(), false)) { fs.mkdirSync(p.caminho, { recursive: true, mode: p.privada === false ? 0o755 : 0o700 }); feitas.push(p.nome); } return `pastas criadas: ${feitas.join(', ') || 'nenhuma faltava'}`; },
    fechar_permissoes: () => { fs.chmodSync(dados, 0o700); return 'a pasta de dados agora é só do seu usuário'; },
    fixar_porta: async () => { const p = porta || (await portaLivre(preferida())).porta; fs.mkdirSync(path.dirname(arquivoPorta), { recursive: true, mode: 0o700 }); fs.writeFileSync(arquivoPorta, JSON.stringify({ porta: p }), { mode: 0o600 }); return `a porta ${p} passa a ser a de sempre`; },
    testar_motor: async () => (await primeira.testar()).teste.frase,
    reiniciar: () => {
      if (!reiniciar) recusa(409, 'esta instância não foi aberta pelo app: feche e abra o app para reiniciar o serviço');
      if (!podeReiniciar()) recusa(409, 'há um turno em curso; aguarde antes de reiniciar');
      setTimeout(() => { if (podeReiniciar()) reiniciar(); }, 400).unref?.();
      return 'o serviço vai reiniciar em instantes; a janela recarrega sozinha';
    },
  };
  async function consertar(c = {}) {
    if (!Object.hasOwn(CONSERTOS, c.id ?? '') || (c.id === 'testar_motor' && !primeira)) recusa(400, 'conserto desconhecido');
    const feito = await CONSERTOS[c.id]();
    return { feito: `Saúde: ${feito}`, ...(c.id === 'reiniciar' ? {} : { saude: await verificar({ completo: false }) }) };
  }
  return { verificar, consertar, ultima: () => ultima, preferida, doApp };
}

export const P = '/api/k/o2/saude';
export function registrar(roteador, saude) {
  // retomada 18/11: medir na hora (leve: sem pergunta ao motor nem teste do cofre). A foto da partida ficava velha e dizia "nenhum motor escolhido" depois do primeiro acesso.
  roteador.leitura(`${P}/estado`, async () => saude.verificar());
  roteador.escrita(`${P}/verificar`, async () => ({ feito: 'Saúde: verificação completa', saude: await saude.verificar({ completo: true }) }));
  roteador.escrita(`${P}/consertar`, (c) => saude.consertar(c));
  return saude;
}

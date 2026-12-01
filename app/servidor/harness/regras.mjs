// Harness (D492, onda 2) · REGRAS "Sempre": permissão durável, presa à ferramenta + alvo exato, com validade obrigatória, teto
// de usos por 24 h, janela de arrependimento e registro de cada uso. Arquivo só de acréscimo (`regras.jsonl`, 0600), fora da
// pasta-raiz de escrita. Regra não se edita: mudou ferramenta ou alvo, é regra nova (a `chave` é o sha dos dois).
// Desenho da casa: o "allow-always" do OpenClaw só foi visto em esquema e documentação; o que vale aqui é o que o teste prova.
// Nada aqui decide sozinho: quem cria, revoga e confere é a tela (harness.mjs); quem usa é o servidor, depois da jaula.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { sha, recusa } from '../onda2/comum.mjs';

// Classes de ação (OB4 parte P): o servidor decide a classe a partir do nome da ferramenta, por lista fechada.
// Ferramenta desconhecida = "gravar_aqui". A classe vai no pedido de aprovação e na regra; a regra só casa dentro da mesma classe.
export const CLASSES = Object.freeze(['ler', 'gravar_aqui', 'apagar', 'enviar_fora', 'publicar', 'dinheiro', 'credencial']);
const FERRAMENTA_CLASSE = Object.freeze({
 ler_arquivo: 'ler', sessao_ler: 'ler', quadro: 'ler', decisoes: 'ler', agentes: 'ler', motor: 'ler', terminal_ler: 'ler', terminal_listar: 'ler',
 gravar_arquivo: 'gravar_aqui', editar_arquivo: 'gravar_aqui', mover_arquivo: 'gravar_aqui', criar_pendencia: 'gravar_aqui', propor_memoria: 'gravar_aqui', propor_plano: 'gravar_aqui', tarefas: 'gravar_aqui', contexto: 'gravar_aqui', instalar_skill: 'gravar_aqui',
 apagar_arquivo: 'apagar', remover_pendencia: 'apagar',
 terminal_enviar: 'enviar_fora', terminal_abrir: 'enviar_fora', rodar_comando: 'enviar_fora',
 publicar: 'publicar', deploy: 'publicar',
 pagar: 'dinheiro', comprar: 'dinheiro', transferir: 'dinheiro',
 trocar_senha: 'credencial', criar_chave: 'credencial', revogar_chave: 'credencial', login: 'credencial',
});
export const classeDe = (ferramenta) => FERRAMENTA_CLASSE[ferramenta] || 'gravar_aqui';
// Botões permitidos por classe (OB4): dinheiro e credencial só têm uma_vez e negar; apagar e enviar_fora não têm sempre sem validade.
export const ESCOLHAS_POR_CLASSE = Object.freeze({
 ler: ['negar', 'uma_vez', 'sessao', 'sempre'],
 gravar_aqui: ['negar', 'uma_vez', 'sessao', 'sempre'],
 apagar: ['negar', 'uma_vez', 'sessao'], // sempre só com validade (já é obrigatória em regras.mjs)
 enviar_fora: ['negar', 'uma_vez', 'sessao'],
 publicar: ['negar', 'uma_vez', 'sessao'],
 dinheiro: ['negar', 'uma_vez'],
 credencial: ['negar', 'uma_vez'],
});
export const escolhasDaClasse = (classe, validasPadrao) => {
 const lista = ESCOLHAS_POR_CLASSE[classe] || ESCOLHAS_POR_CLASSE.gravar_aqui;
 return validasPadrao.filter((e) => lista.includes(e));
};

// OB4 parte P, item 4: chave "Perguntar tudo" desliga todas as regras sem apagá-las.
// E1: estado é o ÚLTIMO evento `perguntar_tudo` no mesmo JSONL de regras (appendFileSync). Sem arquivo separado.
// A tela liga/desliga via rota; a leitura varre o JSONL e pega o último evento desse tipo.
export const lerPerguntarTudo = (arquivoRegras) => {
 let bruto = '';
 try { bruto = fs.readFileSync(arquivoRegras, 'utf8'); } catch { return false; }
 let ativo = false;
 for (const linha of bruto.split('\n')) {
 if (!linha) continue;
 let o = null;
 try { o = JSON.parse(linha); } catch { continue; }
 if (o?.tipo === 'perguntar_tudo') ativo = !!o.ativo;
 }
 return ativo;
};
export const setPerguntarTudo = (arquivoRegras, ativo, agora = Date.now) => {
 fs.mkdirSync(path.dirname(arquivoRegras), { recursive: true, mode: 0o700 });
 fs.appendFileSync(arquivoRegras, JSON.stringify({ tipo: 'perguntar_tudo', ativo: !!ativo, quando: agora(), origem: 'tela' }) + '\n', { mode: 0o600 });
};

export const LIMITES_REGRA = Object.freeze({
  validadePadraoMs: 8 * 3600_000, validadeMinMs: 60_000, validadeMaxMs: 7 * 86_400_000, // padrão curto; máximo fixo no código
  tetoDiaPadrao: Object.freeze({ gravar_arquivo: 10, criar_pendencia: 5, propor_memoria: 5, instalar_skill: 5 }), tetoDiaMax: 50,
  arrependimentoMs: 2 * 60_000, // regra nova não vale antes disto; nem a tela encurta
  dia: 86_400_000, vigentes: 50 });
export const ALVOS = Object.freeze({ gravar_arquivo: ['arquivo', 'pasta'], criar_pendencia: ['ferramenta'], propor_memoria: ['ferramenta'] });
export const chaveRegra = (r) => sha(JSON.stringify([r.ferramenta, r.alvo?.tipo ?? null, r.alvo?.caminho ?? null]));
const dentro = (p, base) => p.startsWith(base + path.sep);
const horas = (ms) => (ms % 3600_000 === 0 ? `${ms / 3600_000} h` : ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);
// Os nomes que a pessoa lê são os da tela: "gravar arquivo", "conversa", "Precisa de você". O nome técnico fica no campo `ferramenta` da regra.
export const NOME_FERRAMENTA = Object.freeze({ gravar_arquivo: 'gravar arquivo', criar_pendencia: 'criar pendência', propor_memoria: 'propor memória' });
const ALVO_TXT = { arquivo: (a) => `só o arquivo ${a.caminho} (o conteúdo de cada escrita NÃO será mostrado antes; ficam a versão anterior e o Desfazer turno)`,
  pasta: (a) => `qualquer arquivo de texto dentro da pasta ${a.caminho}${path.sep} (o conteúdo de cada escrita NÃO será mostrado antes)`,
  ferramenta: (a, nome) => `todo pedido para ${nome} (o texto de cada um NÃO será mostrado antes)` };

export function criarRegras({ arquivo, agora = Date.now, limites = {} }) {
  const L = { ...LIMITES_REGRA, ...limites }, regras = new Map();
  let bruto = '';
  try { bruto = fs.readFileSync(arquivo, 'utf8'); } catch { /* ainda não há regra */ }
  for (const l of bruto.split('\n')) {
    let o = null;
    try { o = JSON.parse(l); } catch { continue; }
    const r = regras.get(o?.id);
    // linha de regra cuja chave não bate com ferramenta + alvo (mexida à mão) nunca vale: fica no histórico como adulterada
    if (o?.tipo === 'regra' && !r) regras.set(o.id, { ...o, usos: [], revogada: null, conferida: null, adulterada: o.chave !== chaveRegra(o) || !ALVOS[o.ferramenta]?.includes(o.alvo?.tipo) });
    else if (o?.tipo === 'uso' && r) r.usos.push(o);
    else if (o?.tipo === 'revogacao' && r) r.revogada ??= { em: o.em, por: o.por };
    else if (o?.tipo === 'conferida' && r) r.conferida ??= o.em;
  }
  const grava = (o) => {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
    fs.appendFileSync(arquivo, JSON.stringify(o) + '\n', { mode: 0o600 });
    return o;
  };
  const estado = (r, t) => (r.adulterada ? 'adulterada' : r.revogada ? 'revogada' : t >= r.expira ? 'vencida' : t < r.vale_de ? 'aguardando' : 'vigente');
  const usos24 = (r, t) => r.usos.filter((u) => u.em > t - L.dia).length;
  const casa = (r, ferramenta, caminho) => r.ferramenta === ferramenta && (r.alvo.tipo === 'ferramenta' ? true
    : typeof caminho === 'string' && (r.alvo.tipo === 'arquivo' ? caminho === r.alvo.caminho : dentro(caminho, r.alvo.caminho)));
  const vista = (r, t) => ({ id: r.id, ferramenta: r.ferramenta, alvo: r.alvo, origem: r.origem, criada: r.criada, vale_de: r.vale_de, expira: r.expira, teto_dia: r.teto_dia,
    estado: estado(r, t), usos: r.usos.length, usos_24h: usos24(r, t), ultimo_uso: r.usos.at(-1)?.em ?? null, revogada: r.revogada, conferida: r.conferida, resumo: r.resumo });
  const pega = (id) => regras.get(String(id)) ?? recusa(404, 'regra não existe');
  const revoga = (r, por) => { if (!r.revogada && !r.adulterada && agora() < r.expira) r.revogada = (({ em }) => ({ em, por }))(grava({ tipo: 'revogacao', id: r.id, em: agora(), por })); };
  return {
    limites: L, arquivo,
    // Só confere forma e tetos e monta o TEXTO EXATO que o Fábio confirma. O alvo já chega resolvido e conferido pelo harness
    // (caminho real, dentro da raiz, fora dos proibidos). A validade entra como duração: o texto não muda entre os dois tempos.
    propor({ ferramenta, alvo, validadeMs = L.validadePadraoMs, tetoDia = L.tetoDiaPadrao[ferramenta] }) {
      if (!ALVOS[ferramenta]?.includes(alvo?.tipo)) recusa(400, 'regra: alvo não aceito para esta ferramenta');
      if (alvo.tipo !== 'ferramenta' && (typeof alvo.caminho !== 'string' || !path.isAbsolute(alvo.caminho) || /[*?[\]{}\u0000-\u001f]/.test(alvo.caminho))) recusa(400, 'regra: o alvo é um caminho exato, sem curinga');
      if (!Number.isInteger(validadeMs) || validadeMs < L.validadeMinMs || validadeMs > L.validadeMaxMs) recusa(400, `regra: validade obrigatória, de ${horas(L.validadeMinMs)} a ${horas(L.validadeMaxMs)}`);
      if (!Number.isInteger(tetoDia) || tetoDia < 1 || tetoDia > L.tetoDiaMax) recusa(400, `regra: teto de usos por 24 h de 1 a ${L.tetoDiaMax}`);
      if ([...regras.values()].filter((r) => ['aguardando', 'vigente'].includes(estado(r, agora()))).length >= L.vigentes) recusa(409, `já há ${L.vigentes} regras em vigor: revogue alguma`);
      const a = alvo.tipo === 'ferramenta' ? { tipo: 'ferramenta' } : { tipo: alvo.tipo, caminho: alvo.caminho };
      const nome = NOME_FERRAMENTA[ferramenta] ?? ferramenta;
      const resumo = [`Criar regra "Sempre" para ${nome} (os próximos pedidos que casarem com o alvo NÃO pedem aprovação):`, `Alvo: ${ALVO_TXT[a.tipo](a, nome)}`,
        `Validade: ${horas(validadeMs)} a partir da criação; depois some sozinha`, `Teto: ${tetoDia} uso${tetoDia === 1 ? '' : 's'} a cada 24 h`,
        `Começa a valer ${horas(L.arrependimentoMs)} depois de criada; nesse intervalo aparece em "Precisa de você" para você conferir (janela de arrependimento)`,
        'Não vale em conversa que leu conteúdo de fora, em caminho proibido, nem para escrita fora de um plano aprovado em vigor.', 'Revogar: Configurações › Regras.'].join('\n');
      return { ferramenta, alvo: a, validadeMs, tetoDia, resumo };
    },
    criar(prop, origem) {
      const t = agora(), r = { tipo: 'regra', id: 'r_' + crypto.randomBytes(8).toString('hex'), ferramenta: prop.ferramenta, alvo: prop.alvo, origem, criada: t,
        vale_de: t + L.arrependimentoMs, expira: t + prop.validadeMs, teto_dia: prop.tetoDia, resumo: prop.resumo };
      r.chave = chaveRegra(r);
      regras.set(r.id, { ...grava(r), usos: [], revogada: null, conferida: null, adulterada: false });
      return vista(regras.get(r.id), t);
    },
    // A regra que cobre ESTE pedido agora, ou null. `esgotada` = casou, mas o teto das últimas 24 h já foi usado (o cartão volta).
    casar({ ferramenta, caminho = null }) {
      const t = agora(), boas = [...regras.values()].filter((r) => estado(r, t) === 'vigente' && casa(r, ferramenta, caminho));
      const livre = boas.find((r) => usos24(r, t) < r.teto_dia);
      return livre ? { regra: vista(livre, t) } : boas.length ? { esgotada: vista(boas[0], t) } : null;
    },
    usar(id, onde) {
      const r = pega(id), t = agora();
      if (estado(r, t) !== 'vigente' || usos24(r, t) >= r.teto_dia) recusa(409, 'a regra não vale mais para este uso');
      r.usos.push(grava({ tipo: 'uso', id: r.id, em: t, ...onde }));
    },
    revogar(id, por) { const r = pega(id); revoga(r, por); return vista(r, agora()); },
    conferir(id) { const r = pega(id); r.conferida ??= grava({ tipo: 'conferida', id: r.id, em: agora() }).em; return vista(r, agora()); },
    ver: (id) => { const r = regras.get(String(id)); return r ? vista(r, agora()) : null; },
    // Vigentes (inclui as que ainda aguardam a janela) e histórico (vencidas, revogadas, adulteradas). Vencer não grava linha: sai do relógio.
    listar() {
      const t = agora(), todas = [...regras.values()].map((r) => vista(r, t)).sort((a, b) => b.criada - a.criada), viva = (r) => ['aguardando', 'vigente'].includes(r.estado);
      return { vigentes: todas.filter(viva), historico: todas.filter((r) => !viva(r)) };
    },
    aConferir() { const t = agora(); return [...regras.values()].filter((r) => !r.conferida && ['aguardando', 'vigente'].includes(estado(r, t))).map((r) => vista(r, t)); },
  };
}

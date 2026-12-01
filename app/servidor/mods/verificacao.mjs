// Mesmo analisador de integrações: nenhuma regra de injeção é copiada aqui.
import { analisar } from '../conexoes/verificacao.mjs';
import { recusa } from '../onda2/comum.mjs';

export function verificarTexto(nome, texto) {
  const r = analisar({ pedido: { tipo: 'api' }, recursos: [{ nome, descricao: texto }], quarentena: 'Somente texto. Nenhum programa foi executado.' });
  r.cartao = { ...r.cartao, o_que_e: nome, pode_ler: 'Texto disponível na conversa após sua confirmação.', pode_mudar: 'Somente este conteúdo no app.', para_onde: 'Nenhum programa ou conexão é ativado.' };
  return r;
}

export function verificarMod(bruto) {
  let dado;
  try { dado = JSON.parse(bruto); } catch { recusa(422, 'O arquivo não é um manifesto válido.'); }
  const textos = [];
  const anda = (v) => {
    if (typeof v === 'string') textos.push(v);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { textos.push(k); anda(x); }
  };
  anda(dado);
  const r = analisar({ pedido: { tipo: 'api' }, recursos: [{ nome: 'Manifesto do mod', descricao: textos.join('\n') }],
    quarentena: 'Somente texto inspecionado. Nenhum código foi executado.' });
  r.cartao = { ...r.cartao, o_que_e: 'Mod com comportamento declarado e componentes do app.',
    pode_ler: 'Só as leituras de painel declaradas, dentro da lista do app.',
    pode_mudar: 'Lembretes, comandos de mensagem e exigências de confirmação. Não libera ferramentas bloqueadas.',
    para_onde: 'Não abre rede nem executa código próprio.',
    desfecho: r.veredito === 'nao_ligo' ? 'Não ligo.' : r.veredito === 'com_limites' ? 'Pode ligar com limites.' : 'Pode ligar.' };
  return r;
}

export function exigeModVerificado(bruto) {
  const verificacao = verificarMod(bruto);
  // Esta versão declarativa não tem risco alto anulável. Não há atalho por campo do cliente.
  if (verificacao.veredito === 'nao_ligo') recusa(422, 'Este mod foi recusado pela verificação.', { verificacao });
  return verificacao;
}

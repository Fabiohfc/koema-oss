// Achado do teste no Windows real (maquina-b, r17, 28/11): quem só tem assinatura (sem modelo local) calculou um CNPJ; a resposta trouxe o
// número completo, a conversa ficou confidencial (assinaturas.mjs:27, detectar) e o turno seguinte ("Conecta com a minha Alexa") foi recusado
// com a orientação "Escolha um modelo local" — saída que essa pessoa não tem. A trava continua igual (o conteúdo reservado não sai);
// muda só a orientação: oferecer também a conversa nova, onde o reservado não entra.
import test from 'node:test';
import assert from 'node:assert/strict';
import { classificarFalha } from '../servidor/harness/falhas.mjs';
import { RECUSA_CONFIDENCIAL, trava } from '../servidor/assinaturas/assinaturas.mjs';

test('conversa confidencial: a trava continua valendo para CNPJ em qualquer mensagem do histórico', () => {
  const t = trava({ mensagens: [{ role: 'user', content: 'Calcule os dígitos do CNPJ 11.222.333/0001-__' },
    { role: 'assistant', content: 'O CNPJ fica 11.222.333/0001-81.' }, { role: 'user', content: 'Conecta com a minha Alexa' }] });
  assert.equal(t.confidencial, true);
  assert.deepEqual(t.tipos, ['cnpj']);
});

test('conversa confidencial: a orientação oferece modelo local OU conversa nova (quem só tem assinatura não fica sem saída)', () => {
  const f = classificarFalha(new Error(RECUSA_CONFIDENCIAL));
  assert.equal(f.tipo, 'privacidade');
  assert.match(f.orientacao, /modelo local/);
  assert.match(f.orientacao, /conversa nova/i, `orientação sem a saída da conversa nova: ${f.orientacao}`);
  assert.match(f.orientacao, /fica nesta conversa|continua nesta conversa|não vai para a conversa nova/i);
});

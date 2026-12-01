// Achado do teste no Windows real (maquina-b, r19, 28/11): com a janela minimizada o cartão de aprovação não é desenhado e vence em 5 min
// sem aviso ("negado por prazo", visto 2x). Com cartão pendente e a janela fora de foco, o app pisca na barra e avisa UMA vez pelo sistema.
import assert from 'node:assert/strict';
import test from 'node:test';
import { avisaCartao } from './atencao.ts';

function janela(focada: boolean) {
    const piscadas: boolean[] = [];
    return { piscadas, isFocused: () => focada, flashFrame: (x: boolean) => { piscadas.push(x); } };
}
function avisos() {
    const vistos: { title: string; body: string }[] = [];
    return { vistos, Notificacao: class { constructor(o: { title: string; body: string }) { vistos.push(o); } show() {} } };
}

test('cartão pendente com a janela fora de foco: pisca na barra e avisa uma vez só', () => {
    const w = janela(false), n = avisos(), estado = { avisado: false };
    avisaCartao(w, true, n.Notificacao, estado);
    avisaCartao(w, true, n.Notificacao, estado);
    assert.deepEqual(w.piscadas, [true, true]);
    assert.equal(n.vistos.length, 1, 'a notificação não se repete enquanto o mesmo cartão espera');
    assert.match(n.vistos[0].body, /aprova/i);
    assert.match(n.vistos[0].body, /5 min/);
});

test('cartão pendente com a janela em foco: nada (o cartão já está na tela)', () => {
    const w = janela(true), n = avisos();
    avisaCartao(w, true, n.Notificacao, { avisado: false });
    assert.deepEqual(w.piscadas, []);
    assert.equal(n.vistos.length, 0);
});

test('cartão respondido ou vencido: para de piscar e o próximo cartão volta a avisar', () => {
    const w = janela(false), n = avisos(), estado = { avisado: false };
    avisaCartao(w, true, n.Notificacao, estado);
    avisaCartao(w, false, n.Notificacao, estado);
    avisaCartao(w, true, n.Notificacao, estado);
    assert.deepEqual(w.piscadas, [true, false, true]);
    assert.equal(n.vistos.length, 2);
});

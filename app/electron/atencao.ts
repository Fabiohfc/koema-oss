// Cartão de aprovação pendente com a janela fora de foco (minimizada não desenha o cartão): pisca na barra e avisa uma vez pelo sistema.
type Janela = { isFocused(): boolean; flashFrame(x: boolean): void };
type Notificacao = new (o: { title: string; body: string }) => { show(): void };

export function avisaCartao(w: Janela, pendente: boolean, Notificacao: Notificacao, estado: { avisado: boolean }) {
    if (!pendente) { estado.avisado = false; w.flashFrame(false); return; }
    if (w.isFocused()) return;
    w.flashFrame(true);
    if (!estado.avisado) { estado.avisado = true; new Notificacao({ title: 'Koema', body: 'Há um cartão de aprovação esperando você. Sem resposta, ele vence em 5 min.' }).show(); }
}

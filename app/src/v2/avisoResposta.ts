// Onda 18d (P0-1) · aviso de resposta concluída: notificação do sistema e/ou som curto, conforme as preferências.
// Puro (sem import): a conversa e o teste usam ESTE arquivo. Só avisa quando o app não está à vista (janela escondida ou sem foco).
export type AvisoPrefs = { notifDesktop: boolean; notifSom: boolean };
export type AvisoAmbiente = { escondido: boolean; comFoco: boolean; Notificacao?: { permission: string; requestPermission?: () => Promise<string> } & (new (titulo: string, op?: { body?: string; silent?: boolean }) => unknown); som?: () => void };

/** Devolve o que fez (para o teste e para o registro): 'em foco' | lista do que tocou/mostrou. */
export function avisaRespostaConcluida(titulo: string, p: AvisoPrefs, amb: AvisoAmbiente): string[] {
    if (!amb.escondido && amb.comFoco) return ['em foco'];
    const feito: string[] = [];
    if (p.notifDesktop && amb.Notificacao) {
        if (amb.Notificacao.permission === 'granted') { new amb.Notificacao('Koema: resposta pronta', { body: titulo.slice(0, 120), silent: true }); feito.push('notificacao'); }
        else if (amb.Notificacao.permission === 'default') { void amb.Notificacao.requestPermission?.(); feito.push('pediu permissao'); }
        else feito.push('notificacao bloqueada pelo sistema');
    }
    if (p.notifSom && amb.som) { amb.som(); feito.push('som'); }
    return feito;
}

/** Bipe curto (880 Hz, 150 ms) pelo próprio navegador: sem arquivo de som. */
export function bipe() {
    try {
        const C = (window as unknown as { AudioContext?: typeof AudioContext }).AudioContext;
        if (!C) return;
        const ctx = new C(), o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = 880; g.gain.value = 0.08; o.connect(g); g.connect(ctx.destination);
        o.onended = () => { void ctx.close(); };
        o.start(); o.stop(ctx.currentTime + 0.15);
    } catch { /* sem áudio: fica só a notificação */ }
}

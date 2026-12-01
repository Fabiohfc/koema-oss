/** Limita a leitura inteira, inclusive corpo JSON e eventual renovação do token. */
export async function leituraComPrazo<T>(ler: (sinal: AbortSignal) => Promise<T>, prazoMs = 15000, externo?: AbortSignal): Promise<T> {
    const controle = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancela = () => {};
    const limite = new Promise<never>((_, rejeita) => {
        cancela = () => { controle.abort(); rejeita(new Error('Leitura cancelada.')); };
        if (externo?.aborted) cancela();
        else externo?.addEventListener('abort', cancela, { once: true });
        timer = setTimeout(() => { controle.abort(); rejeita(new Error('A leitura demorou demais. Tente de novo.')); }, prazoMs);
    });
    try { return await Promise.race([limite, ler(controle.signal)]); }
    finally { clearTimeout(timer); externo?.removeEventListener('abort', cancela); }
}

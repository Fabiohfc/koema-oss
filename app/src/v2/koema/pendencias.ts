/** Identificadores são endereços, não títulos para a pessoa. */
export function nomeDaConversa(titulo?: string | null, tituloGuardado?: string | null): string {
    const legivel = (s?: string | null) => {
        const t = s?.trim();
        return t && !/^(?:(?:conversa|sessão)\s+)?(?:s_[a-f0-9]+|[a-f0-9]{16,}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(t) ? t : '';
    };
    return legivel(titulo) || legivel(tituloGuardado) || 'Conversa com a Koema';
}

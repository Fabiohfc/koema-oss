const LIMITE_CREATE_PROCESS = 32_767;
const RESERVA_CREATE_PROCESS = 256;

function citaArgumentoCmd(valor) {
    const texto = String(valor ?? '');
    if (!/[\s"&<>|^%]/.test(texto))
        return texto;
    const escapado = texto.replace(/"/g, '""').replace(/%/g, '"^%"');
    return `"${escapado}"`;
}

export function checkWindowsCmdShimCommandLineSize(def, resolvedBin, args) {
    if (!def || typeof def.maxPromptArgBytes !== 'number')
        return null;
    if (typeof resolvedBin !== 'string' || !/\.(bat|cmd)$/i.test(resolvedBin))
        return null;
    const argList = Array.isArray(args) ? args : [];
    const inner = [resolvedBin, ...argList].map(citaArgumentoCmd).join(' ');
    const commandLineLength = 'cmd.exe /d /s /c '.length + inner.length + 2;
    const limit = LIMITE_CREATE_PROCESS - RESERVA_CREATE_PROCESS;
    if (commandLineLength <= limit)
        return null;
    return {
        code: 'AGENT_PROMPT_TOO_LARGE',
        message: `${def.name} on Windows runs through a .cmd shim and this run's prompt would expand past the ` +
            `CreateProcess command-line limit after cmd.exe quote-doubling (${commandLineLength} > ${limit} chars). ` +
            'Reduce quote-heavy content in the selected skills/design-system context, shorten the conversation, or ' +
            'pick an adapter with stdin support.',
        commandLineLength,
        limit,
    };
}

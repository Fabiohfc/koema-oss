// Onda 18d (P0-1) · "Iniciar com o sistema" no Linux: um arquivo .desktop em ~/.config/autostart (padrão XDG; o
// app.setLoginItemSettings do Electron não faz nada no Linux). Só builtins do Node: o teste importa este arquivo direto.
// Desligar só apaga o arquivo se ele for nosso (marca X-Koema-Canvas=1): um .desktop de mesmo nome feito à mão fica.
import fs from 'node:fs';
import path from 'node:path';

export const arquivoAutostart = (home: string) => path.join(home, '.config', 'autostart', 'koema-canvas.desktop');
// Exec do .desktop: caminho com espaço vai entre aspas; ", `, $ e \ escapados (Desktop Entry Spec, "The Exec key").
const execDesktop = (p: string) => (/[\s"`$\\]/.test(p) ? `"${p.replace(/(["`$\\])/g, '\\$1')}"` : p);
export const conteudoAutostart = (exec: string) =>
    `[Desktop Entry]\nType=Application\nName=Koema\nComment=Abre a Koema ao entrar na sessão\nExec=${execDesktop(exec)}\nIcon=koema-canvas\nTerminal=false\nX-GNOME-Autostart-enabled=true\nX-Koema-Canvas=1\n`;

export function estadoAutostart(home: string) {
    const arquivo = arquivoAutostart(home);
    let t: string | null = null;
    try { t = fs.readFileSync(arquivo, 'utf8'); } catch { /* sem arquivo: desligado */ }
    const nosso = !!t && /^X-Koema-Canvas=1$/m.test(t);
    return { ligado: nosso && !/^X-GNOME-Autostart-enabled=false$/m.test(t!) && !/^Hidden=true$/m.test(t!), arquivo, nosso, existe: t != null };
}

export function gravaAutostart(home: string, ligar: boolean, exec: string) {
    const e = estadoAutostart(home);
    if (ligar) {
        if (e.existe && !e.nosso) throw new Error('já existe um koema-canvas.desktop feito por outra pessoa na pasta de início automático: nada foi trocado');
        fs.mkdirSync(path.dirname(e.arquivo), { recursive: true });
        const tmp = `${e.arquivo}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, conteudoAutostart(exec), { mode: 0o644 });
        fs.renameSync(tmp, e.arquivo);
    } else if (e.nosso) fs.unlinkSync(e.arquivo);
    return estadoAutostart(home);
}

"""18/11 (pendência 5 do bastão): sessão de agente (processo `claude`) trabalhando, SEM fala narrada na tela, só a moldura e a barra do mod.
Na TELA, Agentes › Sala, a linha dela não pode mostrar a barra ("Review Audit Board", "$20") como "o que faz agora".
Mundo sintético: tmux PRÓPRIO do teste (KOEMA_UI_TMUX_FRENTES) com 1 sessão cujo processo se chama `claude` (script sintético; nada do
Claude real roda), pulso "busy" em <casa_ensaio>/.koema/atividade. Nada do dono é lido.
Uso: R10_DIR=... R10_TMUX_DIR=... KOEMA_PRINTS=... python3 teste/sala_barra_tela.py
"""
import json, os, subprocess, time, uuid
from pathlib import Path
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3494, 3495, 9753
T.B = f"http://127.0.0.1:{T.PONTE}"
SOCK = {}


def antes(e):
    sock = f"{e.PR}/frentes.sock"; SOCK["s"] = sock
    casa = Path(e.DADOS) / "casa_ensaio"; (casa / ".claude/sessions").mkdir(parents=True, exist_ok=True); (casa / ".koema/atividade").mkdir(parents=True, exist_ok=True)
    (Path(e.PR) / "terminais/frentes_2026-11-18").mkdir(parents=True, exist_ok=True)
    bindir = Path(e.PR) / "bin"; bindir.mkdir(exist_ok=True)
    falso = bindir / "claude"  # o nome do processo é o que o app lê como comando da sessão
    falso.write_text("#!/bin/bash\nprintf '╭──────────╮\\n│ >        │\\n╰──────────╯\\n  full  $20.  last  1h  Review  Audit  Board  Details [-]\\n'\nexec -a claude sleep 3600\n")  # argv0 'claude': é o que o tmux lê
    falso.chmod(0o755)
    subprocess.run(["tmux", "-S", sock, "new-session", "-d", "-s", "k-c8b", "-x", "120", "-y", "30", str(falso)], check=True)
    time.sleep(1)
    pid = subprocess.run(["tmux", "-S", sock, "display", "-p", "-t", "=k-c8b:", "#{pane_pid}"], capture_output=True, text=True).stdout.strip()
    cmd = subprocess.run(["tmux", "-S", sock, "display", "-p", "-t", "=k-c8b:", "#{pane_current_command}"], capture_output=True, text=True).stdout.strip()
    sid = str(uuid.uuid4())
    (casa / ".claude/sessions" / f"{pid}.json").write_text(json.dumps({"sessionId": sid, "cwd": "/casa", "kind": "interactive"}))
    agora = int(time.time() * 1000)
    (casa / ".koema/atividade" / f"claude-{sid}.json").write_text(json.dumps({"source": "Claude", "state": "busy", "cwd": "/casa", "doing": "Bash: sleep 10",
                                                                            "since": str(agora - 60_000), "updatedAt": str(agora)}))
    T.confere("preparo: a sessão sintética roda com o processo 'claude'", cmd == "claude", cmd)


try:
    with T.ensaio("sala_barra", antes=antes, inspeciona_casa=False,
                  amb={"KOEMA_UI_TMUX_FRENTES": "{PR}/frentes.sock", "KOEMA_UI_FRENTES_DIR": "{PR}/terminais"}) as e:
        pg, confere, espera = e.pg, T.confere, T.espera
        pg.goto(f"{T.B}/#/agentes"); pg.wait_for_timeout(2500)
        pg.get_by_text("Sala", exact=True).first.click()
        lista = pg.locator("[data-sala]")
        confere("a sessão sintética aparece na Sala, trabalhando", espera(lambda: "trabalhando" in lista.inner_text(), 25), lista.inner_text()[:400])
        pg.wait_for_timeout(1500); e.foto("sessao_agente_so_barra", larguras=((1280, 820),))
        tela = pg.locator("body").inner_text()
        confere("a barra do mod NÃO vira 'o que faz agora' em lugar nenhum da tela", "Review" not in tela and "$20" not in tela, tela[:600])
        confere("o comando cru do pulso NÃO aparece", "sleep 10" not in tela)
        confere("estado trabalhando escrito na linha", "trabalhando" in lista.inner_text(), lista.inner_text()[:400])
finally:
    if SOCK.get("s"): subprocess.run(["tmux", "-S", SOCK["s"], "kill-server"], capture_output=True)

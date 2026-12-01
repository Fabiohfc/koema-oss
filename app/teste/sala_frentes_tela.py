"""18/11 (auditoria da foto da Sala): na TELA, Agentes › Sala › "Toda a Sala" mostra as 4 frentes, paradas incluídas, cada uma com o
estado certo e "o que faz agora" em frase de gente (assunto da ordem escrita ou última fala), nunca o comando cru do pulso.
Mundo sintético: um tmux PRÓPRIO do teste (KOEMA_UI_TMUX_FRENTES) com 4 sessões que imitam o Claude Code (fala, "✻ done", barra de mod),
pulsos em <casa_ensaio>/.koema/atividade e ordens em <PR>/terminais/frentes_<data>/<nome>.md. Nada do dono é lido.
Uso: KOEMA_TESTE_SERVIDOR=<servidor do pacote> R10_DIR=... R10_TMUX_DIR=... KOEMA_PRINTS=... python3 teste/sala_frentes_tela.py
"""
import json, os, re, subprocess, uuid
from pathlib import Path
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3491, 3492, 9751
T.B = f"http://127.0.0.1:{T.PONTE}"
LARGURAS = ((1280, 820),)
# nome, estado do pulso, comando cru do pulso (não pode aparecer), fala na tela, tem ordem escrita?
FRENTES = [("app", "busy", "Bash: sleep 10; T=$(curl -s -m 5 http://127.0.0.1:3030/)", "Rodando a suíte do app", True),
           ("modelos", "idle", "Read: /home/x/modelos/VENCEDOR.md", "Fila vazia, medindo o controle agora.", True),
           ("orcamento-bp", "idle", "Edit: gera_envelope_v12.py", "Planilha v12 gravada e conferida.", True),
           ("principal", "idle", "mcp__koema-kernel__koema_quadro", "Ainda pendente no painel: uma decisão de P&D.", False)]
ASSUNTO = {"app": "app Koema", "modelos": "modelos locais", "orcamento-bp": "Orçamento 2027 + BP"}
SOCK = {}


def antes(e):
    sock = f"{e.PR}/frentes.sock"; SOCK["s"] = sock
    casa = Path(e.DADOS) / "casa_ensaio"; (casa / ".claude/sessions").mkdir(parents=True, exist_ok=True); (casa / ".koema/atividade").mkdir(parents=True, exist_ok=True)
    ordens = Path(e.PR) / "terminais/frentes_2026-11-18"; ordens.mkdir(parents=True, exist_ok=True)
    for nome, estado, comando, fala, tem_ordem in FRENTES:
        roteiro = f"printf '● {fala}\\n✻ Baked for 1m 2s · done\\n● full  $20.  last  1h  Review  Audit  Board  Details [-]\\n'; sleep 3600"
        subprocess.run(["tmux", "-S", sock, "new-session", "-d", "-s", nome, "-x", "120", "-y", "30", "bash", "-c", roteiro], check=True)
        pid = subprocess.run(["tmux", "-S", sock, "display", "-p", "-t", f"={nome}:", "#{pane_pid}"], capture_output=True, text=True).stdout.strip()
        sid = str(uuid.uuid4())
        (casa / ".claude/sessions" / f"{pid}.json").write_text(json.dumps({"sessionId": sid, "cwd": "/casa", "kind": "interactive"}))
        (casa / ".koema/atividade" / f"claude-{sid}.json").write_text(json.dumps({"source": "Claude", "state": estado, "cwd": "/casa", "doing": comando,
                                                                                "since": str(int(__import__("time").time() * 1000) - (6 * 60 * 1000 if estado == "busy" else 12 * 60 * 1000)), "updatedAt": str(int(__import__("time").time() * 1000))}))
        if tem_ordem: (ordens / f"{nome}.md").write_text(f"# Frente: {ASSUNTO[nome]} (sessão aberta em 18/11/2026 pela sessão principal)\n\nordem sintética\n")
    T.confere("preparo: 4 frentes sintéticas no tmux PRÓPRIO do teste", len(subprocess.run(["tmux", "-S", sock, "ls"], capture_output=True, text=True).stdout.strip().split("\n")) == 4)


try:
    with T.ensaio("sala_frentes", antes=antes, inspeciona_casa=False,
                  amb={"KOEMA_UI_TMUX_FRENTES": "{PR}/frentes.sock", "KOEMA_UI_FRENTES_DIR": "{PR}/terminais"}) as e:
        pg, confere, espera = e.pg, T.confere, T.espera
        foto = lambda nome, **k: e.foto(nome, larguras=LARGURAS, **k)  # noqa: E731
        pg.goto(f"{T.B}/#/agentes"); pg.wait_for_timeout(2500)
        pg.get_by_text("Sala", exact=True).first.click()
        lista = pg.locator("[data-sala]")
        confere("Toda a Sala mostra as 4 frentes (paradas incluídas)", espera(lambda: all(lista.get_by_text(n, exact=True).count() >= 1 for n, *_ in FRENTES), 25),
                lista.inner_text()[:600])
        pg.wait_for_timeout(1500); foto("toda_a_sala_4_frentes")
        txt = lista.inner_text()
        for nome, estado, comando, fala, tem_ordem in FRENTES:
            confere(f"{nome}: o comando cru do pulso NÃO aparece", comando[:12] not in txt)
            esperado = ASSUNTO[nome] if tem_ordem else fala
            confere(f"{nome}: 'o que faz agora' em frase de gente ({esperado!r})", esperado in txt, txt[:500])
            rot = "trabalhando" if estado == "busy" else "parado"
            confere(f"{nome}: o estado aparece ESCRITO na linha ({rot!r})", f"{rot} · {esperado[:25]}" in txt, txt[:500])
            linha_txt = next((l for l in lista.locator("li, [role=listitem], button").all_inner_texts() if l.strip().startswith(nome)), "")
            quer = "agora" if estado == "busy" else "há 12 min"
            confere(f"{nome}: a coluna do tempo diz {quer!r} (parada: há quanto tempo está parada)", quer in linha_txt, linha_txt.replace("\n", " | ")[:160])
        confere("nenhuma barra de mod ('Review Audit Board') vira 'o que faz agora'", "Review" not in txt and "full  $20" not in txt and "full $20" not in txt)
        confere("estado: app trabalhando, as outras 3 paradas (rota da tela)",
                (lambda v: {c["nome"]: c["estado"] for c in v["trabalhando"] + v["parados"] if c.get("frente")})(e.api("sala/visao")[1]) ==
                {"app": "trabalhando", "modelos": "parado", "orcamento-bp": "parado", "principal": "parado"}, e.api("sala/visao")[1])
finally:
    if SOCK.get("s"): subprocess.run(["tmux", "-S", SOCK["s"], "kill-server"], capture_output=True)

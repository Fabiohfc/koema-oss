"""D645 (aprovada 18/11): na TELA, Agentes › Sala, frente PARADA tem botão "Empurrar"; trabalhando não tem. Clicar abre o cartão com a frase
fixa; confirmar escreve a frase + Enter na sessão da frente (tmux PRÓPRIO do teste) e nada em outra sessão. Nada do dono é tocado.
Uso: R10_DIR=... R10_TMUX_DIR=... KOEMA_PRINTS=... python3 teste/d645_empurrar_tela.py
"""
import json, subprocess, time, uuid
from pathlib import Path
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3501, 3502, 9761
T.B = f"http://127.0.0.1:{T.PONTE}"
FRASE = "Siga do ponto em que parou; se depende de mim, registre no painel"
FRENTES = [("app", "busy", "Rodando a suíte do app"), ("modelos", "idle", "Fila vazia, medindo o controle agora.")]
SOCK = {}


def antes(e):
    sock = f"{e.PR}/frentes.sock"; SOCK["s"] = sock
    casa = Path(e.DADOS) / "casa_ensaio"; (casa / ".claude/sessions").mkdir(parents=True, exist_ok=True); (casa / ".koema/atividade").mkdir(parents=True, exist_ok=True)
    (Path(e.PR) / "terminais/frentes_2026-11-18").mkdir(parents=True, exist_ok=True)
    agora = int(time.time() * 1000)
    for nome, estado, fala in FRENTES:
        subprocess.run(["tmux", "-S", sock, "new-session", "-d", "-s", nome, "-x", "120", "-y", "30", "bash", "-c", f"printf '● {fala}\\n'; sleep 3600"], check=True)
        pid = subprocess.run(["tmux", "-S", sock, "display", "-p", "-t", f"={nome}:", "#{pane_pid}"], capture_output=True, text=True).stdout.strip()
        sid = str(uuid.uuid4())
        (casa / ".claude/sessions" / f"{pid}.json").write_text(json.dumps({"sessionId": sid, "cwd": "/casa", "kind": "interactive"}))
        (casa / ".koema/atividade" / f"claude-{sid}.json").write_text(json.dumps({"source": "Claude", "state": estado, "cwd": "/casa", "doing": "x",
                                                                                "since": str(agora - 12 * 60_000), "updatedAt": str(agora)}))


def tela(nome):
    return subprocess.run(["tmux", "-S", SOCK["s"], "capture-pane", "-p", "-t", f"={nome}:"], capture_output=True, text=True).stdout


try:
    with T.ensaio("d645_empurrar", antes=antes, inspeciona_casa=False,
                  amb={"KOEMA_UI_TMUX_FRENTES": "{PR}/frentes.sock", "KOEMA_UI_FRENTES_DIR": "{PR}/terminais"}) as e:
        pg, confere, espera = e.pg, T.confere, T.espera
        foto = lambda n: e.foto(n, larguras=((1280, 820),))  # noqa: E731
        pg.goto(f"{T.B}/#/agentes"); pg.wait_for_timeout(2500)
        pg.get_by_text("Sala", exact=True).first.click()
        lista = pg.locator("[data-sala]")
        confere("as 2 frentes aparecem", espera(lambda: all(lista.get_by_text(n, exact=True).count() >= 1 for n, *_ in FRENTES), 25), lista.inner_text()[:300])
        lista.get_by_text("app", exact=True).first.click(); pg.wait_for_timeout(1200)
        confere("frente TRABALHANDO não tem botão Empurrar", pg.locator("[data-empurrar]").count() == 0)
        lista.get_by_text("modelos", exact=True).first.click(); pg.wait_for_timeout(1200)
        confere("frente PARADA tem botão Empurrar", pg.locator("[data-empurrar]").count() == 1)
        foto("frente_parada_com_empurrar")
        confere("o rodapé da frente não diz 'não manda mensagem' (contradiria o botão)", "não manda mensagem" not in pg.locator("main").inner_text())
        pg.locator("[data-empurrar]").click()
        pg.wait_for_selector("[role=alertdialog]", timeout=8000)
        cartao = pg.get_by_role("alertdialog").inner_text()
        confere("o cartão mostra a frase fixa e o nome da frente", FRASE in cartao and "modelos" in cartao, cartao[:300])
        foto("cartao_empurrar")
        antes_app = tela("app")
        pg.get_by_role("alertdialog").get_by_role("button").last.click()
        confere("a frase chegou na sessão da frente modelos", espera(lambda: FRASE in tela("modelos"), 10), tela("modelos")[-300:])
        confere("nada foi escrito na frente app", tela("app") == antes_app)
        pg.wait_for_timeout(1000); foto("depois_de_empurrar")
finally:
    if SOCK.get("s"): subprocess.run(["tmux", "-S", SOCK["s"], "kill-server"], capture_output=True)

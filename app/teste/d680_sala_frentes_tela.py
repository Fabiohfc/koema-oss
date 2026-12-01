"""D680 (aprovada 19/11): na TELA, Agentes › Sala, 2º e 3º degraus do D626. Molde: teste/d645_empurrar_tela.py.

(a) Frente selecionada (qualquer estado) mostra um compositor de verdade ("Escrever" + campo), não mais o texto
estático antigo; confirmar manda o texto exato + Enter só na sessão da frente, nada em outra.
(b) Botão "Despachar frente" abre formulário (nome + ordem); confirmar grava o arquivo de ordem em
<PR>/terminais/frentes_<hoje>/<nome>.md com o cabeçalho certo, e NUNCA chama o koema-sessao de verdade — só grava
um marcador em despachos_ensaio.jsonl (knob de teste, servidor/koema-ui.mjs), que o teste lê para provar o caminho
certo e o nome certo chegaram ao lançador.
Uso: R10_DIR=... R10_TMUX_DIR=... KOEMA_PRINTS=... python3 teste/d680_sala_frentes_tela.py
"""
import json, re, subprocess, time, uuid
from datetime import date
from pathlib import Path
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3511, 3512, 9771
T.B = f"http://127.0.0.1:{T.PONTE}"
FRASE_LIVRE = "pare e me avise quando terminar"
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
    with T.ensaio("d680_sala_frentes", antes=antes, inspeciona_casa=False,
                  amb={"KOEMA_UI_TMUX_FRENTES": "{PR}/frentes.sock", "KOEMA_UI_FRENTES_DIR": "{PR}/terminais"}) as e:
        pg, confere, espera = e.pg, T.confere, T.espera
        foto = lambda n: e.foto(n, larguras=((1280, 820),))  # noqa: E731
        pg.goto(f"{T.B}/#/agentes"); pg.wait_for_timeout(2500)
        pg.get_by_text("Sala", exact=True).first.click()
        lista = pg.locator("[data-sala]")
        confere("as 2 frentes aparecem", espera(lambda: all(lista.get_by_text(n, exact=True).count() >= 1 for n, *_ in FRENTES), 25), lista.inner_text()[:300])

        # ---------- (a) escrever numa frente: texto livre, qualquer estado (trabalhando) ----------
        lista.get_by_text("app", exact=True).first.click(); pg.wait_for_timeout(1200)
        confere("frente TRABALHANDO continua sem botão Empurrar", pg.locator("[data-empurrar]").count() == 0)
        campo_escrever = pg.get_by_label("Escrever na frente app")
        confere("o compositor de 'Escrever' aparece (não mais o texto estático antigo)", campo_escrever.is_visible())
        confere("o texto antigo 'só escreve nela a frase de Empurrar' não aparece mais (ficou impreciso)", "só escreve nela a frase" not in pg.locator("main").inner_text())
        campo_escrever.fill(FRASE_LIVRE)
        pg.get_by_role("button", name="Escrever", exact=True).click()
        pg.wait_for_selector("[role=alertdialog]", timeout=8000)
        cartao = pg.get_by_role("alertdialog").inner_text()
        confere("o cartão mostra o texto exato digitado e o nome da frente", FRASE_LIVRE in cartao and "app" in cartao, cartao[:300])
        foto("cartao_escrever")
        antes_modelos = tela("modelos")
        pg.get_by_role("alertdialog").get_by_role("button").last.click()
        confere("o texto chegou na sessão app", espera(lambda: FRASE_LIVRE in tela("app"), 10), tela("app")[-300:])
        confere("nada foi escrito na frente modelos", tela("modelos") == antes_modelos)
        pg.wait_for_timeout(500); foto("depois_de_escrever")

        # ---------- (b) despachar frente pela conversa: nome + ordem, cria arquivo e chama o lançador (marcado) ----------
        pg.locator("#sala-gestao summary").click()  # <details> fechado por padrão
        pg.locator("[data-despachar-frente]").click()
        form = pg.locator("[data-form-despacho]")
        confere("o formulário de despacho abre (nome + ordem)", form.is_visible())
        foto("formulario_despachar")
        form.locator("input").fill("nova-frente-teste")
        ordem = "Leia o RELATORIO.md e confira os números contra a planilha. (MARCA-D680-DESPACHO)"
        form.locator("textarea").fill(ordem)
        form.get_by_role("button", name="Despachar").click()
        pg.wait_for_selector("[role=alertdialog]", timeout=8000)
        cartao2 = pg.get_by_role("alertdialog").inner_text()
        confere("o cartão do despacho mostra o nome da frente e a ordem exata digitada", "nova-frente-teste" in cartao2 and "MARCA-D680-DESPACHO" in cartao2, cartao2[:400])
        foto("cartao_despachar")
        pg.get_by_role("alertdialog").get_by_role("button").last.click()
        pg.wait_for_timeout(800)

        hoje = date.today().isoformat()
        caminho_ordem = Path(e.PR) / "terminais" / f"frentes_{hoje}" / "nova-frente-teste.md"
        confere("o arquivo de ordem foi escrito no disco, com o cabeçalho certo", espera(lambda: caminho_ordem.exists(), 10), str(caminho_ordem))
        conteudo = caminho_ordem.read_text()
        confere("o cabeçalho do arquivo nomeia a frente e diz que foi a Sala do app", conteudo.startswith("# Frente: nova-frente-teste (") and "pela Sala do app" in conteudo, conteudo[:200])
        confere("a ordem exata (sem trocar nada) está no arquivo", "MARCA-D680-DESPACHO" in conteudo)

        marcador = Path(e.DADOS) / "despachos_ensaio.jsonl"
        confere("o koema-sessao de VERDADE nunca foi chamado — só o marcador do ensaio", marcador.exists(), "sem marcador: ou não despachou, ou chamou o lançador real (grave)")
        ultimo = json.loads(marcador.read_text().strip().split("\n")[-1])
        confere("o marcador recebeu o nome e o caminho certos", ultimo["nome"] == "nova-frente-teste" and ultimo["caminhoOrdem"] == str(caminho_ordem), ultimo)
        foto("depois_de_despachar")
finally:
    if SOCK.get("s"): subprocess.run(["tmux", "-S", SOCK["s"], "kill-server"], capture_output=True)
T.fim()

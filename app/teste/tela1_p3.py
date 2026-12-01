# Onda de tela 1 · parte 3: imagem anexada na conversa (rota `h/enviar` com `imagens`), na TELA.
#   I1 anexar imagem: miniatura no compositor, com o aviso de que vale só nesta mensagem; remover tira
#   I2 modelo que não lê imagem: a recusa do servidor aparece por extenso, texto e imagem continuam no compositor, nenhum turno nasce
#   I3 arquivo que não é imagem (extensão .png, conteúdo de texto): não entra, com o motivo
#   I4 mais de 4 imagens: a tela recusa antes de mandar
#   I5 fonte desta máquina com o modelo DECLARADO como leitor de imagem (texto do servidor confirmado): a mensagem sai, a miniatura fica
#      na mensagem, o registro guarda só o metadado; recarregada a página, fica o nome
#   I6 conversa ocupada: imagem não entra na fila, e a tela diz por quê
# Tudo simulado: a imagem é um PNG sintético de 8x8; o "servidor local" é o motor de mentira (3063). Uso: R10_DIR=<rascunho> python3 teste/tela1_p3.py
import base64, json, os, struct, zlib
import ensaio_tela as T
def png(cor):  # PNG 8x8 de uma cor só, montado aqui (nenhum arquivo de fora)
    bloco = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    linhas = b"".join(b"\x00" + bytes(cor) * 8 for _ in range(8))
    return b"\x89PNG\r\n\x1a\n" + bloco(b"IHDR", struct.pack(">IIBBBBB", 8, 8, 8, 2, 0, 0, 0)) + bloco(b"IDAT", zlib.compress(linhas)) + bloco(b"IEND", b"")
SERV = {"id": "servidor-de-ensaio-a1b2c3", "nome": "Servidor de ensaio", "tipo": "local", "protocolo": "openai", "base": f"http://127.0.0.1:{T.MOTOR}/v1", "local": True, "ligada": True,
        "criada": "2026-11-13T09:00:00.000Z", "modelos": ["simulado-teste"], "modelos_em": "2026-11-13T09:00:00.000Z", "ultimo_teste": None}
def antes(e):
    json.dump({"fontes": {SERV["id"]: SERV}, "favoritos": []}, open(f"{e.DADOS}/fontes.json", "w"))
    os.makedirs(f"{e.PR}/imgs", exist_ok=True)
    for i, cor in enumerate([(0, 98, 209), (48, 164, 108), (229, 72, 77), (255, 178, 36), (142, 78, 198)]): open(f"{e.PR}/imgs/exemplo{i + 1}.png", "wb").write(png(cor))
    open(f"{e.PR}/imgs/falsa.png", "w").write("isto é texto, não imagem\n")

with T.ensaio("p3", antes=antes) as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    img = lambda n: f"{e.PR}/imgs/exemplo{n}.png"
    arquivo = pg.locator("input[type=file]"); mini = pg.locator("[data-miniatura]"); recusa = pg.locator("[data-recusa-imagem]")
    seletor = pg.locator("button[title^='Modelo desta conversa']"); dialogo = pg.get_by_role("dialog", name="Escolher o modelo")
    S = e.conversa_nova()
    # ---------- I1: miniatura e remover ----------
    arquivo.set_input_files(img(1))
    confere("I1: a imagem anexada vira miniatura no compositor (carregada de verdade)", espera(lambda: mini.count() == 1 and mini.locator("img").evaluate("i => i.complete && i.naturalWidth === 8"), 10))
    confere("I1: o compositor avisa que a imagem vale só nesta mensagem", pg.get_by_text("A imagem vale só nesta mensagem").count() == 1)
    pg.get_by_role("button", name="Tirar a imagem exemplo1.png").click()
    confere("I1: remover tira a miniatura e o aviso", espera(lambda: mini.count() == 0, 5) and pg.get_by_text("A imagem vale só nesta mensagem").count() == 0)
    # ---------- I2: modelo sem visão ----------
    arquivo.set_input_files(img(1)); espera(lambda: mini.count() == 1, 10)
    e.campo().fill("o que há nesta imagem?"); e.foto("compositor_com_imagem")
    pg.keyboard.press("Enter")
    confere("I2: o modelo local do ensaio não lê imagem: a recusa do servidor aparece por extenso", espera(lambda: recusa.count() == 1 and "não lê imagem" in recusa.inner_text() and "nada foi enviado" in recusa.inner_text(), 10), recusa.inner_text() if recusa.count() else None)
    confere("I2: texto e imagem continuam no compositor e nenhum turno nasceu", e.campo().input_value() == "o que há nesta imagem?" and mini.count() == 1 and len(e.proj(S)["turnos"]) == 0)
    e.foto("recusa_sem_visao")
    # ---------- I3: não é imagem ----------
    arquivo.set_input_files(f"{e.PR}/imgs/falsa.png"); chip = pg.get_by_role("list", name="Anexos desta mensagem").locator("li", has_text="falsa.png")
    confere("I3: arquivo com extensão de imagem e conteúdo de texto não entra, com o motivo; a recusa anterior some ao mexer nos anexos", espera(lambda: chip.count() == 1 and "não entrou" in chip.inner_text(), 10) and recusa.count() == 0, chip.inner_text() if chip.count() else None)
    pg.get_by_role("button", name="Tirar o anexo falsa.png").click()
    # ---------- I4: mais de 4 ----------
    arquivo.set_input_files([img(2), img(3), img(4), img(5)]); espera(lambda: mini.count() == 5, 10)
    e.campo().press("Enter")
    confere("I4: cinco imagens: a tela recusa antes de mandar (até 4 por mensagem)", espera(lambda: recusa.count() == 1 and "até 4 imagens" in recusa.inner_text(), 5) and len(e.proj(S)["turnos"]) == 0)
    pg.get_by_role("button", name="Tirar a imagem exemplo5.png").click(); pg.get_by_role("button", name="Tirar a imagem exemplo4.png").click(); pg.get_by_role("button", name="Tirar a imagem exemplo3.png").click()
    confere("I4 (preparo): ficaram duas imagens", espera(lambda: mini.count() == 2, 5))
    # ---------- I5: fonte local com modelo declarado ----------
    st, pv = api("fontes/visao/declarar", {"fonte": SERV["id"], "modelo": "simulado-teste", "le_imagem": True})
    confere("I5 (preparo): declarar que o modelo lê imagem pede o texto do servidor (428)", st == 428 and "lê imagem" in pv.get("resumo", ""), st)
    pg.goto(f"{e.B}/#/config/contas"); linha = pg.locator(f"li[data-fonte='{SERV['id']}']"); linha.wait_for(timeout=15000)
    linha.locator("summary", has_text="leem imagem").click(); linha.get_by_role("button", name="Declarar que lê imagem…").click(); e.dlg().wait_for(timeout=8000); td = e.dlg().inner_text()
    confere("I5: na lista de fontes, declarar mostra o texto do servidor (fonte desta máquina: a imagem não sai dela)", "simulado-teste" in td and "a imagem não sai dela" in td, td[:140].replace("\n", " | "))
    e.foto("declarar_le_imagem")
    e.dlg().get_by_role("button", name="Declarar").click()
    confere("I5: declarado (o servidor guarda)", espera(lambda: api("fontes/visao")[1]["declaradas"].get(SERV["id"]) == ["simulado-teste"], 10) and espera(lambda: linha.get_by_role("button", name="Tirar a declaração").count() == 1, 8))
    pg.goto(f"{e.B}/#/conversa/{S}"); pg.wait_for_selector("textarea[aria-label='Mensagem']:not([disabled])", timeout=15000)
    confere("I5: voltar à conversa mantém as imagens no compositor", espera(lambda: mini.count() == 2, 8))
    seletor.click(); dialogo.locator("[data-conectar-fonte]").wait_for(timeout=10000)
    confere("I5: o seletor marca o modelo que lê imagem", "lê imagem" in dialogo.get_by_role("radiogroup", name="Servidor de ensaio").inner_text())
    dialogo.get_by_role("radiogroup", name="Servidor de ensaio").get_by_role("radio").first.click(); espera(lambda: "Servidor de ensaio" in seletor.inner_text(), 10)
    e.campo().fill("o que há nestas imagens?"); pg.keyboard.press("Enter")
    confere("I5: a mensagem sai com as duas imagens; o compositor esvazia", espera(lambda: len(e.proj(S)["turnos"]) == 1 and e.proj(S)["status"] == "idle", 25) and mini.count() == 0 and e.campo().input_value() == "" and recusa.count() == 0, e.proj(S)["turnos"])
    doTurno = pg.locator("[data-imagens-do-turno] img")
    confere("I5: a mensagem na conversa mostra as duas miniaturas", espera(lambda: doTurno.count() == 2, 8))
    ev = [json.loads(l) for l in (e.le(f"{e.DADOS}/harness/sessoes/{S}.jsonl") or "").splitlines() if l.strip()]
    ui = [x for x in ev if x["type"] == "ui.imagem"]
    confere("I5: o registro guarda só o metadado das imagens (nome, tipo, tamanho, código), nunca os bytes", len(ui) == 1 and [i["nome"] for i in ui[0]["payload"]["imagens"]] == ["exemplo1.png", "exemplo2.png"] and "base64" not in json.dumps(ui) and base64.b64encode(png((0, 98, 209))).decode()[:40] not in (e.le(f"{e.DADOS}/harness/sessoes/{S}.jsonl") or ""))
    pg.wait_for_timeout(500); e.foto("mensagem_com_imagens")
    pg.reload(); pg.wait_for_selector("textarea[aria-label='Mensagem']:not([disabled])", timeout=15000)
    nomes = pg.locator("[data-imagens-do-turno]")
    confere("I5: recarregada a página, a mensagem mostra o nome das imagens (a miniatura não fica guardada)", espera(lambda: nomes.count() == 2, 10) and "exemplo1.png" in nomes.first.inner_text() and pg.locator("[data-imagens-do-turno] img").count() == 0)
    # ---------- I6: ocupada ----------
    e.campo().fill("responda devagar"); pg.keyboard.press("Enter"); espera(lambda: e.proj(S)["status"] == "running", 10)
    arquivo.set_input_files(img(3)); espera(lambda: mini.count() == 1, 10); e.campo().fill("e esta?"); pg.keyboard.press("Enter")
    confere("I6: com a resposta em curso, a imagem não entra na fila e a tela diz por quê; nada foi enfileirado", espera(lambda: recusa.count() == 1 and "conversa parada" in recusa.inner_text(), 5) and len(e.proj(S)["fila"]["itens"]) == 0 and mini.count() == 1)
    pg.get_by_role("button", name="Parar a resposta").click(); espera(lambda: e.proj(S)["status"] == "idle", 15)
T.fim()

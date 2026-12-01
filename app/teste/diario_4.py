# Onda uso diário · item 4: copiar, refazer e ramificar a resposta.
#   D4.1 copiar põe o texto da resposta na área de transferência; refazer dá "2 de 2" e volta à anterior
#   D4.2 "Ramificar" na resposta do turno 2 (de 3) abre conversa NOVA com os turnos 1 e 2, com a linha "Ramo de …" e o caminho da original
#   D4.3 a original fica intacta (mesmos turnos e mensagens) mesmo depois de mandar mensagem no ramo
#   D4.4 o ramo nasce em só leitura
# Tudo simulado e sintético (teste/ensaio_tela.py). Uso: R10_DIR=<rascunho> python3 teste/diario_4.py
import json
import ensaio_tela as T
with T.ensaio("d4") as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    e.ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=e.B)
    S = e.conversa_nova()
    for i, txt in enumerate(("primeira pergunta do ensaio", "segunda pergunta do ensaio", "terceira pergunta do ensaio")):
        e.campo().fill(txt); pg.keyboard.press("Enter")
        espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == i)(e.proj(S)) + 1, 20)
    confere("D4 (preparo): três turnos prontos", len(e.proj(S)["turnos"]) == 3)
    respostas = pg.locator("article")
    # ---------- D4.1 ----------
    respostas.nth(0).get_by_role("button", name="Copiar").click()
    confere("D4.1: copiar põe a resposta na área de transferência", espera(lambda: "motor simulado" in pg.evaluate("navigator.clipboard.readText()"), 5), pg.evaluate("navigator.clipboard.readText()")[:60])
    pg.get_by_role("button", name="Refazer").click()
    versoes = pg.get_by_role("group", name="Versões desta resposta")
    confere("D4.1: refazer mostra '2 de 2' e a seta volta à anterior", espera(lambda: versoes.count() == 1 and "2 de 2" in versoes.inner_text(), 20) and e.proj(S)["status"] == "idle")
    versoes.get_by_role("button", name="Ver a versão anterior da resposta").click()
    confere("D4.1: voltou para '1 de 2'", espera(lambda: "1 de 2" in versoes.inner_text(), 5))
    antes = json.dumps([e.proj(S)["turnos"], e.proj(S)["mensagens"]], sort_keys=True)
    ram = pg.get_by_role("button", name="Ramificar")
    confere("D4.2: cada resposta pronta tem 'Ramificar' ao lado de 'Copiar'", ram.count() >= 3, ram.count())
    e.foto("acoes_da_resposta")
    respostas.nth(1).get_by_role("button", name="Ramificar").click()
    confere("D4.2: abre conversa NOVA", espera(lambda: pg.evaluate("location.hash").startswith("#/conversa/s_") and S not in pg.evaluate("location.hash"), 10), pg.evaluate("location.hash"))
    R = pg.evaluate("location.hash").split("/")[2]
    ramo = pg.locator("[data-ramo]")
    confere("D4.2: o ramo traz os turnos 1 e 2 (pergunta e resposta) e diz de onde veio", espera(lambda: ramo.count() == 1 and "a partir da resposta 2" in ramo.inner_text(), 10)
            and [m["texto"] for m in e.proj(R)["mensagens"] if m["papel"] == "user"] == ["primeira pergunta do ensaio", "segunda pergunta do ensaio"], ramo.inner_text() if ramo.count() else None)
    confere("D4.4: o ramo nasce em só leitura", e.proj(R)["modo"] == "leitura")
    e.foto("ramo_aberto")
    e.campo().fill("continuação só no ramo"); pg.keyboard.press("Enter")
    confere("D4.3: mensagem no ramo vira o turno 3 DO RAMO", espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == 3)(e.proj(R)), 20))
    confere("D4.3: a original continua igual (turnos e mensagens)", json.dumps([e.proj(S)["turnos"], e.proj(S)["mensagens"]], sort_keys=True) == antes)
    ramo.get_by_role("link", name="Abrir a original").click()
    confere("D4.2: 'Abrir a original' volta para a conversa de antes, com os 3 turnos", espera(lambda: pg.evaluate("location.hash") == f"#/conversa/{S}" and pg.get_by_role("button", name="Ramificar").count() >= 3, 10))
T.fim()

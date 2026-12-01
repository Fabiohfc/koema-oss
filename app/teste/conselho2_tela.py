# Consertos do conselho 2 · itens 3, 5 e 6, NA TELA (a leitura e a escrita da fonte são atrasadas ou derrubadas pelo próprio navegador de teste).
#   C3a leitura LENTA de quem responde: o seletor diz "conferindo quem responde…" (nunca "Automático"/"Este computador") e o campo fica travado
#   C3b leitura que FALHA: linha de erro com o motivo, campo travado, nada é enviado; "Tentar de novo" resolve e mostra a fonte certa
#   C3c conversa com fonte de fora escolhida no servidor: aberta, a tela mostra a fonte (não o modelo local)
#   C5  troca de quem responde que demora e FALHA: durante a troca o campo trava e o seletor diz "trocando…"; falhou, a anterior continua
#   C6  sem modelo carregado: dá para digitar e enviar /predador (abre o cartão de reconhecimento); texto comum avisa e não sai
# Tudo simulado e sintético (teste/ensaio_tela.py). Uso: R10_DIR=<rascunho> python3 teste/conselho2_tela.py
import json
import ensaio_tela as T
SERV = {"id": "servidor-de-ensaio-a1b2c3", "nome": "Servidor de ensaio", "tipo": "local", "protocolo": "openai", "base": f"http://127.0.0.1:{T.MOTOR}/v1", "local": True, "ligada": True,
        "criada": "2026-11-13T09:00:00.000Z", "modelos": ["simulado-teste"], "modelos_em": "2026-11-13T09:00:00.000Z", "ultimo_teste": None}
def antes(e): json.dump({"fontes": {SERV["id"]: SERV}, "favoritos": []}, open(f"{e.DADOS}/fontes.json", "w"))
with T.ensaio("c2", antes=antes) as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    seletor = pg.locator("button[title^='Modelo desta conversa']"); campo = e.campo
    S = e.conversa_nova(); e.campo().fill("oi"); pg.keyboard.press("Enter"); espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == 1)(e.proj(S)), 20)
    st, _ = api("fontes/conversa/escolher", {"sessao": S, "fonte": SERV["id"], "modelo": "simulado-teste"})
    confere("C (preparo): a conversa passa a responder pela fonte no SERVIDOR", st == 200, st)
    # ---------- C3a: leitura lenta ----------
    presos = []  # a resposta fica PRESA até o teste soltar (handler que dorme travaria o próprio navegador de teste)
    pg.route("**/api/k/fontes/conversa?*", lambda rota: presos.append(rota))
    pg.goto(f"{e.B}/#/hoje"); pg.goto(f"{e.B}/#/conversa/{S}")
    confere("C3a: lendo devagar, o seletor diz 'conferindo quem responde…' e o campo fica travado", espera(lambda: "conferindo quem responde" in seletor.inner_text() and campo().is_disabled(), 5), seletor.inner_text() if seletor.count() else None)
    e.foto("lendo_quem_responde", larguras=((1280, 820),))
    soltos = list(presos); presos.clear(); pg.unroute("**/api/k/fontes/conversa?*")
    for x in soltos:
        try: x.continue_()
        except Exception: pass  # o unroute já pode ter devolvido a rota ao caminho normal
    confere("C3c: resolvida a leitura, a tela mostra a FONTE (não o modelo local) e o campo libera", espera(lambda: "Servidor de ensaio" in seletor.inner_text() and not campo().is_disabled(), 15), seletor.inner_text())
    # ---------- C3b: leitura que falha ----------
    pg.route("**/api/k/fontes/conversa?*", lambda rota: rota.fulfill(status=500, content_type="application/json", body=json.dumps({"erro": "falha simulada da leitura"})))
    pg.goto(f"{e.B}/#/hoje"); pg.goto(f"{e.B}/#/conversa/{S}")
    linha = pg.locator("[data-fonte-erro]")
    confere("C3b: leitura que falha: linha de erro com o motivo, campo livre só para digitar (conselho 3, item 4), seletor sem 'Este computador'", espera(lambda: linha.count() == 1 and "falha simulada" in linha.inner_text() and not campo().is_disabled() and "não deu para ler" in seletor.inner_text(), 10), linha.inner_text() if linha.count() else None)
    n0 = len(e.proj(S)["turnos"]); campo().fill("texto comum com a leitura falhando"); pg.keyboard.press("Enter"); pg.wait_for_timeout(800)
    confere("C3b: nada foi enviado", len(e.proj(S)["turnos"]) == n0)
    campo().fill("")
    e.foto("erro_quem_responde")
    pg.unroute("**/api/k/fontes/conversa?*"); linha.get_by_role("button", name="Tentar de novo").click()
    confere("C3b: 'Tentar de novo' lê de novo e mostra a fonte certa, campo livre", espera(lambda: linha.count() == 0 and "Servidor de ensaio" in seletor.inner_text() and not campo().is_disabled(), 10), seletor.inner_text())
    # ---------- C5: troca que demora e falha ----------
    pg.route("**/api/k/fontes/conversa/escolher", lambda rota: presos.append(rota) if rota.request.method == "POST" else rota.continue_())
    seletor.click(); dlg = pg.get_by_role("dialog", name="Escolher o modelo"); dlg.wait_for(timeout=8000)
    dlg.get_by_role("radio").first.click()  # o primeiro item é o modelo local (Automático): pede ao servidor para largar a fonte
    confere("C5: durante a troca o seletor diz 'trocando quem responde…' e o campo trava", espera(lambda: "trocando quem responde" in seletor.inner_text() and campo().is_disabled(), 8), seletor.inner_text())
    [x.fulfill(status=500, content_type="application/json", body=json.dumps({"erro": "troca recusada (simulada)"})) for x in presos]; presos.clear()
    confere("C5: a troca falhou: a escolha anterior continua (na tela e no servidor) e o campo libera", espera(lambda: "Servidor de ensaio" in seletor.inner_text() and not campo().is_disabled(), 15)
            and api(f"fontes/conversa?sessao={S}")[1].get("fonte") == SERV["id"], seletor.inner_text())
    pg.unroute("**/api/k/fontes/conversa/escolher")
    # ---------- C6: /predador sem modelo ----------
    def sem_modelo(rota):
        r = rota.fetch(); d = r.json(); d["ativos"] = []; rota.fulfill(response=r, body=json.dumps(d))
    pg.route("**/api/k/motor", sem_modelo)
    e.conversa_nova(); pg.reload()
    confere("C6 (preparo): a tela vê o motor sem modelo", espera(lambda: "Sem modelo carregado" in (campo().get_attribute("placeholder") or ""), 15), campo().get_attribute("placeholder"))
    campo().fill("texto comum"); pg.keyboard.press("Enter"); pg.wait_for_timeout(600)
    confere("C6: texto comum sem modelo não sai e o campo continua com ele", campo().input_value() == "texto comum")
    campo().fill("/predador uma ideia de teste"); envia = pg.get_by_role("button", name="Enviar")
    confere("C6: com /predador o botão Enviar libera mesmo sem modelo", envia.is_enabled())
    envia.click()
    confere("C6: /predador sem modelo abre o cartão de reconhecimento (nada foi a modelo)", espera(lambda: pg.get_by_role("button", name="Abrir caso").count() >= 1, 10))
    e.foto("predador_sem_modelo", larguras=((390, 844),))
    pg.unroute("**/api/k/motor")
T.fim()

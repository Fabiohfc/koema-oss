# Consertos do conselho 3 · itens 2, 3, 4, 5 (aviso) e 9b, NA TELA. Leitura e troca de fonte são presas ou derrubadas pelo navegador de teste.
#   C2  "Este computador" só aparece com destino RESOLVIDO local: lendo ou com erro, a linha diz que o destino não está confirmado
#   C3  corrida: leitura iniciada ANTES de uma troca e respondida DEPOIS não sobrescreve a escolha nova
#   C4  leitura da fonte falhou: dá para digitar e enviar /predador; texto comum não sai
#   C5  fonte de fora em "só texto": a tela avisa que ela só vê a conversa daqui em diante (ao escolher e na linha do compositor)
#   C9b selo de ambiente: só o que o servidor diz em /api/k/o2/ambiente; sem informação = "não informado"; produção = sem selo
# Tudo simulado e sintético (teste/ensaio_tela.py). Nenhuma mensagem é enviada à fonte de fora. Uso: R10_DIR=<rascunho> python3 teste/conselho3_tela.py
import json, os
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_modelos")
SERV = {"id": "servidor-de-ensaio-a1b2c3", "nome": "Servidor de ensaio", "tipo": "local", "protocolo": "openai", "base": f"http://127.0.0.1:{T.MOTOR}/v1", "local": True, "ligada": True,
        "criada": "2026-11-13T09:00:00.000Z", "modelos": ["simulado-teste"], "modelos_em": "2026-11-13T09:00:00.000Z", "ultimo_teste": None}
FORA = {"id": "fonte-de-fora-a1b2c3", "nome": "Fonte de fora", "tipo": "api", "protocolo": "openai", "base": "https://api.exemplo.invalid/v1", "local": False, "ligada": True,
        "criada": "2026-11-13T09:00:00.000Z", "modelos": ["modelo-grande"], "modelos_em": "2026-11-13T09:00:00.000Z", "ultimo_teste": None}
def antes(e): json.dump({"fontes": {SERV["id"]: SERV, FORA["id"]: FORA}, "favoritos": []}, open(f"{e.DADOS}/fontes.json", "w"))
LEITURA = "**/api/k/fontes/conversa?*"
with T.ensaio("c3", antes=antes) as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    seletor = pg.locator("button[title^='Modelo desta conversa']"); campo = e.campo
    local, pendente = pg.locator("[data-local]"), pg.locator("[data-destino-pendente]")
    # ---------- C9b: selo de ambiente ----------
    st, amb = api("o2/ambiente")
    confere("C9b: o servidor diz modo, procedência e motor por extenso", st == 200 and amb == {"modo": "ensaio", "dados_separados": True, "procedencia": "demonstracao", "motor": "simulado"}, amb)
    selo = pg.locator("[data-selo-ambiente]")
    confere("C9b: o selo repete o servidor (ensaio, dados de demonstração, motor simulado)", espera(lambda: all(x in (selo.get_attribute("aria-label") or "") for x in ("ensaio", "dados de demonstração", "motor simulado")), 8), selo.get_attribute("aria-label") if selo.count() else None)
    pg.route("**/api/k/o2/ambiente", lambda r: r.fulfill(status=200, content_type="application/json", body="{}")); pg.reload()
    confere("C9b: servidor sem os campos: 'não informado' (nunca demonstração, nunca real)", espera(lambda: selo.count() == 1 and "não informad" in (selo.get_attribute("aria-label") or ""), 8)
            and not any(x in (selo.get_attribute("aria-label") or "") for x in ("demonstração", "dados reais", "ensaio", "prévia")), selo.get_attribute("aria-label") if selo.count() else None)
    e.foto("selo_nao_informado", larguras=((1280, 820),))
    pg.unroute("**/api/k/o2/ambiente"); pg.route("**/api/k/o2/ambiente", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({"modo": "producao", "procedencia": "real", "motor": "real"}))); pg.reload()
    pg.wait_for_selector("main", timeout=15000); pg.wait_for_timeout(1200)
    confere("C9b: servidor dizendo produção: sem selo no topo", selo.count() == 0)
    pg.unroute("**/api/k/o2/ambiente")
    # ---------- C2: "Este computador" só com destino resolvido ----------
    S = e.conversa_nova()
    confere("C2 (preparo): conversa local resolvida mostra 'Este computador'", espera(lambda: local.count() == 1 and local.is_visible() and pendente.count() == 0, 10))
    presos = []
    pg.route(LEITURA, lambda rota: presos.append(rota))
    pg.goto(f"{e.B}/#/hoje"); pg.goto(f"{e.B}/#/conversa/{S}")
    confere("C2: lendo quem responde, a linha NÃO diz 'Este computador' e diz que confere o destino", espera(lambda: pendente.count() == 1 and "conferindo o destino" in pendente.inner_text() and len(presos) >= 1, 8) and local.count() == 0, [pendente.count(), local.count(), len(presos)])
    e.foto("destino_conferindo", larguras=((1280, 820),))
    # ---------- C3: a leitura presa (iniciada antes) volta DEPOIS da troca ----------
    velha = list(presos); presos.clear(); pg.unroute(LEITURA)
    st, r = api("fontes/conversa/escolher", {"sessao": S, "fonte": None})  # o servidor está em "local"; a tela vai trocar para a fonte
    seletor.click(); dlg = pg.get_by_role("dialog", name="Escolher o modelo"); dlg.wait_for(timeout=8000)
    dlg.get_by_role("radiogroup", name="Servidor de ensaio").get_by_role("radio").first.click()
    confere("C3 (preparo): a troca foi confirmada pelo servidor", espera(lambda: api(f"fontes/conversa?sessao={S}")[1].get("fonte") == SERV["id"], 10))
    for x in velha:  # a resposta VELHA (de antes da troca: "sem fonte") chega só agora
        try: x.fulfill(status=200, content_type="application/json", body=json.dumps({"sessao": S, "fonte": None, "modelo": None}))
        except Exception: pass
    pg.wait_for_timeout(1500)
    confere("C3: a leitura de antes da troca não sobrescreve a escolha nova (a tela continua na fonte)", "Servidor de ensaio" in seletor.inner_text(), seletor.inner_text())
    # ---------- C4: leitura que falha não impede /predador ----------
    pg.route(LEITURA, lambda rota: rota.fulfill(status=500, content_type="application/json", body=json.dumps({"erro": "falha simulada da leitura"})))
    pg.goto(f"{e.B}/#/hoje"); pg.goto(f"{e.B}/#/conversa/{S}")
    linha = pg.locator("[data-fonte-erro]")
    confere("C2/C4: com erro, a linha diz 'destino não confirmado', sem 'Este computador', e o campo aceita texto", espera(lambda: linha.count() == 1 and pendente.count() == 1 and "destino não confirmado" in pendente.inner_text() and not campo().is_disabled(), 10) and local.count() == 0)
    n0 = len(e.proj(S)["turnos"]); campo().fill("texto comum"); pg.keyboard.press("Enter"); pg.wait_for_timeout(700)
    confere("C4: texto comum não sai enquanto não se sabe quem responde", len(e.proj(S)["turnos"]) == n0 and campo().input_value() == "texto comum")
    campo().fill("/predador uma ideia de teste"); envia = pg.get_by_role("button", name="Enviar")
    confere("C4: com /predador o Enviar libera mesmo com a leitura da fonte falhando", envia.is_enabled())
    envia.click()
    confere("C4: /predador abre o cartão de reconhecimento", espera(lambda: pg.get_by_role("button", name="Abrir caso").count() >= 1, 10))
    e.foto("erro_fonte_predador")
    pg.unroute(LEITURA)
    # ---------- C5: aviso do corte ao passar para fonte de fora em "só texto" ----------
    S2 = e.conversa_nova()
    seletor.click(); dlg.wait_for(timeout=8000)
    dlg.get_by_role("radiogroup", name="Fonte de fora").get_by_role("radio").first.click()
    aviso = pg.locator(".fixed.bottom-14 [role=status]")
    confere("C5: ao escolher, o aviso diz que a fonte só vê a conversa daqui em diante", espera(lambda: aviso.count() >= 1 and "só vê a conversa daqui em diante" in aviso.first.inner_text(), 8), aviso.first.inner_text() if aviso.count() else None)
    so = pg.locator("[data-so-texto]")
    confere("C5: a linha do compositor diz 'só texto · só vê a conversa daqui em diante' e o servidor confirma", espera(lambda: so.count() == 1 and "daqui em diante" in so.inner_text(), 8) and api(f"fontes/conversa?sessao={S2}")[1].get("fonte") == FORA["id"], so.inner_text() if so.count() else None)
    e.foto("fonte_fora_daqui_em_diante")
T.fim()

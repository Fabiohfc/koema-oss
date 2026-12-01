# Avaliação externa da prévia 3072 (pedido do coordenador, 13/11): um teste de tela por item, na instância de ensaio.
#   A Configurações › Habilidades sem índice: não derruba a área; estado vazio explicado (e nada de "Não foi possível abrir esta seção")
#   B serviço de decisões fora: em nenhum contador "0 decisões"; a lateral, o topo e a Hoje dizem "sem dados"
#   C selo de ambiente: modo (ensaio), dados de demonstração, motor simulado e build, em toda tela (inclusive Conversa) e a 390 px; Sobre traz o build
#   D Motor local com motor simulado: "Verificar com uma inferência real" desligado com o motivo; telemetria rotulada como da máquina
#   E WhatsApp sem o estado do daemon: frase de recuperação; ENOENT e caminho só numa dobra, e sem caminho de usuário
#   F conversa recém-criada pela tela é achada pelo Ctrl K logo em seguida e depois de recarregar
# Tudo simulado e sintético (teste/ensaio_tela.py). Uso: R10_DIR=<rascunho> python3 teste/avaliacao_previa.py
import re
import ensaio_tela as T
with T.ensaio("aval", amb={"KOEMA_UI_DECISOES": "{PR}/decisoes_nao_existe.json"}) as e:  # onda 18g: o ensaio padrão tem decisões (vazias); aqui a leitura falha de propósito
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    main = pg.locator("main")
    # ---------- A ----------
    pg.goto(f"{e.B}/#/config/skills"); pg.wait_for_timeout(1500)
    confere("A: Habilidades sem índice não derruba a área: estado vazio com o motivo", espera(lambda: main.get_by_text("Catálogo de habilidades indisponível").count() == 1, 10) and main.get_by_text("Não foi possível abrir esta seção").count() == 0, main.inner_text()[:160].replace("\n", " | "))
    st, sk = api("skills?limite=40&q=")
    confere("A: o servidor manda a forma completa sem índice (por_tipo vazio e o motivo)", st == 200 and sk.get("por_tipo") == {} and sk.get("itens") == [] and bool(sk.get("sem_indice")), sk)
    e.foto("habilidades_sem_indice")
    # ---------- B ----------
    pg.goto(f"{e.B}/#/hoje"); pg.wait_for_timeout(1500)
    total = pg.locator("[data-total]")
    confere("B: o selo de 'Precisa de você' diz que a conta está incompleta ('parcial' à vista, onda 18d) e o nome falado diz que faltam as decisões", espera(lambda: pg.locator("[data-parcial]").count() == 1 and "sem dados de decisões" in (total.get_attribute("aria-label") or ""), 10), [total.inner_text(), total.get_attribute("aria-label")])
    confere("B: o topo da Hoje diz 'sem dados de decisões' (não '0 decisões')", pg.locator("header").get_by_text(re.compile("sem dados de decisões")).count() == 1 and "0 decisões" not in pg.locator("body").inner_text())
    confere("B: a Hoje diz 'Sem dados de decisões'", main.get_by_text("Sem dados de decisões").count() == 1)
    e.foto("hoje_decisoes_indisponiveis")
    # ---------- C ----------
    selo = pg.locator("[data-selo-ambiente]")
    for rota in ("hoje", "conversa", "motor"):
        pg.goto(f"{e.B}/#/{rota}"); pg.wait_for_timeout(800)
        t = selo.get_attribute("aria-label") if selo.count() else ""
        confere(f"C: selo de ambiente à vista em {rota} (ensaio, dados de demonstração, motor simulado, build)", espera(lambda: selo.count() == 1 and selo.is_visible(), 8) and all(x in (selo.get_attribute("aria-label") or "") for x in ("ensaio", "dados de demonstração", "motor simulado", "build")), t)
    pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(300)
    confere("C: a 390 px o selo continua à vista", selo.is_visible() and "ENSAIO" in selo.inner_text().upper(), selo.inner_text())
    pg.set_viewport_size({"width": 1280, "height": 820})
    e.foto("selo_ambiente_conversa")
    pg.goto(f"{e.B}/#/config/sobre"); pg.wait_for_timeout(1200)
    confere("C: Sobre mostra o build desta tela (data-hora)", main.get_by_text("Build desta tela").count() == 1 and re.search(r"\d\d/\d\d \d\d:\d\d:\d\d", main.inner_text()) is not None)
    # ---------- D ----------
    pg.goto(f"{e.B}/#/motor"); ver = pg.get_by_role("button", name="Verificar com uma inferência real"); ver.wait_for(timeout=15000)
    confere("D: com motor simulado, 'Verificar com uma inferência real' fica desligado e a tela diz por quê", espera(lambda: ver.is_disabled() and main.get_by_text(re.compile("motor SIMULADO")).count() >= 1, 8))
    confere("D: o modelo leva o selo 'motor simulado' e a telemetria diz que é deste computador", main.get_by_text("motor simulado", exact=True).count() >= 1 and pg.locator("[data-telemetria-maquina]").count() == 1)
    e.foto("motor_simulado")
    # ---------- E ----------
    pg.goto(f"{e.B}/#/canais"); err = pg.locator("[data-erro-whatsapp]")
    confere("E: WhatsApp sem o estado do daemon: frase de recuperação à vista", espera(lambda: err.count() == 1 and main.get_by_text(re.compile("o pareamento fica em Configurações")).count() == 1 and main.get_by_role("button", name="Tentar de novo").count() == 1, 30), main.inner_text()[:160].replace("\n", " | "))
    visivel = pg.locator("body").inner_text()
    confere("E: nada de ENOENT nem caminho na tela (fechado)", not re.search(r"ENOENT|/tmp/|/home/", visivel))
    err.locator("summary", has_text="Detalhe técnico").click(); pg.wait_for_timeout(200)
    det = err.locator("details").inner_text()
    confere("E: o detalhe técnico guarda o erro do sistema sem caminho de usuário", "ENOENT" in det and "[caminho]" in det and not re.search(r"/tmp/|/home/", det), det[:160])
    e.foto("whatsapp_erro_recuperacao", mascara=None)
    # ---------- F ----------
    pg.goto(f"{e.B}/#/conversa"); pg.keyboard.press("Control+Shift+O"); e.campo().wait_for(timeout=10000)
    e.campo().fill("plano do quintal xyzzy para a reforma"); pg.keyboard.press("Enter")
    confere("F (preparo): a conversa nasceu pela tela e respondeu", espera(lambda: pg.evaluate("location.hash").startswith("#/conversa/s_") and pg.get_by_text("Certo. (resposta do motor simulado)").count() >= 1, 20), pg.evaluate("location.hash"))
    caixa = pg.get_by_role("combobox", name="Comando rápido"); opc = pg.get_by_role("option")
    def acha():
        pg.keyboard.press("Control+k"); caixa.wait_for(timeout=5000); caixa.fill("quintal xyzzy")
        ok = espera(lambda: any("Conversa ·" in t and "xyzzy" in t for t in opc.all_inner_texts()), 8); pg.keyboard.press("Escape"); return ok
    confere("F: Ctrl K acha a conversa recém-criada logo em seguida", acha())
    pg.reload(); pg.wait_for_selector("main", timeout=15000); pg.wait_for_timeout(800)
    confere("F: e continua achando depois de recarregar", acha())
T.fim()

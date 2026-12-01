# Onda ação e extensões · item 3 (Sala e bots proativos), NA TELA (Agentes › Sala).
#   A3.1 a aba Sessões continua sendo a que abre; a Sala é a aba ao lado
#   A3.2 proatividade nasce DESLIGADA: ninguém fala sozinho; o botão de SILÊNCIO GERAL e o teto por hora estão à vista
#   A3.3 colega de assinatura não aceita gatilho (dito por extenso); colega local: configurar gatilho mostra o texto do servidor; ligado mostra a frase e o teto
#   A3.4 "Falar agora": a fala (ou o registro do que houve) aparece em "Conversa entre eles", só como texto
#   A3.5 silêncio geral: liga na hora, cala o colega (registro "ficou calado"); desligar pede o texto exato; o botão continua à vista com a tela rolada e a 390 px
# Colegas SINTÉTICOS cadastrados pela rota. Tudo simulado (teste/ensaio_tela.py). Uso: R10_DIR=<rascunho> python3 teste/acao_3.py
import os
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_acao")
with T.ensaio("a3") as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    def salva(c):
        st, r = api("sala/colegas/salvar", c); st2, r2 = api("sala/colegas/salvar", {**c, "confirmacao": r.get("resumo", "")}); return st, st2, r2
    a = salva({"id": "vigia", "nome": "Vigia", "papel": "Olha o quadro e diz o que importa. <img src=x onerror=window.__xss=1>", "origem": "subagente", "motor": "local:simulado", "pode": {"ler": True}, "confidencial": "so_local"})
    b = salva({"id": "nuvem", "nome": "Nuvem", "papel": "Lê o pedido fechado e a entrega e devolve passa ou não passa, com achados.", "origem": "assinatura", "motor": "codex", "pode": {"ler": True}})
    confere("A3 (preparo): dois colegas sintéticos cadastrados pela rota (um local, um de assinatura)", a[:2] == (428, 200) and b[:2] == (428, 200), [a, b])
    pg.goto(f"{e.B}/#/agentes"); pg.get_by_role("tablist", name="Agentes, Sala e Tarefas").wait_for(timeout=15000)
    confere("A3.1: Agentes abre na aba Sessões (como sempre) e a Sala é a aba ao lado", pg.get_by_role("tab", name="Sessões").get_attribute("aria-selected") == "true" and pg.locator("[data-sala]").count() == 0)
    pg.get_by_role("tab", name="Sala").click(); S = pg.locator("[data-sala]"); S.wait_for(timeout=10000); sil = S.locator("[data-silencio]")
    confere("A3.2: nasce desligada: 'Ninguém fala sozinho', silêncio desligado, botão à vista, teto por hora escrito", espera(lambda: "Ninguém fala sozinho" in sil.inner_text(), 10) and sil.get_attribute("data-silencio") == "desligado"
            and sil.get_by_role("button", name="Silêncio geral").is_visible() and "Teto por hora" in sil.locator("[data-tetos]").inner_text() and api("sala/bots")[1]["bots"] == [], sil.inner_text().replace("\n", " | "))
    vig = S.locator("[data-colega='vigia']"); nuv = S.locator("[data-colega='nuvem']")
    confere("A3.2: os colegas aparecem, 'Não fala sozinho'; o papel é texto (nenhuma imagem nasce)", espera(lambda: vig.count() == 1 and nuv.count() == 1, 10) and "Não fala sozinho" in vig.inner_text() and "<img src=x" in vig.inner_text() and S.locator("img").count() == 0 and pg.evaluate("window.__xss") is None)
    confere("A3.3: colega de assinatura: sem 'Configurar gatilho', com o motivo", "Só colega local acorda por gatilho" in nuv.inner_text() and nuv.get_by_role("button", name="Configurar gatilho…").count() == 0, nuv.inner_text().replace("\n", " | "))
    e.foto("sala_desligada")
    vig.get_by_role("button", name="Configurar gatilho…").click(); G = vig.locator("[data-gatilhos]")
    confere("A3.3: sem gatilho marcado, 'Conferir e ligar' fica desligado", G.get_by_role("button", name="Conferir e ligar").is_disabled())
    G.get_by_label("A cada intervalo").check(); G.get_by_label("Intervalo em minutos").fill("60"); G.get_by_label("Quando outro colega chamar por @").check(); G.get_by_label("Do que cuidar").fill("o quadro sintético")
    e.foto("gatilhos_form")
    G.get_by_role("button", name="Conferir e ligar").click(); e.dlg().wait_for(timeout=8000); txt = e.dlg().inner_text()
    confere("A3.3: ligar mostra o texto do servidor (gatilhos, teto por hora, só lê, o silêncio cala)", "falar na Sala sem você ter perguntado" in txt and "a cada 60 min" in txt.replace("minutos", "min") and "turnos por hora" in txt and "silêncio geral cala" in txt, txt[:400].replace("\n", " | "))
    pg.keyboard.press("Escape"); espera(lambda: e.dlg().count() == 0, 5)
    confere("A3.3: sem o sim, nada ligou", api("sala/bots")[1]["bots"] == [])
    G.get_by_role("button", name="Conferir e ligar").click(); e.dlg().wait_for(timeout=8000); e.dlg().get_by_role("button", name="Ligar os gatilhos").click()
    lig = vig.locator("[data-bot-ligado]")
    confere("A3.3: ligado: a frase dos gatilhos, o assunto, o teto dele e a próxima fala", espera(lambda: lig.count() == 1, 10) and "Fala sozinho" in lig.inner_text() and "o quadro sintético" in lig.inner_text() and "turnos dele na última hora" in lig.locator("[data-teto]").inner_text() and "próxima fala" in lig.inner_text()
            and "1 colega pode falar" in sil.inner_text(), lig.inner_text().replace("\n", " | ") if lig.count() else vig.inner_text())
    lig.get_by_role("button", name="Falar agora").click(); F = S.locator("[data-falas]")
    confere("A3.4: 'Falar agora' deixa rastro em 'Conversa entre eles' (fala, ou o registro do que houve com o motivo)", espera(lambda: F.locator("[data-fala], [data-registro]").count() >= 1, 40), F.inner_text()[:300].replace("\n", " | "))
    linhas = api("sala/falas")[1]["falas"]
    confere("A3.4: o que a tela mostra é o que o servidor registrou", len(linhas) >= 1 and ("Vigia" in F.inner_text()), [(l["tipo"], l.get("motivo") or (l.get("texto") or "")[:60]) for l in linhas])
    e.foto("sala_ligada")
    sil.get_by_role("button", name="Silêncio geral").click()
    confere("A3.5: silêncio geral liga NA HORA, sem diálogo", espera(lambda: sil.get_attribute("data-silencio") == "ligado" and "Silêncio geral ligado" in sil.inner_text(), 8) and e.dlg().count() == 0 and api("sala/bots")[1]["silencio"]["ligado"] is True, sil.inner_text().replace("\n", " | "))
    n = len(api("sala/falas")[1]["falas"]); lig.get_by_role("button", name="Falar agora").click()
    confere("A3.5: com o silêncio, o colega acordado fica calado (registro com o motivo) e nenhuma fala nova nasce", espera(lambda: len(api("sala/falas")[1]["falas"]) > n, 15) and api("sala/falas")[1]["falas"][0]["tipo"] == "calada" and espera(lambda: F.locator("[data-registro='calada']").count() >= 1, 10), api("sala/falas")[1]["falas"][0])
    pg.set_viewport_size({"width": 390, "height": 600}); pg.evaluate("document.querySelector('[data-falas]').scrollIntoView({block: 'end'})"); pg.wait_for_timeout(400)
    bot = sil.get_by_role("button", name="Desligar o silêncio…")
    caixa = bot.bounding_box()
    confere("A3.5: a 390 px e com a tela rolada até o fim, o botão de silêncio continua À VISTA", bot.is_visible() and caixa is not None and 0 <= caixa["y"] <= 600 - caixa["height"], caixa)
    e.foto("silencio_ligado")
    bot = sil.get_by_role("button", name="Desligar o silêncio…"); bot.click(); e.dlg().wait_for(timeout=8000); txt = e.dlg().inner_text()
    confere("A3.5: desligar o silêncio pede o texto exato do servidor", "Desligar o silêncio geral da Sala" in txt and "1 colega" in txt, txt[:200].replace("\n", " | "))
    e.dlg().get_by_role("button", name="Desligar o silêncio").click()
    confere("A3.5: silêncio desligado", espera(lambda: sil.get_attribute("data-silencio") == "desligado", 8))
    lig.get_by_role("button", name="Desligar os gatilhos").click()
    confere("A3.6: desligar os gatilhos: volta a 'Não fala sozinho'", espera(lambda: vig.locator("[data-bot-desligado]").count() == 1 and api("sala/bots")[1]["bots"][0]["ligado"] is False, 8))
T.fim()

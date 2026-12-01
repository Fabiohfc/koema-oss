# Onda núcleo 2 · item 3 (visão única de tarefa), NA TELA. A régua do servidor está em teste/tarefa_teste.mjs.
#   N2.3.1 conversa comum: o gesto "Acompanhar como tarefa" aparece sob o campo; sem ele não há tarefa (Agentes › Tarefas vazia)
#   N2.3.2 marcada: o botão vira "Tarefa · esperando você"; a aba Tarefas lista por estado, com objetivo · etapa · bloqueio · há quanto tempo
#   N2.3.3 turno que pede cartão: a tarefa fica "esperando você" com o bloqueio; "Precisa de você" abre a TAREFA no ponto que espera decisão;
#          de lá, "Abrir na conversa neste ponto" cai na conversa com o cartão à vista
#   N2.3.4 aprovado: o resultado traz o arquivo com a diferença, a entrega e a linha do tempo; o texto do pedido (com marcação) é texto
#   N2.3.5 critério de pronto guardado; encerrar pede confirmação e vai para "Concluídas"; reabrir; recarregar a página retoma
#   N2.3.6 turno que abre plano vira tarefa sozinho (bloqueio: plano para decidir)
# Uso: R10_DIR=<rascunho> python3 teste/nucleo2_3.py
import os
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_nucleo2")
with T.ensaio("n2_3") as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    cartao = lambda: pg.get_by_role("group", name="Pedido de aprovação")
    lista = lambda: api("h/tarefas")[1]
    S = e.conversa_nova(); api("h/modo", {"sessao": S, "modo": "escrita_aprovada"}); pg.reload(); e.campo().wait_for(timeout=15000)
    def manda(texto): e.campo().fill(texto); pg.keyboard.press("Enter")
    manda("Explique em uma linha o que é uma <b>ata</b>."); espera(lambda: e.proj(S)["status"] == "idle" and len(e.proj(S)["turnos"]) == 1, 30)
    marcar = pg.locator("[data-tarefa-marcar]")
    confere("N2.3.1: conversa comum não é tarefa; o gesto 'Acompanhar como tarefa' está sob o campo", espera(lambda: marcar.count() == 1, 10) and lista()["tarefas"] == [] and api(f"h/tarefa?id={S}")[1]["tarefa"] is None, lista())
    pg.goto(f"{e.B}/#/agentes/tarefas"); pg.get_by_role("tab", name="Tarefas").wait_for(timeout=15000)
    confere("N2.3.1: Agentes tem a aba Tarefas (terceira), e vazia ela diz como uma conversa vira tarefa", pg.get_by_role("tab").all_inner_texts() == ["Sessões", "Sala", "Tarefas"] and pg.get_by_role("tab", name="Tarefas").get_attribute("aria-selected") == "true" and espera(lambda: "Nenhuma tarefa acompanhada" in pg.locator("main").inner_text(), 8), pg.get_by_role("tab").all_inner_texts())
    pg.goto(f"{e.B}/#/conversa/{S}"); e.campo().wait_for(timeout=15000); marcar.wait_for(timeout=10000); marcar.click()
    selo = pg.locator("[data-tarefa-conversa]")
    confere("N2.3.2: marcada pela tela: o botão vira 'Tarefa · esperando você' e o registro guarda o gesto", espera(lambda: selo.count() == 1 and "esperando você" in selo.inner_text(), 10) and e.proj(S) is not None and lista()["por_estado"]["esperando"] == 1, selo.inner_text() if selo.count() else None)
    e.foto("gesto_na_conversa")
    manda("anote a ata"); espera(lambda: cartao().count() == 1, 20); t = api(f"h/tarefa?id={S}")[1]["tarefa"]
    confere("N2.3.3: com o cartão aberto, a tarefa espera você: bloqueio = cartão, com o turno e o seq do pedido", t["estado"] == "esperando" and t["bloqueio"]["tipo"] == "cartao" and t["bloqueio"]["turno"] == 2 and t["bloqueio"]["seq"] > 0, t["bloqueio"])
    pg.goto(f"{e.B}/#/hoje"); abre = pg.locator(f"[data-abre-tarefa='{S}']")
    confere("N2.3.3: em 'Precisa de você' o cartão desta conversa oferece 'Abrir a tarefa'", espera(lambda: abre.count() >= 1 and abre.first.inner_text().strip() == "Abrir a tarefa", 15), abre.count())
    e.foto("precisa_de_voce")
    abre.first.click(); A = pg.locator(f"[data-tarefa-aberta='{S}']"); A.wait_for(timeout=10000); B = A.locator("[data-tarefa-bloqueio]")
    confere("N2.3.3: abriu a TAREFA, no ponto que espera decisão (bloqueio à vista, com o prazo)", espera(lambda: B.count() == 1 and B.get_attribute("data-tarefa-bloqueio") == "cartao" and "Pede a sua aprovação" in B.inner_text() and "turno 2" in B.inner_text() and "fecha às" in B.inner_text(), 10) and B.is_visible(), B.inner_text().replace("\n", " | ") if B.count() else None)
    confere("N2.3.3: o objetivo é o pedido, como TEXTO (as marcas '<b>' escritas; nenhum elemento nasce dele)", "<b>ata</b>" in A.locator("[data-tarefa-objetivo]").inner_text() and A.locator("[data-tarefa-objetivo] b").count() == 0, A.locator("[data-tarefa-objetivo]").inner_text())
    e.foto("tarefa_esperando")
    B.locator("[data-abre-ponto]").click()
    confere("N2.3.3: 'Abrir na conversa neste ponto' cai na conversa, com o cartão à vista", espera(lambda: f"#/conversa/{S}" in pg.url and cartao().count() == 1 and cartao().is_visible(), 15), pg.url)
    cartao().get_by_role("button", name="Uma vez", exact=True).click(); espera(lambda: e.proj(S)["status"] == "idle", 25)
    pg.goto(f"{e.B}/#/agentes/tarefas"); L = pg.locator(f"[data-tarefa='{S}']"); L.wait_for(timeout=10000); txt = L.inner_text()
    confere("N2.3.2: a lista mostra a tarefa no grupo 'Esperando você' com objetivo · etapa · bloqueio · há quanto tempo", pg.locator("[data-grupo='esperando']").count() == 1 and "Etapa 2 de 2" in txt and "Para você conferir" in txt and ("agora" in txt or "há" in txt), txt.replace("\n", " | "))
    e.foto("lista_tarefas")
    L.click(); A.wait_for(timeout=10000); Rz = A.locator("[data-tarefa-resultado]")
    confere("N2.3.4: o resultado traz o arquivo alterado, a entrega (última resposta) e a linha do tempo com cada passo", espera(lambda: A.locator("[data-tarefa-arquivo]").count() == 1 and "ata.md" in A.locator("[data-tarefa-arquivo]").inner_text(), 10) and A.locator("[data-tarefa-entrega]").count() == 1 and all(x in A.locator("[data-tarefa-tempo]").inner_text() for x in ("Você pediu", "Aprovação", "Arquivo", "Koema respondeu")), Rz.inner_text()[:300].replace("\n", " | "))
    A.locator("[data-diferenca]").click()
    confere("N2.3.4: 'Ver a diferença' abre o que mudou no arquivo (pela rota que já existia)", espera(lambda: A.locator("[data-diferenca-texto]").count() == 1 and "+ # Ata" in A.locator("[data-diferenca-texto]").inner_text(), 10), A.locator("[data-diferenca-texto]").inner_text()[:120] if A.locator("[data-diferenca-texto]").count() else None)
    A.locator("[data-criterio]").fill("ata gravada e conferida por mim"); A.get_by_role("button", name="Guardar").click()
    confere("N2.3.5: o critério de pronto fica guardado (no registro da conversa)", espera(lambda: api(f"h/tarefa?id={S}")[1]["tarefa"]["criterio"] == "ata gravada e conferida por mim" and "ata gravada e conferida por mim" in A.inner_text(), 10))
    confere("N2.3.5: guardar o critério não troca o objetivo (continua o pedido do nascimento)", "<b>ata</b>" in A.locator("[data-tarefa-objetivo]").inner_text(), A.locator("[data-tarefa-objetivo]").inner_text())
    e.foto("tarefa_resultado")
    A.locator("[data-encerrar]").click(); e.dlg().wait_for(timeout=8000)
    confere("N2.3.5: encerrar pede confirmação e diz que nada é apagado", "continuam como estão" in e.dlg().inner_text(), e.dlg().inner_text()[:200])
    pg.keyboard.press("Escape"); espera(lambda: e.dlg().count() == 0, 5)
    confere("N2.3.5: sem o sim, a tarefa continua aberta", api(f"h/tarefa?id={S}")[1]["tarefa"]["estado"] == "esperando")
    A.locator("[data-encerrar]").click(); e.dlg().wait_for(timeout=8000); e.dlg().get_by_role("button", name="Encerrar a tarefa").click()
    confere("N2.3.5: encerrada: estado 'concluída', com 'Reabrir'", espera(lambda: api(f"h/tarefa?id={S}")[1]["tarefa"]["estado"] == "concluida" and A.locator("[data-tarefa-encerrada]").count() == 1, 10))
    pg.reload(); pg.locator(f"[data-tarefa-aberta='{S}']").wait_for(timeout=15000)
    confere("N2.3.5: recarregar a página retoma a mesma tarefa aberta (o endereço guarda qual)", f"#/agentes/tarefas/{S}" in pg.url and "concluída" in pg.locator(f"[data-tarefa-aberta='{S}']").inner_text())
    pg.locator("[data-tarefa-encerrada]").get_by_role("button", name="Reabrir").click()
    confere("N2.3.5: reabrir volta a 'esperando você'", espera(lambda: api(f"h/tarefa?id={S}")[1]["tarefa"]["estado"] == "esperando", 10))
    ev = [x for x in api(f"h/sessao?id={S}&desde=0")[1]["eventos"] if x["type"].startswith("task.")]
    confere("N2.3.5: marcar, critério, encerrar e reabrir são eventos da TELA no registro (nenhum outro estado)", [x["type"] for x in ev] == ["task.marked", "task.marked", "task.closed", "task.marked"] and all(x["origin"] == "tela" for x in ev), [(x["type"], x["origin"]) for x in ev])
    # plano: vira tarefa sozinho
    S2 = e.conversa_nova(); api("h/modo", {"sessao": S2, "modo": "escrita_aprovada"}); api("h/planejar", {"sessao": S2, "ligado": True}); pg.reload(); e.campo().wait_for(timeout=15000)
    manda("planeje a ata e a pendência"); espera(lambda: e.proj(S2)["status"] == "idle" and len(e.proj(S2)["turnos"]) == 1, 30); t2 = api(f"h/tarefa?id={S2}")[1]["tarefa"]
    confere("N2.3.6: turno que abre plano vira tarefa sozinho: bloqueio 'plano', etapas do plano", t2 is not None and t2["origem"] == "plano" and t2["bloqueio"]["tipo"] == "plano" and [x["texto"] for x in t2["etapas"]] == ["Gravar a ata da reunião", "Abrir a pendência de revisão"], t2 and t2["bloqueio"])
    pg.goto(f"{e.B}/#/agentes/tarefas"); pg.locator(f"[data-tarefa='{S2}']").wait_for(timeout=10000)
    confere("N2.3.6: na lista, as duas tarefas, cada uma com o seu bloqueio", "Plano para você decidir" in pg.locator(f"[data-tarefa='{S2}']").inner_text() and pg.locator("[data-tarefa]").count() == 2, pg.locator("[data-tarefas]").inner_text()[:300].replace("\n", " | "))
    e.foto("lista_duas")
T.fim()

# Onda uso diário · item 10: tarefas agendadas, o que faltava pela tela (a prova por espera de horário real fica para produção).
#   D10.1 editor: "ou nos dias do mês" grava o gatilho por dia do mês (texto do servidor no salvar); a lista diz "dia 1, 15 de cada mês"
#   D10.2 dia do mês inválido (40): o erro do servidor aparece no próprio campo e nada é salvo
#   D10.3 execução em curso: o histórico mostra "Cancelar esta execução"; confirmado, a execução fecha como "cancelada por você"
# Tudo simulado e sintético (teste/ensaio_tela.py; o passo lento é um pedido "devagar" ao motor de mentira). Uso: R10_DIR=<rascunho> python3 teste/diario_10.py
import re
import ensaio_tela as T
with T.ensaio("d10") as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    principal, dlg = pg.locator("main"), e.dlg
    def salva_ativa(d, ativa=True):
        st, pv = api("f/salvar", {"definicao": d}); st, s = api("f/salvar", {"definicao": d, "confirmacao": pv.get("resumo")})
        if not ativa: return st
        st, pv = api("f/ativar", {"id": s["id"], "versao": s["versao"], "sha": s["sha"]}); st, _ = api("f/ativar", {"id": s["id"], "versao": s["versao"], "sha": s["sha"], "confirmacao": pv.get("resumo")}); return st
    LER = [{"id": "ler", "tipo": "ler_fonte", "params": {"fonte": "quadro"}}]
    confere("D10 (preparo): automação de horário salva pelo servidor", salva_ativa({"id": "mensal", "nome": "mensal", "gatilhos": [{"id": "g", "tipo": "horario", "hora": "08:00", "dia_util": True}], "passos": LER}, ativa=False) == 200)
    # ---------- D10.1 ----------
    pg.goto(f"{e.B}/#/automacoes/mensal"); campo = pg.get_by_label("Dias do mês"); campo.wait_for(timeout=15000)
    confere("D10.1: o editor oferece 'ou nos dias do mês' ao lado de 'só em dia útil' (que continua lá)", pg.get_by_text("só em dia útil").count() == 1)
    campo.fill("1, 15"); campo.press("Tab")
    confere("D10.1: com dias do mês, 'só em dia útil' fica desligado (não se combinam)", espera(lambda: principal.locator("label", has_text="só em dia útil").locator("input").is_disabled(), 5))
    e.foto("editor_dias_do_mes")
    principal.get_by_role("button", name="Salvar", exact=True).click(); dlg().wait_for(timeout=8000)
    confere("D10.1: salvar mostra o texto do servidor", "Salvar rascunho do fluxo \"mensal\"" in dlg().inner_text(), dlg().inner_text()[:100])
    dlg().get_by_role("button", name=re.compile("^Salvar")).click()
    det = lambda: api("f/fluxo?id=mensal")[1]
    confere("D10.1: o servidor guardou o gatilho por dia do mês", espera(lambda: det().get("definicao", {}).get("gatilhos", [{}])[0].get("dias_mes") == [1, 15], 8), det().get("definicao", {}).get("gatilhos"))
    pg.goto(f"{e.B}/#/automacoes"); pg.wait_for_timeout(800)
    confere("D10.1: a lista diz 'dia 1, 15 de cada mês às 08:00'", espera(lambda: principal.get_by_text("dia 1, 15 de cada mês às 08:00").count() >= 1, 8), principal.inner_text()[:200].replace("\n", " | "))
    # ---------- D10.2 ----------
    pg.goto(f"{e.B}/#/automacoes/mensal"); campo.wait_for(timeout=15000); campo.fill("1, 40"); campo.press("Tab")
    principal.get_by_role("button", name="Salvar", exact=True).click(); pg.wait_for_timeout(800)
    confere("D10.2: dia 40: o erro do servidor fica no campo e nada é salvo", campo.get_attribute("aria-invalid") == "true" and dlg().count() == 0 and det()["definicao"]["gatilhos"][0]["dias_mes"] == [1, 15], principal.locator("[role=alert]").all_inner_texts()[:2])
    e.foto("editor_dia_invalido", larguras=((390, 844),))
    campo.fill("1, 15"); campo.press("Tab")  # volta ao que está salvo: o editor sem mudança deixa sair sem perguntar
    # ---------- D10.3 ----------
    confere("D10 (preparo): automação lenta (pedido 'devagar' ao motor de mentira) ligada", salva_ativa({"id": "lenta", "nome": "lenta", "gatilhos": [{"id": "m", "tipo": "manual"}],
        "passos": [{"id": "pedir", "tipo": "pedir_koema", "params": {"pedido": "responda devagar, por favor"}}, {"id": "avisar", "tipo": "aviso_app", "params": {"titulo": "Não devia sair", "texto": "x"}}]}) == 200)
    pg.goto(f"{e.B}/#/automacoes/lenta/historico"); pg.wait_for_selector("main", timeout=15000)
    pg.evaluate("""() => { void fetch('/api/k/f/rodar', { method: 'POST', headers: { 'content-type': 'application/json', 'x-koema-token': document.querySelector('meta[name=koema-token]').content }, body: JSON.stringify({ id: 'lenta' }) }); }""")  # sem devolver a promessa: o evaluate não espera a execução acabar
    cancelar = pg.get_by_role("button", name="Cancelar esta execução")
    rodando = espera(lambda: any(x.get("resultado") == "rodando" for x in api("f/historico?id=lenta")[1]["execucoes"]), 10)
    pg.reload()
    confere("D10.3: com a execução rodando, o histórico mostra 'Cancelar esta execução'", rodando and espera(lambda: cancelar.count() == 1, 8), [(x.get("resultado"), x.get("motivo")) for x in api("f/historico?id=lenta")[1]["execucoes"]])
    e.foto("historico_rodando", larguras=((1280, 820),))
    cancelar.click(); dlg().wait_for(timeout=8000); dlg().get_by_role("button", name="Cancelar a execução").click()
    hist = lambda: api("f/historico?id=lenta")[1]["execucoes"]
    confere("D10.3: a execução fecha como 'cancelada' e o passo seguinte não rodou", espera(lambda: hist() and hist()[0]["resultado"] == "cancelada", 15) and [p["id"] for p in hist()[0].get("passos", [])] == ["pedir"], [hist()[0].get("resultado"), [p["id"] for p in hist()[0].get("passos", [])]] if hist() else None)
    confere("D10.3: a tela diz 'cancelada por você'", espera(lambda: (pg.reload(), pg.wait_for_timeout(500), principal.get_by_text("cancelada por você").count() >= 1)[-1], 10))
    e.foto("historico_cancelada")
    confere("D10.3: nenhum aviso de falha nem o aviso do passo seguinte", not any(re.search("Falhou|Não devia sair", a.get("titulo", "")) for a in api("f/avisos")[1]["avisos"]))
    confere("D10 (item 8): a sessão da automação não entra no aviso 'conversas mudaram' (só conta conversa da lista)", pg.locator("[data-mudancas]").count() == 0)
T.fim()

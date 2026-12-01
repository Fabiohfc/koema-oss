# Onda ação e extensões · item 4 (gatilho por evento em Automações: "quando X, faça Y"), NA TELA.
#   A4.1 o editor oferece "quando acontecer um evento" (os outros três continuam); arquivo novo pede a pasta; o teto de disparos por hora está no campo
#   A4.2 pasta inválida: o erro do servidor fica no campo e nada é salvo
#   A4.3 salvar mostra o texto do servidor com a frase do gatilho; a lista diz "quando aparecer arquivo novo em … até 1 por hora"
#   A4.4 ligada: o arquivo que JÁ existia não dispara; um arquivo novo dispara (histórico "por evento"); o seguinte, acima do teto, fica "pulada" com o motivo
# O motor de automações do ensaio anda a cada 30 s (de verdade): este teste espera esses tiques. Uso: R10_DIR=<rascunho> python3 teste/acao_4.py
import os, re
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_acao")
with T.ensaio("a4") as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    principal, dlg = pg.locator("main"), e.dlg
    pasta = f"{e.WORK}/entrada"; os.makedirs(pasta, exist_ok=True); open(f"{pasta}/ja-existia.txt", "w").write("antes\n")
    d = {"id": "quando-arquivo", "nome": "quando-arquivo", "gatilhos": [{"id": "g", "tipo": "manual"}], "passos": [{"id": "avisar", "tipo": "aviso_app", "params": {"titulo": "Arquivo novo", "texto": "chegou arquivo na pasta de entrada"}}]}
    st, pv = api("f/salvar", {"definicao": d}); st, s = api("f/salvar", {"definicao": d, "confirmacao": pv.get("resumo")})
    confere("A4 (preparo): automação manual salva pelo servidor", st == 200, st)
    pg.goto(f"{e.B}/#/automacoes/quando-arquivo"); tipo = pg.get_by_label("Tipo do gatilho 1"); tipo.wait_for(timeout=15000)
    confere("A4.1: o seletor tem os quatro tipos (os três de antes e o evento)", tipo.locator("option").all_inner_texts() == ["só quando eu mandar", "em um horário", "a cada tantos minutos", "quando acontecer um evento"], tipo.locator("option").all_inner_texts())
    tipo.select_option("evento"); ev = pg.get_by_label("Evento", exact=True)
    confere("A4.1: escolhido evento: os quatro eventos e o teto de disparos por hora (4 por padrão)", espera(lambda: ev.count() == 1, 5) and len(ev.locator("option").all()) == 4 and pg.get_by_label("Disparos por hora").input_value() == "4" and "só o que chegar depois" in principal.inner_text())
    ev.select_option("arquivo_novo"); campo = pg.get_by_label("Pasta observada"); campo.fill("pasta-relativa"); pg.get_by_label("Disparos por hora").fill("1")
    principal.get_by_role("button", name="Salvar", exact=True).click(); pg.wait_for_timeout(900)
    confere("A4.2: pasta inválida: erro do servidor no campo, nada salvo", campo.get_attribute("aria-invalid") == "true" and dlg().count() == 0 and api("f/fluxo?id=quando-arquivo")[1]["definicao"]["gatilhos"][0]["tipo"] == "manual", principal.locator("[role=alert]").all_inner_texts()[:2])
    e.foto("editor_evento_invalido")
    campo.fill(pasta); principal.get_by_role("button", name="Salvar", exact=True).click(); dlg().wait_for(timeout=8000); txt = dlg().inner_text()
    confere("A4.3: salvar mostra o texto do servidor com a frase do gatilho por evento", "quando aparecer arquivo novo em" in txt and "até 1 por hora" in txt, txt[:300].replace("\n", " | "))
    dlg().get_by_role("button", name=re.compile("^Salvar")).click()
    det = lambda: api("f/fluxo?id=quando-arquivo")[1]
    confere("A4.3: o servidor guardou o gatilho", espera(lambda: det()["definicao"]["gatilhos"][0] == {"id": "g", "tipo": "evento", "evento": "arquivo_novo", "pasta": pasta, "max_por_hora": 1}, 8), det()["definicao"]["gatilhos"])
    e.foto("editor_evento")
    v = det(); ult = v.get("versao") or v["definicao"].get("versao"); sit = [x for x in api("f/fluxos")[1]["fluxos"] if x["id"] == "quando-arquivo"][0]
    st, pv = api("f/ativar", {"id": "quando-arquivo", "versao": sit["ultima_versao"], "sha": v.get("sha")}); st, _ = api("f/ativar", {"id": "quando-arquivo", "versao": sit["ultima_versao"], "sha": v.get("sha"), "confirmacao": pv.get("resumo")})
    confere("A4.4 (preparo): automação ligada pelo servidor (texto exato)", st == 200, [st, str(pv)[:200]])
    pg.goto(f"{e.B}/#/automacoes"); pg.wait_for_timeout(800)
    confere("A4.3: a lista diz a frase do gatilho por evento", espera(lambda: principal.get_by_text("quando aparecer arquivo novo em", exact=False).count() >= 1 and "até 1 por hora" in principal.inner_text(), 8), principal.inner_text()[:240].replace("\n", " | "))
    hist = lambda: api("f/historico?id=quando-arquivo")[1]["execucoes"]
    pg.wait_for_timeout(36000)  # um tique inteiro do motor (30 s): a linha de base
    confere("A4.4: o arquivo que já existia NÃO disparou", hist() == [], hist())
    open(f"{pasta}/novo-1.txt", "w").write("um\n")
    confere("A4.4: arquivo novo: a automação dispara, por evento, e termina certo", espera(lambda: any(x.get("resultado") == "certo" and (x.get("gatilho") or {}).get("tipo") == "evento" for x in hist()), 45), [(x.get("resultado"), x.get("gatilho")) for x in hist()])
    open(f"{pasta}/novo-2.txt", "w").write("dois\n")
    confere("A4.4: o seguinte, acima do teto de 1 por hora, fica 'pulada' com o motivo", espera(lambda: any(x.get("resultado") == "pulada" and "teto de 1 disparo(s) por hora" in (x.get("motivo") or "") for x in hist()), 45) and sum(1 for x in hist() if x.get("resultado") == "certo") == 1, [(x.get("resultado"), x.get("motivo")) for x in hist()])
    pg.goto(f"{e.B}/#/automacoes/quando-arquivo/historico"); pg.wait_for_selector("main", timeout=15000)
    confere("A4.4: o histórico na tela mostra a execução 'por evento' e a pulada com o motivo do teto", espera(lambda: "por evento" in principal.inner_text() and "teto de 1 disparo(s) por hora" in principal.inner_text(), 10), principal.inner_text()[:400].replace("\n", " | "))
    e.foto("historico_evento")
T.fim()

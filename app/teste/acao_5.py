# Onda ação e extensões · item 5 (Automações em grafo), NA TELA.
#   A5.1 o editor abre em Lista (como sempre); o alternador Lista | Grafo mostra o MESMO rascunho como nós e ligações (condição com "sim"/"não")
#   A5.2 no grafo nada se perde: acrescentar passo, mudar a ordem e tirar; clicar num nó abre o painel daquele passo (o mesmo da lista)
#   A5.3 arrastar um nó grava só o desenho: a versão, o sha e a versão ATIVA não mudam, e o editor não fica com "mudança não salva"; recarregar mantém; Organizar volta
#   A5.4 durante a execução o caminho acende por passo (rodando → certo, ligação percorrida, Fim)
#   A5.5 no Histórico, a execução passada abre desenhada sobre a versão QUE RODOU (mesmo depois de a automação ganhar versão nova)
# Tudo simulado (teste/ensaio_tela.py). Uso: R10_DIR=<rascunho> python3 teste/acao_5.py
import os
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_acao")
with T.ensaio("a5") as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    principal, dlg = pg.locator("main"), e.dlg
    def salva(d, ativa=True):
        st, pv = api("f/salvar", {"definicao": d}); st, s = api("f/salvar", {"definicao": d, "confirmacao": pv.get("resumo")})
        if st != 200 or not ativa: return st, s
        st, pv = api("f/ativar", {"id": s["id"], "versao": s["versao"], "sha": s["sha"]}); st, _ = api("f/ativar", {"id": s["id"], "versao": s["versao"], "sha": s["sha"], "confirmacao": pv.get("resumo")}); return st, s
    CAM = {"id": "caminho", "nome": "caminho", "gatilhos": [{"id": "m", "tipo": "manual"}], "passos": [{"id": "ler", "tipo": "ler_fonte", "params": {"fonte": "quadro"}},
           {"id": "se", "tipo": "condicao", "params": {"esquerda": "tem pendência", "operador": "nao_vazio", "se_falso": "encerrar"}}, {"id": "avisar", "tipo": "aviso_app", "params": {"titulo": "Quadro", "texto": "há pendência"}}]}
    st, s1 = salva(CAM)
    confere("A5 (preparo): automação de três passos (com condição) salva e ligada", st == 200, [st, str(s1)[:200]])
    sit = lambda i: [x for x in api("f/fluxos")[1]["fluxos"] if x["id"] == i][0]
    antes = (sit("caminho")["versao_ativa"], api("f/fluxo?id=caminho")[1]["sha"])
    pg.goto(f"{e.B}/#/automacoes/caminho"); visao = pg.get_by_role("radiogroup", name="Visão dos passos"); visao.wait_for(timeout=15000)
    confere("A5.1: o editor abre em Lista, com a lista de passos de sempre", visao.get_by_role("radio", name="Lista").get_attribute("aria-checked") == "true" and principal.get_by_role("region", name="Passos").count() + principal.locator("section[aria-label='Passos']").count() >= 1 and pg.locator("[data-grafo]").count() == 0)
    visao.get_by_role("radio", name="Grafo").click(); G = pg.locator("[data-grafo]"); G.wait_for(timeout=8000)
    nos = lambda: G.locator("[data-no]").evaluate_all("els => els.map(e => e.dataset.no)")
    ligs = lambda: G.locator("[data-ligacao]").evaluate_all("els => els.map(e => e.dataset.ligacao)")
    confere("A5.1: o grafo mostra o gatilho, os três passos e o Fim", nos() == ["@gatilho:m", "ler", "se", "avisar", "@fim"], nos())
    confere("A5.1: as ligações saem da lista: a condição tem 'sim' para o passo seguinte e 'não' para o Fim", ligs() == ["@gatilho:m>dispara>ler", "ler>segue>se", "se>verdadeiro>avisar", "se>falso>@fim", "avisar>segue>@fim"] and G.locator("text").evaluate_all("els => els.map(e => e.textContent)") == ["sim", "não"], ligs())
    confere("A5.2: nesta visão a lista de passos dá lugar ao grafo, e o painel do passo continua (o mesmo)", principal.locator("section[aria-label='Passos']").count() == 0 and principal.locator("section[aria-label='Passo 1']").count() == 1 and principal.get_by_label("Acrescentar um passo").count() == 1)
    G.locator("[data-no='avisar']").click()
    confere("A5.2: clicar num nó abre o painel daquele passo", espera(lambda: principal.locator("section[aria-label='Passo 3']").count() == 1 and G.locator("[data-no='avisar']").get_attribute("aria-pressed") == "true", 5))
    e.foto("grafo_editor")
    # ---------- arrastar ----------
    no = G.locator("[data-no='ler']"); c0 = no.bounding_box()
    pg.mouse.move(c0["x"] + 20, c0["y"] + 20); pg.mouse.down(); pg.mouse.move(c0["x"] + 60, c0["y"] + 70, steps=6); pg.mouse.move(c0["x"] + 80, c0["y"] + 110, steps=6); pg.mouse.up()
    est = pg.locator("[data-grafo-estado]")
    confere("A5.3: arrastar move o nó e a tela diz que só o desenho foi guardado", espera(lambda: "Desenho guardado" in est.inner_text(), 8) and abs(no.bounding_box()["y"] - c0["y"]) > 40, est.inner_text())
    des = api("f/desenho?id=caminho")[1]
    confere("A5.3: o servidor guardou a posição; a versão, o sha e a versão ATIVA são os mesmos; o editor não ficou com mudança não salva", "ler" in des.get("pos", {}) and (sit("caminho")["versao_ativa"], api("f/fluxo?id=caminho")[1]["sha"]) == antes and sit("caminho")["estado"] == "ativo"
            and principal.get_by_role("button", name="Salvar", exact=True).is_disabled(), [des.get("pos"), sit("caminho")["versao_ativa"], antes])
    y1 = no.bounding_box()["y"]; pg.reload(); G.wait_for(timeout=15000)
    confere("A5.3: recarregada, a tela volta no Grafo (escolha guardada) com o nó onde foi deixado", espera(lambda: G.locator("[data-no='ler']").count() == 1, 8) and visao.get_by_role("radio", name="Grafo").get_attribute("aria-checked") == "true" and api("f/desenho?id=caminho")[1]["pos"]["ler"] == des["pos"]["ler"])
    G.get_by_role("button", name="Organizar").click()
    confere("A5.3: Organizar volta ao leiaute automático (e grava só o desenho)", espera(lambda: api("f/desenho?id=caminho")[1]["pos"]["ler"][1] == 0, 8) and (sit("caminho")["versao_ativa"], api("f/fluxo?id=caminho")[1]["sha"]) == antes, api("f/desenho?id=caminho")[1]["pos"])
    # ---------- editar pelo grafo ----------
    principal.get_by_label("Acrescentar um passo").select_option("aviso_app")
    confere("A5.2: acrescentar um passo pelo grafo: o nó novo entra antes do Fim, ligado", espera(lambda: len(nos()) == 6 and nos()[-2].startswith("aviso") and ligs()[-1].endswith(">segue>@fim"), 5), nos())
    principal.get_by_role("button", name="Mover o passo para antes").click()
    confere("A5.2: mudar a ordem pelo grafo muda as ligações (o passo novo vem antes de 'avisar')", espera(lambda: nos().index("avisar") == 4 and "se>verdadeiro>" + nos()[3] in ligs(), 5), [nos(), ligs()])
    principal.get_by_role("button", name="Tirar o passo escolhido").click()
    confere("A5.2: tirar o passo escolhido: o grafo volta aos três passos", espera(lambda: nos() == ["@gatilho:m", "ler", "se", "avisar", "@fim"], 5), nos())
    visao.get_by_role("radio", name="Lista").click()
    confere("A5.2: voltar para Lista mostra a mesma lista (as duas visões são o mesmo rascunho)", espera(lambda: principal.locator("section[aria-label='Passos']").count() == 1 and pg.locator("[data-grafo]").count() == 0, 5))
    # ---------- acende durante a execução ----------
    LENTA = {"id": "lenta", "nome": "lenta", "gatilhos": [{"id": "m", "tipo": "manual"}], "passos": [{"id": "pedir", "tipo": "pedir_koema", "params": {"pedido": "responda devagar, por favor"}}, {"id": "avisar", "tipo": "aviso_app", "params": {"titulo": "Pronto", "texto": "terminou"}}]}
    st, s2 = salva(LENTA); confere("A5 (preparo): automação lenta salva e ligada", st == 200, st)
    pg.evaluate("window.localStorage.setItem('koema_fluxo_visao', 'grafo')"); pg.goto(f"{e.B}/#/automacoes/lenta"); G.wait_for(timeout=15000)
    confere("A5.4: antes de rodar, nenhum nó pintado e a tela diz que não há execução", espera(lambda: "Ainda sem execução para pintar" in est.inner_text(), 8) and G.locator("[data-no='pedir']").get_attribute("data-estado") == "")
    pg.evaluate("""() => { void fetch('/api/k/f/rodar', { method: 'POST', headers: { 'content-type': 'application/json', 'x-koema-token': document.querySelector('meta[name=koema-token]').content }, body: JSON.stringify({ id: 'lenta' }) }); }""")
    confere("A5.4: enquanto roda, o passo em curso acende como 'rodando' e o seguinte ainda não", espera(lambda: G.locator("[data-no='pedir']").get_attribute("data-estado") == "rodando", 15) and G.locator("[data-no='avisar']").get_attribute("data-estado") in ("nao_percorrido", "") and "Rodando agora" in est.inner_text(),
            [G.locator("[data-no='pedir']").get_attribute("data-estado"), est.inner_text()[:80]])
    e.foto("grafo_rodando", larguras=((1280, 820),))
    confere("A5.4: terminou: os dois passos 'certo', as ligações percorridas e o Fim alcançado", espera(lambda: G.locator("[data-no='avisar']").get_attribute("data-estado") == "certo", 60) and G.locator("[data-no='pedir']").get_attribute("data-estado") == "certo"
            and G.locator("[data-ligacao='pedir>segue>avisar']").get_attribute("data-percorrida") == "sim" and G.locator("[data-ligacao='avisar>segue>@fim']").get_attribute("data-percorrida") == "sim" and G.locator("[data-no='@fim']").get_attribute("data-estado") == "chegou",
            [G.locator("[data-no]").evaluate_all("els => els.map(e => e.dataset.no + '=' + e.dataset.estado)"), est.inner_text()[:100]])
    e.foto("grafo_percorrido")
    # ---------- execução passada sobre a versão que rodou ----------
    st, s3 = salva({**LENTA, "passos": LENTA["passos"] + [{"id": "avisar-2", "tipo": "aviso_app", "params": {"titulo": "Novo", "texto": "passo da versão 2"}}]}, ativa=False)
    confere("A5.5 (preparo): a automação ganhou a versão 2, com um passo a mais", st == 200 and s3["versao"] == 2, s3)
    pg.goto(f"{e.B}/#/automacoes/lenta/historico"); pg.wait_for_selector("main", timeout=15000)
    linha = principal.locator("button[aria-expanded]").first; linha.wait_for(timeout=10000); linha.click(); X = principal.locator("[data-grafo-execucao]")
    confere("A5.5: a execução passada abre desenhada sobre a versão 1 (a que rodou): dois passos, não três; só leitura", espera(lambda: X.count() == 1 and X.locator("[data-no]").count() == 4, 10) and "Versão 1 que rodou" in X.inner_text() and "só leitura" in X.inner_text()
            and X.locator("[data-no]").evaluate_all("els => els.map(e => e.dataset.no)") == ["@gatilho:m", "pedir", "avisar", "@fim"] and X.locator("[data-no='pedir']").get_attribute("data-estado") == "certo" and X.get_by_role("button", name="Organizar").count() == 0, X.inner_text()[:200].replace("\n", " | ") if X.count() else None)
    e.foto("historico_grafo")
    pg.set_viewport_size({"width": 390, "height": 844}); pg.goto(f"{e.B}/#/automacoes/caminho"); visao.wait_for(timeout=15000)
    confere("A5.6: em tela estreita o editor abre em Lista (o grafo é escolha)", visao.get_by_role("radio", name="Lista").get_attribute("aria-checked") == "true" and pg.locator("[data-grafo]").count() == 0)
    pg.set_viewport_size({"width": 1280, "height": 820})
T.fim()

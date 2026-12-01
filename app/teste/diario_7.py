# Onda uso diário · item 7: trajetória auditável da sessão, NA TELA, com busca.
#   D7.1 Configurações › Sessões › "Ver trajetória" abre os eventos da sessão (ferramentas, cartões, arquivos), com turno e número do evento
#   D7.2 buscar pelo nome de uma ferramenta deixa só os eventos dela; buscar o que não existe diz por quê (estado vazio)
#   D7.3 do evento, "Abrir a conversa" leva à conversa daquela sessão; exportar continua no mesmo lugar
# Tudo simulado e sintético (teste/ensaio_tela.py). Uso: R10_DIR=<rascunho> python3 teste/diario_7.py
import ensaio_tela as T
with T.ensaio("d7") as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    cartao = lambda: pg.get_by_role("group", name="Pedido de aprovação")
    S = e.conversa_nova(); api("h/modo", {"sessao": S, "modo": "escrita_aprovada"}); pg.reload(); e.campo().wait_for(timeout=15000)
    e.campo().fill("Grave a nota"); pg.keyboard.press("Enter"); cartao().wait_for(timeout=15000)
    cartao().get_by_role("button", name="Uma vez", exact=True).click(); espera(lambda: e.proj(S)["status"] == "idle", 15)
    e.campo().fill("veja o quadro"); pg.keyboard.press("Enter")
    confere("D7 (preparo): dois turnos, um com escrita aprovada e um com leitura do quadro", espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == 2)(e.proj(S)), 20))
    pg.goto(f"{e.B}/#/config/sessoes"); pg.wait_for_selector("main", timeout=15000)
    ver = pg.get_by_role("button", name="Ver trajetória"); ver.first.wait_for(timeout=15000)
    confere("D7.1: cada sessão tem 'Ver trajetória' ao lado de 'Exportar trajetória'", ver.count() == 1 and pg.get_by_role("button", name="Exportar trajetória").count() == 1)
    ver.first.click(); tj = pg.locator("[data-trajetoria]"); tj.wait_for(timeout=10000); linhas = tj.locator("li")
    txt = tj.inner_text()
    confere("D7.1: a trajetória lista ferramentas, o cartão e o arquivo, com turno e número do evento", espera(lambda: linhas.count() >= 4, 8) and all(x in tj.inner_text() for x in ("turno 1 · evento", "turno 2 · evento", "Cartão:", "Arquivo")) and all(int(l.split("evento ")[1].split()[0]) < 100 for l in linhas.all_inner_texts()), txt[:200].replace("\n", " | "))
    e.foto("trajetoria_aberta")
    busca = tj.get_by_role("searchbox", name="Buscar na trajetória")
    busca.fill("quadro")
    confere("D7.2: buscar 'quadro' deixa só os eventos dessa ferramenta (todos do turno 2)", espera(lambda: linhas.count() >= 1 and all("quadro" in l.lower() and "turno 2" in l for l in linhas.all_inner_texts()), 5), linhas.all_inner_texts()[:3])
    busca.fill("gravar")
    confere("D7.2: buscar 'gravar' acha a chamada e o cartão do turno 1", espera(lambda: any(l.startswith("turno 1") and "Cartão" in l for l in linhas.all_inner_texts()) and all("turno 1" in l for l in linhas.all_inner_texts()), 5), linhas.all_inner_texts()[:3])
    e.foto("trajetoria_busca")
    busca.fill("nada-com-este-nome")
    confere("D7.2: busca sem resultado diz o que a busca olha (estado vazio)", espera(lambda: linhas.count() == 0 and "Nada com esse nome" in tj.inner_text(), 5))
    e.foto("trajetoria_vazia", larguras=((390, 844),))
    busca.fill("gravar"); tj.get_by_role("link", name="Abrir a conversa").first.click()
    confere("D7.3: 'Abrir a conversa' leva à conversa daquela sessão", espera(lambda: pg.evaluate("location.hash") == f"#/conversa/{S}", 8))
T.fim()

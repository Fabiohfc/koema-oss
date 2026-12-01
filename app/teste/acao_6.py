# Onda ação e extensões · item 6 (proveniência e esquecer na memória), NA TELA (Memória › De onde veio).
#   A6.1 cada proposta que o app mandou à memória aparece com a conversa de origem (link) e a data
#   A6.2 "esquecer o que veio da conversa X": PRÉVIA do que sai (nada saiu ainda); só as daquela conversa
#   A6.3 esquecer pede o texto do servidor (cartão) e manda para a lixeira DO APP; a outra conversa não é tocada; o limite está escrito
#   A6.4 restaurar devolve
# Tudo simulado (teste/ensaio_tela.py; o kernel do ensaio é de mentira). Uso: R10_DIR=<rascunho> python3 teste/acao_6.py
import os
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_acao")
KERNEL = """import sys, json
# kernel de MENTIRA do ensaio (a casa da ponte de ensaio é trocada): aceita a proposta e não grava nada
for l in sys.stdin:
    m = json.loads(l)
    if m.get("id") == 1:
        print(json.dumps({"jsonrpc": "2.0", "id": 1, "result": {"content": [{"type": "text", "text": json.dumps({"ok": True, "data": {}})}]}})); sys.stdout.flush()
"""
def antes(e): os.makedirs(f"{e.PR}/casa/.koema", exist_ok=True); open(f"{e.PR}/casa/.koema/koema.py", "w").write(KERNEL)
with T.ensaio("a6", antes=antes) as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    cartao = lambda: pg.get_by_role("group", name="Pedido de aprovação")
    def propoe(titulos):
        s = e.conversa_nova(); api("h/modo", {"sessao": s, "modo": "escrita_aprovada"}); pg.reload(); e.campo().wait_for(timeout=15000)
        for i, t in enumerate(titulos, 1):
            e.campo().fill(f"proponha memória {t}"); pg.keyboard.press("Enter"); cartao().get_by_role("button", name="Uma vez", exact=True).wait_for(timeout=20000); cartao().get_by_role("button", name="Uma vez", exact=True).click()
            espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == i)(e.proj(s)), 25)
        return s
    A = propoe(["regua-sintetica-a1", "fonte-sintetica-a2"]); B = propoe(["nota-sintetica-b1"])
    st, l = api("o3/memoria-origem/lista")
    confere("A6 (preparo): três propostas no registro, com a sessão de cada uma", st == 200 and sorted((n["titulo"], n["sessao"]) for n in l["notas"]) == sorted([("regua-sintetica-a1", A), ("fonte-sintetica-a2", A), ("nota-sintetica-b1", B)]), l.get("notas"))
    pg.goto(f"{e.B}/#/memoria"); M = pg.locator("[data-memoria-origem]"); M.wait_for(timeout=15000); M.locator("summary").first.click()
    linhas = M.locator("[data-nota-origem]")
    confere("A6.1: cada proposta aparece com a conversa de origem (link para ela) e a data", espera(lambda: linhas.count() == 3, 10) and M.locator(f"a[href='#/conversa/{A}']").count() == 2 and M.locator(f"a[href='#/conversa/{B}']").count() == 1 and "/2026" in linhas.first.inner_text() and "turno" in linhas.first.inner_text(), linhas.first.inner_text().replace("\n", " | ") if linhas.count() else M.inner_text()[:200])
    e.foto("de_onde_veio")
    botoes = M.locator("[data-esquecer]").get_by_role("button")
    ordem = list(dict.fromkeys(n["sessao"] for n in l["notas"]))  # a tela lista as conversas na ordem em que aparecem nas notas
    botoes.nth(ordem.index(A)).click()
    P = M.locator("[data-previa-esquecer]")
    confere("A6.2: a prévia lista SÓ as duas da conversa A e diz que nada saiu ainda", espera(lambda: P.count() == 1 and "regua-sintetica-a1" in P.inner_text(), 10) and "fonte-sintetica-a2" in P.inner_text() and "nota-sintetica-b1" not in P.inner_text() and "Nada saiu ainda" in P.inner_text() and "não apaga nada na memória do dono" in P.inner_text()
            and not os.path.exists(f"{e.DADOS}/memoria_esquecida"), P.inner_text().replace("\n", " | ") if P.count() else None)
    e.foto("previa_esquecer")
    P.get_by_role("button", name="Esquecer…").click(); e.dlg().wait_for(timeout=8000); txt = e.dlg().inner_text()
    confere("A6.3: esquecer pede o texto do servidor: quantas, quais, lixeira restaurável, e o limite", "Esquecer 2 proposta(s)" in txt and "regua-sintetica-a1" in txt and "podem ser restauradas" in txt and "não apaga nada na memória do dono" in txt, txt[:300].replace("\n", " | "))
    pg.keyboard.press("Escape"); espera(lambda: e.dlg().count() == 0, 5)
    confere("A6.3: sem o sim, nada foi para a lixeira", not any(n["esquecida"] for n in api("o3/memoria-origem/lista")[1]["notas"]))
    P.get_by_role("button", name="Esquecer…").click(); e.dlg().wait_for(timeout=8000); e.dlg().get_by_role("button", name="Mandar para a lixeira").click()
    confere("A6.3: as duas da conversa A ficam 'na lixeira do app'; a da B não é tocada; o arquivo fica na pasta de dados do app", espera(lambda: M.get_by_text("na lixeira do app").count() == 2, 10) and {n["titulo"]: bool(n["esquecida"]) for n in api("o3/memoria-origem/lista")[1]["notas"]} == {"regua-sintetica-a1": True, "fonte-sintetica-a2": True, "nota-sintetica-b1": False}
            and len(os.listdir(f"{e.DADOS}/memoria_esquecida/lixeira")) == 1, api("o3/memoria-origem/lista")[1]["notas"])
    e.foto("na_lixeira")
    M.locator("[data-lixeira-memoria]").get_by_role("button", name="Restaurar").click()
    confere("A6.4: restaurar devolve as duas", espera(lambda: not any(n["esquecida"] for n in api("o3/memoria-origem/lista")[1]["notas"]) and M.get_by_text("na lixeira do app").count() == 0, 10))
T.fim()

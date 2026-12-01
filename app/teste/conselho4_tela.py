# Consertos do conselho 4 · o que tem tela.
#   R2  dois cliques rápidos em Esforço: as trocas vão ao servidor UMA de cada vez, na ordem; "trocando" só sai quando não há troca pendente;
#       o último clique é o que vale no servidor e na tela
#   R6a pergunta respondida por OUTRA janela: a conversa diz "respondida em outra janela"
#   B3  planilha anexada na conversa A não é lida pela conversa B (pelo nome); na A é lida
# Tudo simulado e sintético (teste/ensaio_tela.py). Uso: R10_DIR=<rascunho> python3 teste/conselho4_tela.py
import json, os
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_acao")
SERV = {"id": "servidor-de-ensaio-a1b2c3", "nome": "Servidor de ensaio", "tipo": "local", "protocolo": "openai", "base": f"http://127.0.0.1:{T.MOTOR}/v1", "local": True, "ligada": True,
        "criada": "2026-11-13T09:00:00.000Z", "modelos": ["simulado-teste"], "modelos_em": "2026-11-13T09:00:00.000Z", "ultimo_teste": None}
def antes(e): json.dump({"fontes": {SERV["id"]: SERV}, "favoritos": []}, open(f"{e.DADOS}/fontes.json", "w"))
with T.ensaio("c4", antes=antes) as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    seletor = pg.locator("button[title^='Modelo desta conversa']"); dlg = pg.get_by_role("dialog", name="Escolher o modelo"); esf = dlg.locator("[data-esforco]")
    # ---------- R2 ----------
    S = e.conversa_nova()
    st, _ = api("fontes/conversa/escolher", {"sessao": S, "fonte": SERV["id"], "modelo": "simulado-teste"}); pg.reload(); pg.wait_for_selector("textarea[aria-label='Mensagem']:not([disabled])", timeout=15000)
    seletor.click(); dlg.wait_for(timeout=8000); espera(lambda: esf.count() == 1, 8)
    presos = []
    pg.route("**/api/k/fontes/conversa/escolher", lambda rota: presos.append(rota) if rota.request.method == "POST" else rota.continue_())
    esf.get_by_role("button", name="Alto").click(); esf.get_by_role("button", name="Baixo").click(); pg.wait_for_timeout(800)
    confere("R2: dois cliques rápidos = UM pedido no ar (o segundo espera a vez)", len(presos) == 1 and json.loads(presos[0].request.post_data)["esforco"] == "alto", [json.loads(r.request.post_data).get("esforco") for r in presos])
    confere("R2: enquanto há troca pendente o campo fica travado", e.campo().is_disabled())
    presos.pop(0).continue_()
    confere("R2: terminada a primeira, a segunda vai; o campo CONTINUA travado (ainda há troca pendente)", espera(lambda: (pg.wait_for_timeout(150), len(presos) == 1)[1], 8) and json.loads(presos[0].request.post_data)["esforco"] == "baixo" and e.campo().is_disabled(), len(presos))
    presos.pop(0).continue_()
    confere("R2: no fim vale o ÚLTIMO clique, no servidor e na tela, e o campo libera", espera(lambda: api(f"fontes/conversa?sessao={S}")[1].get("esforco") == "baixo" and esf.get_by_role("button", name="Baixo").get_attribute("aria-pressed") == "true", 10)
            and esf.get_by_role("button", name="Alto").get_attribute("aria-pressed") == "false", api(f"fontes/conversa?sessao={S}")[1])
    pg.unroute("**/api/k/fontes/conversa/escolher"); pg.keyboard.press("Escape")
    confere("R2: campo liberado depois das duas trocas", espera(lambda: not e.campo().is_disabled(), 8))
    # ---------- R6a ----------
    S2 = e.conversa_nova(); e.campo().fill("pergunte a entidade"); pg.keyboard.press("Enter")
    confere("R6a (preparo): a pergunta está aberta nesta janela", espera(lambda: len(e.proj(S2).get("perguntas") or []) == 1 and e.proj(S2)["perguntas"][0]["estado"] == "pendente", 20))
    q = e.proj(S2)["perguntas"][0]
    st = pg.evaluate("""async ([s, q]) => (await fetch('/api/k/h/pergunta/responder', { method: 'POST', headers: { 'content-type': 'application/json', 'x-koema-origem': 'outra-janela-de-teste-0001',
        'x-koema-token': document.querySelector('meta[name=koema-token]').content }, body: JSON.stringify({ sessao: s, pergunta: q, opcao: 1 }) })).status""", [S2, q["id"]])
    aviso = pg.locator("[data-pergunta-outra-janela]")
    confere("R6a: respondida por outra janela: a conversa diz isso, com a resposta", st == 200 and espera(lambda: aviso.count() == 1 and "respondida em outra janela" in aviso.inner_text() and q["opcoes"][0] in aviso.inner_text(), 15), aviso.inner_text() if aviso.count() else st)
    confere("R6a: o registro guarda a janela que respondeu", (e.proj(S2)["perguntas"][0].get("cliente") or {}).get("id") == "outra-janela-de-teste-0001", e.proj(S2)["perguntas"][0].get("cliente"))
    e.foto("pergunta_outra_janela")
    # ---------- B3 ----------
    A = e.conversa_nova(); anexos = pg.get_by_role("list", name="Anexos desta mensagem")
    pg.locator("input[type=file]").set_input_files({"name": "contas.csv", "mimeType": "text/csv", "buffer": "conta;jan\nSINTETICO-DA-CONVERSA-A;10\n".encode()})
    espera(lambda: anexos.count() == 1 and "enviando" not in anexos.inner_text(), 15)
    e.campo().fill("leia contas.csv"); pg.keyboard.press("Enter")
    confere("B3: na conversa A (onde foi anexada) a planilha é lida", espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == 1)(e.proj(A)), 25) and any(c["nome"] == "planilha_ler" and "SINTETICO-DA-CONVERSA-A" in c["saida"] for c in e.proj(A)["chamadas"]), [c["saida"][:160] for c in e.proj(A)["chamadas"]])
    Bc = e.conversa_nova(); e.campo().fill("leia contas.csv"); pg.keyboard.press("Enter")
    confere("B3: a conversa B pede o MESMO nome e não lê: 'não pertence a esta conversa'", espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == 1)(e.proj(Bc)), 25) and all("SINTETICO-DA-CONVERSA-A" not in json.dumps(c) for c in e.proj(Bc)["chamadas"])
            and any("não pertence a esta conversa" in c["saida"] for c in e.proj(Bc)["chamadas"]) and "SINTETICO-DA-CONVERSA-A" not in pg.locator("main").inner_text(), [c["saida"][:200] for c in e.proj(Bc)["chamadas"]])
T.fim()

# Onda modelos e entradas · item 1 (pergunta estruturada do agente à pessoa) e item 2 (WhatsApp: erro na origem), NA TELA.
#   M1.1 o agente pergunta: o turno PAUSA, a conversa mostra um formulário curto (pergunta, por quê, opções, texto livre); o texto do modelo é TEXTO (nunca HTML)
#   M1.2 recarregar a tela: a pergunta continua lá
#   M1.3 responder por opção: o MESMO turno continua e a resposta chega ao modelo como resultado da ferramenta
#   M1.4 pergunta sem opções: resposta em texto livre
#   M1.5 conversa em segundo plano com pergunta aberta entra em "Precisa de você"; Parar fecha a pergunta
#   M1.6 responder "Sim"/opção NÃO aprova escrita (conferido no servidor: teste/perguntar_teste.mjs); aqui: pergunta não cria pedido de aprovação
#   M2   GET /api/k/inbox sem o daemon: 503 com frase de recuperação e código curto; nenhum caminho absoluto na resposta nem na tela
# O prazo sem resposta (o turno segue com "sem resposta") é provado com relógio de teste em teste/perguntar_teste.mjs: aqui seriam 5 min de espera.
# Tudo simulado e sintético (teste/ensaio_tela.py). Uso: R10_DIR=<rascunho> python3 teste/modelos_1.py
import json, os, re
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_modelos")
with T.ensaio("m1") as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    cartao = pg.locator("[data-pergunta]")
    S = e.conversa_nova(); e.campo().fill("pergunte a entidade"); pg.keyboard.press("Enter")
    confere("M1.1: o formulário de pergunta aparece na conversa", espera(lambda: cartao.count() == 1 and cartao.is_visible(), 20))
    p = e.proj(S)
    confere("M1.1: o turno está PAUSADO esperando a pessoa, sem pedido de aprovação", p["status"] == "waiting_approval" and len(p["perguntas"]) == 1 and p["perguntas"][0]["estado"] == "pendente" and p["aprovacoes"] == [], [p["status"], p["aprovacoes"]])
    txt = cartao.locator("[data-pergunta-texto]").inner_text()
    confere("M1.1: o texto do modelo aparece como TEXTO (as marcas ficam à vista; nenhum elemento nasce delas; nenhum script roda)",
            "<b>entidade</b>" in txt and "<img" in txt and cartao.locator("b, img").count() == 0 and pg.evaluate("window.__xss === undefined"), txt)
    confere("M1.1: por quê, 3 opções e o campo de outra resposta", "cada entidade tem plano de contas próprio" in cartao.locator("[data-pergunta-porque]").inner_text()
            and [b.inner_text() for b in cartao.get_by_role("button").all()][:3] == ["Brasil", "Estados Unidos", "Colômbia"] and cartao.get_by_label("Outra resposta").count() == 1)
    e.foto("pergunta_opcoes")
    pg.reload()
    confere("M1.2: depois de recarregar a tela a pergunta continua aberta", espera(lambda: cartao.count() == 1 and "entidade" in cartao.inner_text(), 20) and e.proj(S)["perguntas"][0]["estado"] == "pendente")
    cartao.get_by_role("button", name="Brasil").click()
    confere("M1.3: respondida, o formulário some e o MESMO turno termina", espera(lambda: cartao.count() == 0 and e.proj(S)["status"] == "idle", 20) and len(e.proj(S)["turnos"]) == 1 and e.proj(S)["turnos"][0]["estado"] == "completed", e.proj(S)["status"])
    p = e.proj(S)
    confere("M1.3: a resposta voltou como resultado da ferramenta e o modelo seguiu com ela", json.loads(p["chamadas"][0]["saida"]) == {"ok": True, "resposta": "Brasil", "opcao": 1} and "Você respondeu: Brasil" in p["mensagens"][-1]["texto"], p["mensagens"][-1]["texto"])
    confere("M1.3: a conversa mostra a resposta do modelo depois da pergunta", espera(lambda: pg.locator("main").get_by_text(re.compile("Você respondeu: Brasil")).count() >= 1, 10))
    # ---------- texto livre ----------
    e.campo().fill("pergunte livre o período"); pg.keyboard.press("Enter")
    confere("M1.4: pergunta sem opções mostra só o campo de resposta", espera(lambda: cartao.count() == 1 and cartao.get_by_label("Sua resposta").count() == 1, 20) and cartao.get_by_role("button").count() == 1)
    cartao.get_by_label("Sua resposta").fill("setembro de 2026"); cartao.get_by_role("button", name="Responder").click()
    confere("M1.4: a resposta em texto livre chega ao modelo", espera(lambda: e.proj(S)["status"] == "idle" and "Você respondeu: setembro de 2026" in e.proj(S)["mensagens"][-1]["texto"], 20), e.proj(S)["mensagens"][-1]["texto"])
    e.foto("pergunta_respondida", larguras=((1280, 820),))
    # ---------- segundo plano ----------
    pg.goto(f"{e.B}/#/hoje"); pg.wait_for_selector("main")
    S2 = api("h/sessao/nova", {})[1]["sessao"]; st, r = api("h/enviar", {"sessao": S2, "texto": "pergunte a entidade"})
    confere("M1.5 (preparo): conversa de fundo com pergunta aberta", st == 200 and espera(lambda: e.proj(S2)["status"] == "waiting_approval", 20), [st, r.get("erro")])
    cx = api("h/precisa-de-mim")[1]
    confere("M1.5: a caixa do servidor conta a pergunta e a conversa fica 'esperando você'", cx["por_tipo"].get("pergunta") == 1 and next(x for x in cx["sessoes"] if x["sessao"] == S2)["estado"] == "esperando_voce", cx["por_tipo"])
    pg.reload(); pg.wait_for_selector("main")
    confere("M1.5: a Hoje mostra 'A Koema pergunta: …' em Precisa de você (texto, sem elemento do modelo)", espera(lambda: pg.locator("main").get_by_text(re.compile("A Koema pergunta: De qual <b>entidade</b>")).count() >= 1, 20), pg.locator("main").inner_text()[:300].replace("\n", " | "))
    e.foto("precisa_de_voce_pergunta")
    pg.goto(f"{e.B}/#/conversa/{S2}")
    confere("M1.5: aberta a conversa de fundo, o formulário está lá", espera(lambda: cartao.count() == 1, 20))
    pg.get_by_role("button", name="Parar a resposta").click()
    confere("M1.5: Parar fecha a pergunta e o turno (nada fica preso)", espera(lambda: cartao.count() == 0 and e.proj(S2)["status"] == "idle" and e.proj(S2)["perguntas"][0]["estado"] == "encerrada", 15), e.proj(S2)["status"])
    # ---------- item 2: WhatsApp pela rota ----------
    st, r = api("inbox"); bruto = json.dumps(r, ensure_ascii=False)
    confere("M2: /api/k/inbox sem o daemon = 503 com frase de recuperação e código curto", st == 503 and r.get("erro", "").startswith("O WhatsApp não respondeu (WA-") and re.fullmatch(r"WA-[A-Za-z0-9_]{1,16}", r.get("codigo", "")) is not None, [st, r.get("erro"), r.get("codigo")])
    confere("M2: nenhum caminho absoluto na resposta (nem na frase, nem no detalhe)", not re.search(r"/(home|tmp|run|var|Users)\b|" + re.escape(e.PR), bruto) and "ENOENT:" not in r.get("erro", ""), r.get("detalhe"))
    pg.goto(f"{e.B}/#/canais"); main = pg.locator("main")
    confere("M2: a tela WhatsApp mostra a recuperação e nenhum caminho", espera(lambda: main.get_by_role("button", name="Tentar de novo").count() == 1, 30) and not re.search(r"/(home|tmp)/", main.inner_text()), main.inner_text()[:200].replace("\n", " | "))
    for d in main.locator("details").all(): d.evaluate("x => x.open = true")
    confere("M2: o detalhe técnico aberto traz o código e nenhum caminho", "WA-" in main.inner_text() and not re.search(r"/(home|tmp)/", main.inner_text()))
    e.foto("whatsapp_origem")
T.fim()

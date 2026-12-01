# Onda uso diário · item 6: achar uma conversa pelo texto de dentro dela (Ctrl K).
#   D6.1 Ctrl K com uma palavra que só existe dentro de uma conversa (não no título) mostra a conversa, com o trecho e quem escreveu
#   D6.2 sem acento acha o com acento
#   D6.3 Enter abre a conversa NO TURNO do achado (rola até a pergunta e marca por 2 s)
#   D6.4 palavra que não existe: nenhuma conversa, e a busca na memória continua oferecida
# Tudo simulado e sintético (teste/ensaio_tela.py). Uso: R10_DIR=<rascunho> python3 teste/diario_6.py
import ensaio_tela as T
with T.ensaio("d6") as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    def manda(s, txt):
        st, _ = api("h/enviar", {"sessao": s, "texto": txt}); n = len(e.proj(s)["turnos"])
        return st == 200 and espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) >= n)(e.proj(s)), 20)
    A = api("h/sessao/nova", {})[1]["sessao"]; B = api("h/sessao/nova", {})[1]["sessao"]
    ok = manda(B, "assunto de outra conversa")
    ok = manda(A, "primeira pergunta sem nada") and ok
    ok = manda(A, "segunda pergunta sem nada") and ok
    ok = manda(A, "terceira: e o orçamento do galpão zeta?") and ok
    for i in range(6): ok = manda(A, f"pergunta de enchimento {i}, para a conversa ficar comprida e o turno 3 sair da tela " + "texto " * 40) and ok
    confere("D6 (preparo): duas conversas, a de busca com 9 turnos e a palavra só no turno 3", ok and len(e.proj(A)["turnos"]) == 9)
    pg.goto(f"{e.B}/#/conversa/{B}"); e.campo().wait_for(timeout=15000)
    caixa = pg.get_by_role("combobox", name="Comando rápido"); opcoes = pg.get_by_role("option")
    pg.keyboard.press("Control+k"); caixa.wait_for(timeout=5000); caixa.fill("galpao zeta")
    conv = lambda: [t for t in opcoes.all_inner_texts() if "Conversa ·" in t]
    confere("D6.1+D6.2: 'galpao zeta' (sem acento) acha a conversa pelo texto de dentro, com o trecho e 'você'", espera(lambda: len(conv()) == 1 and "orçamento do galpão zeta" in conv()[0] and "Conversa · você" in conv()[0], 8), conv())
    e.foto("ctrlk_acha_conversa")
    opcoes.filter(has_text="Conversa ·").first.click()
    confere("D6.3: abre a conversa do achado", espera(lambda: pg.evaluate("location.hash") == f"#/conversa/{A}", 8))
    alvo = pg.locator('[data-turno="3"]')
    confere("D6.3: rola até a pergunta do turno 3 e marca o achado", espera(lambda: alvo.count() == 1 and alvo.get_attribute("data-achado") is not None, 8), pg.evaluate("[...document.querySelectorAll('[data-turno]')].map((x) => x.dataset.turno + (x.hasAttribute('data-achado') ? '*' : ''))"))
    caixa_alvo = alvo.bounding_box(); vis = pg.evaluate("innerHeight")
    confere("D6.3: a pergunta achada está à vista (dentro da janela)", caixa_alvo is not None and 0 <= caixa_alvo["y"] < vis, caixa_alvo)
    e.foto("conversa_no_turno", larguras=((1280, 820),))
    confere("D6.3: a marca some depois de 2 s", espera(lambda: alvo.get_attribute("data-achado") is None, 5))
    e.campo().fill("pergunta nova depois da busca"); pg.keyboard.press("Enter")
    ult = pg.locator('[data-turno="10"]')
    confere("D6.3: mandada uma mensagem nova, a conversa volta a rolar para o fim (a nova fica à vista)", espera(lambda: ult.count() == 1 and e.proj(A)["status"] == "idle" and 0 <= ult.bounding_box()["y"] < pg.evaluate("innerHeight"), 20))
    pg.keyboard.press("Control+k"); caixa.wait_for(timeout=5000); caixa.fill("palavra-que-nao-existe")
    pg.wait_for_timeout(1200)
    confere("D6.4: palavra que não existe: nenhuma conversa, e 'Buscar na memória' continua", len(conv()) == 0 and opcoes.filter(has_text="na memória").count() == 1, opcoes.all_inner_texts()[:3])
    e.foto("ctrlk_sem_conversa", larguras=((390, 844),))
    pg.keyboard.press("Escape")
    st, r = api("h/busca?q=a")
    confere("D6: a ponte recusa busca de 1 letra (400)", st == 400, st)
T.fim()

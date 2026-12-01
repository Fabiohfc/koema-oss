# Onda uso diário · item 8: sinal de estado entre sessões. Duas conversas mudam em segundo plano (com a pessoa em outra tela):
#   D8.1 a lateral mostra "2 conversas mudaram desde a última leitura" e o ponto em cada uma
#   D8.2 abrir uma conversa baixa para 1; abrir a outra faz o aviso sumir (zera)
#   D8.3 sem nada novo, o aviso não aparece (estado vazio)
# Tudo simulado e sintético (teste/ensaio_tela.py). Uso: R10_DIR=<rascunho> python3 teste/diario_8.py
import ensaio_tela as T
with T.ensaio("d8", amb={}) as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    aviso = pg.locator("[data-mudancas]")
    confere("D8.3: sem conversa mudada, a lateral não mostra o aviso", aviso.count() == 0)
    ss = []
    for txt in ("primeira conversa de fundo", "segunda conversa de fundo"):
        s = api("h/sessao/nova", {})[1]["sessao"]; ss.append(s)
        st, r = api("h/enviar", {"sessao": s, "texto": txt}); confere(f"D8 (preparo): mensagem enviada em {s}", st == 200, [st, r.get("erro")])
        confere(f"D8 (preparo): {s} terminou (um turno por vez no motor do ensaio)", espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == 1)(e.proj(s)), 20))
    pg.goto(f"{e.B}/#/hoje"); pg.reload(); pg.wait_for_selector("main")
    confere("D8.1: a lateral mostra '2 conversas mudaram desde a última leitura'", espera(lambda: aviso.count() == 1 and aviso.inner_text().startswith("2 mudaram"), 20), aviso.inner_text() if aviso.count() else None)
    confere("D8.1: cada uma tem o ponto de resposta nova", pg.get_by_role("img", name="resposta nova, ainda não lida").count() == 2)
    e.foto("lateral_2_mudancas", larguras=((1280, 820),))
    pg.goto(f"{e.B}/#/conversa/{ss[0]}"); e.campo().wait_for(timeout=15000)
    confere("D8.2: aberta a primeira, o aviso baixa para 1", espera(lambda: aviso.count() == 1 and aviso.inner_text().startswith("1 conversa mudou"), 20), aviso.inner_text() if aviso.count() else None)
    pg.goto(f"{e.B}/#/conversa/{ss[1]}"); e.campo().wait_for(timeout=15000); pg.goto(f"{e.B}/#/hoje")
    confere("D8.2: aberta a segunda, o aviso some (zera)", espera(lambda: aviso.count() == 0, 20))
    e.foto("lateral_zerada", larguras=((1280, 820),))
T.fim()

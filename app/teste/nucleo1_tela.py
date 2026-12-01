# Onda núcleo 1 · memória contínua NA TELA (Conversa › Memória): "o que a Koema tinha à vista" e o livro de bordo.
#   N1.1 conversa 1 diz um fato; a conversa 2 pergunta: a lembrança chega da OUTRA conversa e o botão "Memória · N lembranças" aparece
#   N1.2 o painel mostra o trecho como TEXTO (nenhum elemento nasce do conteúdo), com a origem; clicar na origem abre a fala original
#   N1.3 na conversa 1, depois de um reinício limpo, a pergunta traz a lembrança DESTA conversa; "Fixar no livro de bordo" grava o fato
#   N1.4 aba Livro de bordo: objetivo, fato fixado por você, "Tirar do livro"; o fato fixado vai ao modelo no turno seguinte
#   N1.5 a origem só abre o que foi entregue a ESTA conversa (404 para seq qualquer); fixar frase que ninguém disse = 409
# Chaves ligadas só nesta instância de ensaio (<dados>/memoria_continua.json). Tudo simulado (teste/ensaio_tela.py). Uso: R10_DIR=<rascunho> python3 teste/nucleo1_tela.py
import os, json
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_nucleo1")
FATO = "O código do cofre de amostras Zefiro-771 é 48213,7."
# o índice por turno guarda os primeiros 140 caracteres de cada fala e o livro de bordo mostra o 1º pedido como objetivo: o fato vem no 2º turno,
# DEPOIS de um preâmbulo, senão ele continua à vista e não é lembrança
PREAMBULO = "Antes do dado, o contexto de sempre desta rotina de conferência, que ocupa espaço e não traz novidade para quem lê o registro depois."
def antes(e): json.dump({"entregaAtiva": True, "livro": True, "entreConversas": True}, open(f"{e.DADOS}/memoria_continua.json", "w"))
with T.ensaio("n1", antes=antes) as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    def diz(S, texto, n):
        e.campo().fill(texto); pg.keyboard.press("Enter")
        return espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == n)(e.proj(S)), 40)
    S1 = e.conversa_nova()
    confere("N1 (preparo): a conversa 1 abre com o objetivo e, no 2º turno, diz o fato", diz(S1, "Vamos conferir a rotina do galpão de amostras.", 1) and diz(S1, f"{PREAMBULO} Guarde isto <b>sem negrito</b>. {FATO}", 2), e.proj(S1)["status"])
    botao = pg.locator("[data-abre-memoria]")
    confere("N1.1: com as chaves ligadas o botão existe e diz que não há lembrança", espera(lambda: botao.count() == 1 and "0 lembranças" in botao.inner_text(), 10), botao.inner_text() if botao.count() else None)
    S2 = e.conversa_nova()
    confere("N1 (preparo): a conversa 2 pergunta", diz(S2, "Qual é o código do cofre de amostras Zefiro-771?", 1), e.proj(S2)["status"])
    v = api(f"h/memoria/lembrancas?id={S2}")[1]; it = next((i for x in v["entregas"] for i in x["itens"] if "48213,7" in i["texto"]), {})
    confere("N1.1: o servidor entregou à conversa 2 o trecho da conversa 1, com o passo de origem", v["ligada"] is True and it.get("sessao") == S1 and "48213,7" in it.get("texto", ""), v)
    n = sum(len(x["itens"]) for x in v["entregas"])
    confere("N1.1: o botão diz quantas lembranças foram entregues", n >= 1 and espera(lambda: f"Memória · {n} lembrança" in botao.inner_text(), 10), botao.inner_text())
    botao.click(); P = pg.locator("[data-memoria-vista]"); P.wait_for(timeout=8000); L = P.locator("[data-lembranca]", has_text="48213,7")
    confere("N1.2: o painel abre na aba 'À vista' com o turno, o custo e a origem (outra conversa)", espera(lambda: L.count() == 1, 8) and "Turno 1" in P.inner_text() and "outra conversa" in L.locator("[data-origem]").inner_text() and "caracteres" in P.inner_text(), P.inner_text()[:300])
    confere("N1.2: o trecho é DADO: aparece como texto, com as marcas '<b>' escritas, e nenhum elemento nasce dele", "<b>sem negrito</b>" in L.locator("[data-lembranca-texto]").inner_text() and L.locator("[data-lembranca-texto]").evaluate("el => el.children.length") == 0 and P.locator("b").count() == 0, L.inner_text())
    confere("N1.2: lembrança de outra conversa não oferece 'Fixar' (o livro é desta conversa)", L.locator("[data-fixar]").count() == 0)
    L.locator("[data-origem]").click(); O = L.locator("[data-origem-texto]")
    confere("N1.2: clicar na origem abre a fala original, como texto", espera(lambda: O.count() == 1 and "Guarde isto" in O.inner_text(), 8) and O.evaluate("el => el.children.length") == 0, O.inner_text() if O.count() else None)
    e.foto("memoria_a_vista"); pg.keyboard.press("Escape")
    confere("N1.2: Esc fecha o painel", espera(lambda: P.count() == 0, 5))
    confere("N1.5: a origem só abre o que foi entregue a esta conversa", api(f"h/memoria/trecho?id={S2}&origem={S1}&seq=1")[0] == 404 and api(f"h/memoria/trecho?id={S1}&origem={S2}&seq={it.get('seq')}")[0] == 404 and api(f"h/memoria/trecho?id={S2}&origem={S1}&seq={it.get('seq')}")[0] == 200)
    # N1.3 · a própria conversa 1, depois de um reinício limpo (o começo sai da janela)
    pg.goto(f"{e.B}/#/conversa/{S1}"); e.campo().wait_for(timeout=15000)
    for i in range(3, 9): diz(S1, f"Etapa {i}: conferência de rotina, sem novidade nenhuma nesta etapa.", i)
    confere("N1 (preparo): reinício limpo pela rota da tela", api("h/contexto/reiniciar", {"sessao": S1})[0] == 200)
    confere("N1 (preparo): a conversa 1 pergunta pelo fato do começo", diz(S1, "Qual é o código do cofre de amostras Zefiro-771?", 9), e.proj(S1)["status"])
    v1 = api(f"h/memoria/lembrancas?id={S1}")[1]; meu = [i for x in v1["entregas"] for i in x["itens"] if "48213,7" in i["texto"] and not i.get("sessao")]
    confere("N1.3: o fato do começo, fora da janela, voltou como lembrança DESTA conversa", len(meu) >= 1, v1)
    botao.click(); P.wait_for(timeout=8000); alvo = P.locator("[data-lembranca]", has_text="48213,7").first
    confere("N1.3: a lembrança desta conversa oferece 'Fixar no livro de bordo'", espera(lambda: alvo.locator("[data-fixar]").count() == 1, 8), P.inner_text()[:300])
    alvo.locator("[data-fixar]").click()
    confere("N1.3: fixado: o botão vira 'Fixado no livro de bordo' e o registro ganha o evento da tela", espera(lambda: "Fixado no livro de bordo" in alvo.inner_text(), 8) and api(f"h/memoria/livro?id={S1}")[1]["fatos"][0]["por"] == "dono", alvo.inner_text())
    P.get_by_role("tab", name="Livro de bordo").click(); LV = P.locator("[data-aba-livro]"); F = LV.locator("[data-fato]")
    confere("N1.4: a aba Livro mostra o objetivo (o primeiro pedido) e o fato fixado por você, como texto", espera(lambda: F.count() == 1, 8) and "Vamos conferir a rotina" in LV.locator("[data-livro-objetivo]").inner_text() and "fixado por você" in F.inner_text() and "48213,7" in F.locator("[data-fato-texto]").inner_text() and LV.locator("b").count() == 0, LV.inner_text()[:400])
    confere("N1.4: o livro diz que vai inteiro ao modelo (chave ligada nesta instância)", "Vai inteiro ao modelo em cada turno" in LV.inner_text())
    e.foto("livro_de_bordo")
    confere("N1.5: fixar frase que ninguém disse é recusado (409)", api("h/memoria/livro/fixar", {"sessao": S1, "seq": meu[0]["seq"], "trecho": "frase que ninguém disse aqui"})[0] == 409)
    pg.keyboard.press("Escape"); diz(S1, "E agora, o que você sabe do cofre?", 10)
    pac = api(f"h/contexto/pacote?id={S1}")[1]["texto"]
    confere("N1.4: no turno seguinte o livro vai ao modelo dentro do [ESTADO], com o fato fixado", "(fixado pelo dono)" in pac and "48213,7" in pac[pac.rindex("[LIVRO DE BORDO ·"):] and pac.rindex("[LIVRO DE BORDO ·") > pac.rindex("[ESTADO DA SESSÃO") and pac.rindex("[/ESTADO]") > pac.rindex("[/LIVRO]"), pac[-1500:])
    botao.click(); P.wait_for(timeout=8000); P.get_by_role("tab", name="Livro de bordo").click(); F.locator("[data-desafixar]").click()
    confere("N1.4: 'Tirar do livro' tira o fato (o registro da conversa não muda)", espera(lambda: F.count() == 0, 8) and api(f"h/memoria/livro?id={S1}")[1]["fatos"] == [] and "Nenhum fato fixado" in LV.inner_text(), LV.inner_text()[:300])
    pg.keyboard.press("Escape")
T.fim()

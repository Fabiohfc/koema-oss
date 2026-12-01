# Onda modelos e entradas · itens 5 (quebra do contexto por categoria) e 6 (uso e custo por fonte), NA TELA (painel "Contexto e uso").
#   M5.1 o painel mostra as cinco partes (instruções, memória, histórico, ferramentas, anexos) e elas SOMAM o total medido pelo motor
#   M5.2 o servidor (h/contexto) devolve a mesma divisão, com a soma igual ao uso medido
#   M6.1 "Uso e custo por fonte", nesta conversa: tokens como a fonte informou; custo que a fonte não informa aparece como "a fonte não informa" (nunca zero)
#   M6.2 "Em todas as conversas": a soma por fonte
# Fonte que não informa nem tokens (assinatura) é conferida no servidor: teste/uso_contexto_teste.mjs.
# Tudo simulado e sintético (teste/ensaio_tela.py). Uso: R10_DIR=<rascunho> python3 teste/modelos_5.py
import os, re
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_modelos")
with T.ensaio("m5") as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    S = e.conversa_nova(); e.campo().fill("o que tem no quadro?"); pg.keyboard.press("Enter")
    confere("M5 (preparo): turno com ferramenta terminou", espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == 1)(e.proj(S)), 25))
    c = api(f"h/contexto?id={S}")[1]; d = c["divisao"]
    confere("M5.2: o servidor devolve 5 partes que somam o uso medido", d["base"] == "medido" and d["total"] == c["orcamento"]["uso"] and sum(p["tokens"] for p in d["partes"]) == d["total"]
            and [p["id"] for p in d["partes"]] == ["instrucoes", "memoria", "historico", "ferramentas", "anexos"], [d["total"], [p["tokens"] for p in d["partes"]]])
    confere("M5.2: instruções, histórico e ferramentas têm parte maior que zero neste turno", all(next(p for p in d["partes"] if p["id"] == k)["tokens"] > 0 for k in ("instrucoes", "historico", "ferramentas")))
    pg.reload(); e.campo().wait_for(timeout=15000)
    pg.locator("button[aria-label^='Contexto da conversa']").click(); painel = pg.get_by_role("dialog", name="Contexto e uso"); painel.wait_for(timeout=8000)
    partes = painel.locator("[data-divisao] [data-parte]")
    confere("M5.1: o painel mostra as cinco partes", espera(lambda: partes.count() == 5, 10), partes.count())
    soma = sum(int(x.get_attribute("data-tokens") or 0) for x in partes.all()); total = api(f"h/contexto?id={S}")[1]["orcamento"]["uso"]
    confere("M5.1: as partes na tela somam o total medido", soma == total and total > 0, [soma, total])
    confere("M5.1: o texto diz que as partes somam o total medido", re.search(r"As partes somam os [\d.]+ tokens medidos pelo motor", painel.locator("[data-divisao]").inner_text()) is not None, painel.locator("[data-divisao]").inner_text()[:160])
    uso = painel.locator("[data-uso-por-fonte]")
    linha = uso.locator("[data-uso-fonte]").first
    confere("M6.1: nesta conversa, a linha do modelo local com tokens informados e custo 'a fonte não informa'", espera(lambda: uso.locator("[data-uso-fonte]").count() >= 1, 10) and "Este computador" in linha.inner_text()
            and re.search(r"\d+ tokens gerados", linha.inner_text()) is not None and "custo: a fonte não informa" in linha.inner_text() and not re.search(r"custo 0\b", linha.inner_text()), linha.inner_text() if uso.locator("[data-uso-fonte]").count() else None)
    st, u = api(f"h/uso?id={S}")
    confere("M6.1: o servidor devolve custo null (não zero) para a fonte que não informa", st == 200 and u["fontes"][0]["custo"] is None and u["fontes"][0]["tokens"] > 0, u)
    e.foto("contexto_e_uso")
    S2 = api("h/sessao/nova", {})[1]["sessao"]; api("h/enviar", {"sessao": S2, "texto": "outra conversa"}); espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == 1)(e.proj(S2)), 20)
    g = api("h/uso")[1]
    confere("M6.2: o servidor soma por fonte entre conversas", g["conversas"] >= 2 and g["fontes"][0]["conversas"] >= 2 and g["fontes"][0]["respostas"] >= 3, g)
    pg.reload(); e.campo().wait_for(timeout=15000); pg.locator("button[aria-label^='Contexto da conversa']").click(); painel.wait_for(timeout=8000)
    todas = painel.locator("[data-uso-por-fonte] details"); todas.locator("summary").click()
    confere("M6.2: 'Em todas as conversas' abre com a soma por fonte", espera(lambda: todas.locator("[data-uso-fonte]").count() >= 1 and "em 2 conversas" in todas.inner_text(), 10), todas.inner_text()[:200])
    e.foto("uso_todas_as_conversas", larguras=((1280, 820),))
T.fim()

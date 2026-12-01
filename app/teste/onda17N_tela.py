#!/usr/bin/env python3
"""Onda 17N · prints da tela Predador com BotConversa, no ensaio padrão (Chrome sem janela, casa isolada).
Onda 18b: o roteiro deixou de ser só texto. Raiz do Predador fora da árvore do app e sem a pasta de cima, para o cenário de erro existir.
Os cenários "classificando" e "perguntas" não são fotografados: texto livre passa pelo reconhecedor do servidor (vira "ideia" → criar, sem pergunta), e "classificando" (o bot pensando) não é fotografado: a classificação é local e termina antes de qualquer foto ser confiável."""
import os, time
import ensaio_tela as T

RAIZ_PREDADOR = os.path.realpath(os.path.expanduser(f"~/work/tmp_testes/onda17N_predador_{time.strftime('%H%M%S')}_{os.getpid()}/area/predador"))

with T.ensaio("onda17N", amb={"KOEMA_PREDADOR_RAIZ": RAIZ_PREDADOR}) as e:
    pg = e.pg
    pg.goto(e.B + "/#/predador"); pg.wait_for_timeout(2500)
    bot = pg.locator("section[aria-label='Conversa com Predador']")
    T.confere("erro: o bot aparece e oferece 'Criar pasta e liberar' na conversa", bot.count() == 1 and bot.get_by_role("button", name="Criar pasta e liberar").count() == 1)
    e.foto("predador_bot_bloqueio")
    # onda 18e (P3-19): o erro de verdade. A pasta de cima existe SEM permissão de escrita: "Criar pasta e liberar" falha no servidor e o bot diz
    AREA = os.path.dirname(RAIZ_PREDADOR); os.makedirs(AREA, exist_ok=True); os.chmod(AREA, 0o500)
    try:
        bot.get_by_role("button", name="Criar pasta e liberar").click()
        T.confere("erro de verdade: criar a pasta falhou e o bot diz 'Não deu' na conversa", T.espera(lambda: "Não deu: não tenho permissão para criar a pasta" in bot.inner_text(), 10), bot.inner_text().replace("\n", " | ")[-200:])
        e.foto("predador_bot_erro")
    finally: os.chmod(AREA, 0o700)
    bot.get_by_role("button", name="Criar pasta e liberar").click()
    T.confere("inicial: pasta liberada, campo aberto", T.espera(lambda: bot.get_by_role("textbox").is_enabled(), 10))
    e.foto("predador_bot_inicial")
    pg.reload(); pg.wait_for_timeout(2500)
    bot = pg.locator("section[aria-label='Conversa com Predador']"); campo = bot.get_by_role("textbox")
    campo.fill("quero estudar o app de notas Obsidian"); campo.press("Enter")
    # onda 18c (P1-6): a frase já diz o quê (estudar) e o alvo; falta escopo → o bot pergunta "até onde" e "o que não fazer", com opções
    T.confere("perguntas: falta escopo → 'Até onde quer ir?' com opções", T.espera(lambda: "Até onde quer ir?" in bot.inner_text(), 10), bot.inner_text().replace("\n", " | ")[-200:])
    e.foto("predador_bot_perguntas")
    for _ in range(4):
        if "Vou fazer isto" in bot.inner_text(): break
        bot.locator("div.flex.flex-wrap.gap-1\\.5 button").first.click(); pg.wait_for_timeout(500)
    T.confere("resumo: intenção estudar, alvo 'Obsidian (app de notas)', tipo 'Binário ou app'", all(x in bot.inner_text() for x in ("Obsidian (app de notas)", "Binário ou app")) and "estudar" in bot.inner_text().lower(), bot.inner_text().replace("\n", " | ")[-300:])
    T.confere("resumo: cartão 'Vou fazer isto' com Confirmar e Ajustar", T.espera(lambda: "Vou fazer isto" in bot.inner_text() and bot.get_by_role("button", name="Confirmar").count() == 1 and bot.get_by_role("button", name="Ajustar").count() == 1, 10), bot.inner_text().replace("\n", " | ")[:300])
    e.foto("predador_bot_resumo")
    # onda 18e (P1-1) ponta a ponta pela TELA: "até onde" e "não fazer" chegam ao servidor, ficam no caso e aparecem no Brief
    T.confere("resumo sem parêntese dobrado", ") (" not in bot.inner_text(), bot.inner_text().replace("\n", " | ")[-200:])
    bot.get_by_role("button", name="Confirmar").click()
    T.confere("confirmar abre o caso", T.espera(lambda: len(e.api("p/casos")[1].get("casos", [])) > 0, 15))
    cid = e.api("p/casos")[1]["casos"][0]["id"]; st, cs = e.api(f"p/caso?id={cid}"); c = cs.get("caso", {})
    pg.goto(e.B + f"/#/predador/{cid}"); pg.wait_for_timeout(1500)
    T.confere("18e P1-1: o caso guardou intenção estudar, até onde e o que não fazer", st == 200 and c.get("intencao") == "estudar" and c.get("ate_onde") == "caderno" and c.get("nao_fazer") == "nao_baixar", [st, c.get("intencao"), c.get("ate_onde"), c.get("nao_fazer")])
    st, rec = e.api("p/portao/baixar", {"caso": cid})
    T.confere("18e P1-1: 'não baixar' pedido na tela bloqueia baixar com o motivo do pedido", st == 403 and "você pediu na abertura" in rec.get("erro", ""), [st, rec])
    pg.wait_for_timeout(1500); br = pg.locator("section:has(#cad-brief)")
    if br.count() and pg.locator("#cad-brief").get_attribute("aria-expanded") != "true": pg.locator("#cad-brief").click(); pg.wait_for_timeout(400)
    T.confere("18e P1-1: o Brief do caso mostra 'Até onde' e 'Não fazer'", br.count() == 1 and "Até onde" in br.inner_text() and "não baixar nem executar o alvo" in br.inner_text(), br.inner_text()[:300] if br.count() else "sem brief")
    e.foto("predador_caso_brief")
    # onda 18e (P2-20): a ajuda do Predador aberta
    pg.goto(e.B + "/#/predador"); pg.wait_for_timeout(2000)
    pg.get_by_text("Como o Predador trabalha e quando pede sua decisão").click(); pg.wait_for_timeout(400)
    e.foto("predador_ajuda_aberta")
T.fim()

# Onda núcleo 2 · item 2 (mods: extensão declarativa), NA TELA. A régua do servidor está em teste/mods_teste.mjs.
#   N2.2.1 chave ligada só neste ensaio (<dados>/mods.json): Configurações › Mods lista o mod da casa "Contraditório", DESLIGADO, com o que ele faz
#   N2.2.2 ligar mostra o texto do servidor (o que faz; só aperta); cancelar não liga; confirmado, fica "ligado"
#   N2.2.3 na conversa: o pedido do dono ganha o lembrete do mod NO CONTEXTO (o registro mostra); o turno diz "Mods neste turno"
#   N2.2.4 comando de barra do mod: "/conferir texto" vira o texto-modelo NO CAMPO, para revisar (nada é enviado sozinho)
#   N2.2.5 painéis ao lado da conversa: "Decisões pendentes", "Esperando você nas conversas" (lista) e o contador, lendo rotas que já existiam
#   N2.2.6 instalar colando: manifesto com campo desconhecido ou ação que libera é RECUSADO com o motivo; o bom instala DESLIGADO
#   N2.2.7 mod instalado e ligado que exige confirmação: o cartão aparece com o texto do mod; "Desfazer" a última ação pede o texto
#   N2.2.8 proposta escrita pela Koema (arquivo de texto) aparece na tela, sem valer; instalar é do dono
# Uso: R10_DIR=<rascunho> python3 teste/nucleo2_2.py
import os, json
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_nucleo2")
BOM = {"id": "guarda-ata", "nome": "Guarda da <b>ata</b>", "versao": "1", "descricao": "Pede confirmação antes de gravar em notas/.",
       "ganchos": [{"quando": "antes", "ferramenta": "gravar_arquivo", "argumento": {"campo": "caminho", "contem": "notas/"}, "acao": "confirmar", "texto": "Nota é registro: confira antes de gravar."}]}
def antes(e):
    json.dump({"ligada": True}, open(f"{e.DADOS}/mods.json", "w")); os.makedirs(f"{e.AREA}/mods-propostos", exist_ok=True)
    json.dump({"id": "proposto-pela-koema", "nome": "Lembrete de fonte", "versao": "1", "descricao": "Lembra de citar a fonte.", "ganchos": [{"quando": "pedido", "acao": "avisar", "texto": "Cite a fonte de cada número."}]}, open(f"{e.AREA}/mods-propostos/proposto-pela-koema.json", "w"))
    json.dump({**BOM, "id": "torto", "ganchos": [{**BOM["ganchos"][0], "acao": "liberar"}]}, open(f"{e.AREA}/mods-propostos/torto.json", "w"))
with T.ensaio("n2_2", antes=antes) as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    cartao = lambda: pg.get_by_role("group", name="Pedido de aprovação")
    est = api("mods/estado")[1]
    confere("N2.2.1: o servidor lista o mod da casa, desligado; nada ativo", est["ligada"] is True and [(m["id"], m["da_casa"], m["ligado"]) for m in est["mods"]] == [("contraditorio", True, False)] and api("mods/ativos")[1] == {"ligada": True, "comandos": [], "paineis": []}, est["mods"])
    pg.goto(f"{e.B}/#/config/mods"); M = pg.locator("[data-mod='contraditorio']"); M.wait_for(timeout=15000)
    confere("N2.2.1: a tela mostra 'Contraditório' desligado, da casa, com a lista do que ele faz (gancho, comando, painéis)", M.get_attribute("data-ligado") == "nao" and "da casa" in M.inner_text() and M.locator("[data-mod-faz] li").count() == 5 and "acrescenta este lembrete ao contexto" in M.inner_text(), M.inner_text()[:300].replace("\n", " | "))
    e.foto("mods_lista")
    M.get_by_role("button", name="Ligar…").click(); e.dlg().wait_for(timeout=8000); txt = e.dlg().inner_text()
    confere("N2.2.2: ligar mostra o texto do servidor: o que faz, que não roda código e que só aperta", all(x in txt for x in ('Ligar o mod "Contraditório"', "Gancho: a cada pedido seu", "Comando /conferir", "não roda código", "só aperta", "desliga sozinho")), txt[:300].replace("\n", " | "))
    e.foto("mods_ligar")
    pg.keyboard.press("Escape"); espera(lambda: e.dlg().count() == 0, 5)
    confere("N2.2.2: sem o sim, continua desligado", api("mods/estado")[1]["mods"][0]["ligado"] is False)
    M.get_by_role("button", name="Ligar…").click(); e.dlg().wait_for(timeout=8000); e.dlg().get_by_role("button", name="Ligar o mod").click()
    confere("N2.2.2: confirmado: 'ligado' na tela e no servidor", espera(lambda: M.get_attribute("data-ligado") == "sim" and api("mods/estado")[1]["mods"][0]["ligado"] is True, 10))
    # reinicia a ponte: o harness só passa a consultar os mods depois de subir com a chave ligada (já estava); o estado "ligado" persiste
    S = e.conversa_nova()
    e.campo().fill("O saldo fechou e a ata foi enviada."); pg.keyboard.press("Enter"); espera(lambda: e.proj(S)["status"] == "idle" and len(e.proj(S)["turnos"]) == 1, 30)
    ev = api(f"h/sessao?id={S}&desde=0")[1]["eventos"]; nota = [x for x in ev if x["type"] == "mod.note"]
    confere("N2.2.3: o pedido ganhou o lembrete do mod no contexto do turno (está no registro, com o nome do mod)", len(nota) == 1 and nota[0]["payload"]["mod"] == "contraditorio" and "separe cada afirmação" in nota[0]["payload"]["texto"] and e.proj(S)["mensagens"][0]["texto"] == "O saldo fechou e a ata foi enviada.", nota)
    aviso = pg.locator("[data-mods-turno]")
    confere("N2.2.3: o turno diz que o mod pôs um lembrete no contexto", espera(lambda: aviso.count() == 1 and "contraditorio pôs um lembrete no contexto" in aviso.inner_text(), 10), aviso.inner_text() if aviso.count() else None)
    e.campo().fill("/conferir A margem subiu 3 pontos."); pg.keyboard.press("Enter")
    confere("N2.2.4: o comando de barra vira o texto-modelo NO CAMPO, com o que foi digitado, e nada é enviado", espera(lambda: "Confira, item a item" in e.campo().input_value() and "A margem subiu 3 pontos." in e.campo().input_value(), 8) and len(e.proj(S)["turnos"]) == 1, e.campo().input_value()[:160])
    e.foto("comando_de_barra")
    e.campo().fill("")
    P = pg.locator("[data-abre-paineis]")
    confere("N2.2.5: o botão de painéis aparece na linha sob o campo (3 painéis)", espera(lambda: P.count() == 1 and "3 painéis" in P.inner_text(), 10), P.inner_text() if P.count() else None)
    S0 = api("h/sessao/nova", {})[1]["sessao"]; api("h/modo", {"sessao": S0, "modo": "escrita_aprovada"}); api("h/enviar", {"sessao": S0, "texto": "anote a ata"}); espera(lambda: e.proj(S0)["status"] == "waiting_approval", 25)
    P.click(); D = pg.locator("[data-paineis-mods]"); D.wait_for(timeout=8000)
    lista = D.locator("[data-painel-mod='Esperando você nas conversas']"); cont = D.locator("[data-painel-mod='Itens esperando você'] [data-painel-contador]")
    confere("N2.2.5: o painel 'Decisões pendentes' existe e, sem dado de decisões neste ensaio, diz isso em vez de inventar", espera(lambda: "Sem dado desta leitura agora" in D.locator("[data-painel-mod='Decisões pendentes']").inner_text() or "Nada aqui agora" in D.locator("[data-painel-mod='Decisões pendentes']").inner_text(), 15), D.locator("[data-painel-mod='Decisões pendentes']").inner_text())
    confere("N2.2.5: 'Esperando você nas conversas' lista o cartão aberto (texto) e o contador bate com o servidor", espera(lambda: lista.locator("[data-painel-item]").count() >= 1 and "aprovar gravar_arquivo" in lista.inner_text() and cont.inner_text().strip() == str(api("h/precisa-de-mim")[1]["total"]), 20), [lista.inner_text()[:160], cont.inner_text() if cont.count() else None])
    e.foto("paineis")
    pg.keyboard.press("Escape"); espera(lambda: D.count() == 0, 5)
    a0 = [a for a in e.proj(S0)["aprovacoes"] if a["estado"] == "pendente"][0]; api("h/aprovacao/responder", {"id": a0["id"], "escolha": "negar", "texto": a0.get("texto")}); espera(lambda: e.proj(S0)["status"] == "idle", 20)
    # instalar colando (onda 27: mora na aba de página "Adicionar", dentro de "Mais formas de adicionar", recolhido)
    pg.goto(f"{e.B}/#/config/mods"); pg.get_by_role("button", name="Adicionar", exact=True).click()
    pg.get_by_text("Mais formas de adicionar", exact=True).click()
    cx = pg.locator("[data-mods-manifesto]"); cx.wait_for(timeout=15000)
    cx.fill(json.dumps({**BOM, "codigo": "require('child_process')", "ganchos": [{**BOM["ganchos"][0], "acao": "liberar"}]})); pg.get_by_role("button", name="Conferir e instalar…").click()
    er = pg.locator("[data-mods-erros]")
    confere("N2.2.6: manifesto com campo desconhecido e ação que libera é RECUSADO, com os motivos; nada instalado", espera(lambda: er.count() == 1 and "campo desconhecido (codigo)" in er.inner_text() and "não existe ação que libere" in er.inner_text(), 10) and e.dlg().count() == 0 and len(api("mods/estado")[1]["mods"]) == 1, er.inner_text() if er.count() else None)
    e.foto("mods_recusa")
    cx.fill(json.dumps(BOM)); pg.get_by_role("button", name="Conferir e instalar…").click(); e.dlg().wait_for(timeout=8000); txt = e.dlg().inner_text()
    confere("N2.2.6: o manifesto bom mostra o texto do servidor (o que faz, procedência, fica desligado)", all(x in txt for x in ("exige cartão com este texto", "Procedência: manifesto colado por você", "fica DESLIGADO")), txt[:300].replace("\n", " | "))
    e.dlg().get_by_role("button", name="Instalar (fica desligado)").click()
    pg.get_by_role("button", name="Instalados", exact=True).click()  # onda 27: o mod instalado aparece na aba "Instalados"
    G = pg.locator("[data-mod='guarda-ata']")
    confere("N2.2.6: instalado DESLIGADO; o nome com marcação aparece como texto (nenhum <b> nasce dele)", espera(lambda: G.count() == 1 and G.get_attribute("data-ligado") == "nao", 10) and "<b>ata</b>" in G.inner_text() and G.locator("b").count() == 0, G.inner_text()[:120] if G.count() else None)
    G.get_by_role("button", name="Ligar…").click(); e.dlg().wait_for(timeout=8000); e.dlg().get_by_role("button", name="Ligar o mod").click(); espera(lambda: G.get_attribute("data-ligado") == "sim", 10)
    S2 = e.conversa_nova(); api("h/modo", {"sessao": S2, "modo": "escrita_aprovada"}); pg.reload(); e.campo().wait_for(timeout=15000)
    e.campo().fill("anote a ata"); pg.keyboard.press("Enter")
    cm = cartao().locator("[data-cartao-mod]")
    confere("N2.2.7: o cartão traz o texto do mod que pediu a confirmação", espera(lambda: cartao().count() == 1 and cm.count() == 1 and "pede a sua confirmação: Nota é registro: confira antes de gravar." in cm.inner_text(), 20) and cartao().get_by_role("button", name="Nesta sessão").count() == 0, cm.inner_text() if cm.count() else e.proj(S2)["chamadas"])
    e.foto("cartao_com_mod")
    cartao().get_by_role("button", name="Negar", exact=True).click(); espera(lambda: e.proj(S2)["status"] == "idle", 15)
    pg.goto(f"{e.B}/#/config/mods"); U = pg.locator("[data-mods-ultima]"); U.wait_for(timeout=15000)
    confere("N2.2.7: a tela diz qual foi a última ação e oferece desfazer", "ligou" in U.inner_text() and "guarda-ata" in U.inner_text(), U.inner_text())
    U.get_by_role("button", name="Desfazer…").click(); e.dlg().wait_for(timeout=8000)
    confere("N2.2.7: desfazer pede o texto do servidor (desligar o mod) e, confirmado, o mod desliga", "desligar o mod" in e.dlg().inner_text(), e.dlg().inner_text()[:200])
    e.dlg().get_by_role("button", name="Desfazer").click()
    confere("N2.2.7: desfeito: 'guarda-ata' desligado", espera(lambda: pg.locator("[data-mod='guarda-ata']").get_attribute("data-ligado") == "nao", 10))
    # propostas da Koema (onda 27: aba "Adicionar" > "Mais formas de adicionar"; a navegação da linha acima voltou para "Instalados")
    pg.get_by_role("button", name="Adicionar", exact=True).click()
    pg.get_by_text("Mais formas de adicionar", exact=True).click()
    PR = pg.locator("[data-proposta='proposto-pela-koema.json']"); PT = pg.locator("[data-proposta='torto.json']")
    confere("N2.2.8: a proposta da Koema aparece (passa no esquema) e a torta aparece recusada, com o motivo; nenhuma vale", PR.count() == 1 and "passa no esquema" in PR.inner_text() and "recusada pelo esquema" in PT.inner_text() and "não existe ação que libere" in PT.inner_text() and not any(m["id"] == "proposto-pela-koema" for m in api("mods/estado")[1]["mods"]), PT.inner_text()[:200])
    PR.get_by_role("button", name="Instalar…").click(); e.dlg().wait_for(timeout=8000)
    confere("N2.2.8: instalar a proposta mostra a procedência (escrita pela Koema)", "Procedência: proposta escrita pela Koema (proposto-pela-koema.json)" in e.dlg().inner_text(), e.dlg().inner_text()[-300:].replace("\n", " | "))
    e.foto("proposta_da_koema")
    pg.keyboard.press("Escape")
    reg = [json.loads(l) for l in open(f"{e.DADOS}/mods/registro.jsonl")]
    confere("N2.2 registro: cada ação ficou gravada, com a procedência na instalação", [(r["acao"], r["id"]) for r in reg] == [("ligar", "contraditorio"), ("instalar", "guarda-ata"), ("ligar", "guarda-ata"), ("desfazer", "guarda-ata")] and "colado por você" in reg[1]["procedencia"], [(r["acao"], r["id"]) for r in reg])
T.fim()

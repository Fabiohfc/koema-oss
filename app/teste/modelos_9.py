# Onda modelos e entradas · item 9 (oficina de habilidades: versão, desfazer, uso medido), NA TELA (Configurações › Habilidades).
#   M9.1 habilidade carregada no app aparece em "Carregadas neste app": desligada, versão em vigor, "nenhuma leitura", sem versão anterior
#   M9.2 ligar pela tela (texto do servidor); a conversa abre a habilidade duas vezes: a tela passa a dizer "aberta pela conversa 2 vezes"
#   M9.3 atualizar (carga nova da mesma origem, mudada): a versão muda, a anterior fica guardada, a habilidade entra desligada, o uso continua
#   M9.4 "Voltar à anterior" (texto do servidor): a versão volta, a pasta volta, a habilidade fica desligada; nada é apagado
# Habilidade SINTÉTICA numa pasta do ensaio. Tudo simulado (teste/ensaio_tela.py). Uso: R10_DIR=<rascunho> python3 teste/modelos_9.py
import os
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_modelos")
SKILL = "---\nname: resumir\ndescription: %s\n---\n# Resumir\nTexto sintético da habilidade de teste.\n"
with T.ensaio("m9") as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    origem = f"{e.PR}/origem_habilidades"; os.makedirs(f"{origem}/resumir", exist_ok=True)
    def carrega(desc):
        open(f"{origem}/resumir/SKILL.md", "w").write(SKILL % desc)
        st, r = api("pz/habilidades/carregar", {"pasta": origem, "escolhidos": ["resumir"]})
        st2, r2 = api("pz/habilidades/carregar", {"pasta": origem, "escolhidos": ["resumir"], "confirmacao": r.get("resumo", "")})
        return st, st2, r2
    st, st2, r = carrega("Resume um texto em três linhas")
    confere("M9 (preparo): habilidade sintética carregada pela rota (com o texto exato)", st == 428 and st2 == 200, [st, st2, str(r)[:160]])
    pg.goto(f"{e.B}/#/config/skills"); of = pg.locator("[data-oficina]"); linha = of.locator("[data-habilidade='resumir']")
    confere("M9.1: aparece em 'Carregadas neste app', desligada, sem leitura e sem versão anterior", espera(lambda: linha.count() == 1 and "desligada" in linha.inner_text(), 15) and "nenhuma leitura pela conversa em 30 dias" in linha.locator("[data-uso]").inner_text()
            and "sem versão anterior guardada" in linha.locator("[data-versao]").inner_text() and linha.get_by_role("button", name="Voltar à anterior").count() == 0, linha.inner_text().replace("\n", " | ") if linha.count() else None)
    v1 = api("pz/habilidades/uso")[1]["habilidades"][0]["versao"]["sha256"]
    confere("M9.1: a tela mostra a versão em vigor (começo do sha256)", v1[:8] in linha.locator("[data-versao]").inner_text(), linha.locator("[data-versao]").inner_text())
    linha.get_by_role("button", name="Ligar", exact=True).click(); e.dlg().wait_for(timeout=8000); txt = e.dlg().inner_text()
    confere("M9.2: ligar mostra o texto do servidor (continua não confiável)", "NÃO CONFIÁVEL" in txt, txt[:160].replace("\n", " | "))
    e.dlg().get_by_role("button", name="Ligar", exact=True).click()
    confere("M9.2: ligada", espera(lambda: "ligada" in linha.inner_text() and "desligada" not in linha.inner_text(), 10), linha.inner_text().replace("\n", " | "))
    S = api("h/sessao/nova", {})[1]["sessao"]
    for i in (1, 2):
        api("h/enviar", {"sessao": S, "texto": f"use a habilidade resumir ({i})"}); espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == i)(e.proj(S)), 25)
    confere("M9.2 (preparo): a conversa leu a habilidade nos dois turnos, como conteúdo de fora", [c["nome"] for c in e.proj(S)["chamadas"]] == ["habilidade_ler", "habilidade_ler"] and all(c["ok"] for c in e.proj(S)["chamadas"]) and e.proj(S)["contaminada"] is True, e.proj(S)["chamadas"])
    pg.reload()
    confere("M9.2: uso medido na tela: 'aberta pela conversa 2 vezes em 30 dias'", espera(lambda: linha.count() == 1 and "aberta pela conversa 2 vezes em 30 dias" in linha.locator("[data-uso]").inner_text(), 15), linha.locator("[data-uso]").inner_text() if linha.count() else None)
    e.foto("oficina_uso_medido")
    st, st2, r = carrega("Resume um texto em UMA linha")
    confere("M9.3 (preparo): atualização carregada", st == 428 and st2 == 200, [st, st2])
    pg.reload(); u = api("pz/habilidades/uso")[1]["habilidades"][0]
    confere("M9.3: versão nova em vigor, a anterior guardada, entra desligada, o uso continua", espera(lambda: linha.count() == 1 and "anterior guardada" in linha.locator("[data-versao]").inner_text(), 15) and u["versao"]["sha256"] != v1 and u["anterior"]["sha256"] == v1 and u["ligada"] is False
            and v1[:8] in linha.locator("[data-versao]").inner_text() and u["versao"]["sha256"][:8] in linha.locator("[data-versao]").inner_text() and "aberta pela conversa 2 vezes" in linha.inner_text(), linha.inner_text().replace("\n", " | "))
    e.foto("oficina_versao_anterior")
    linha.get_by_role("button", name="Voltar à anterior").click(); e.dlg().wait_for(timeout=8000); txt = e.dlg().inner_text()
    confere("M9.4: voltar mostra o texto do servidor (nada é apagado; volta desligada)", "Nada é apagado" in txt and "volta DESLIGADA" in txt and v1[:12] in txt, txt[:200].replace("\n", " | "))
    e.dlg().get_by_role("button", name="Voltar à anterior").click()
    confere("M9.4: a versão em vigor volta a ser a primeira e some o botão", espera(lambda: api("pz/habilidades/uso")[1]["habilidades"][0]["versao"]["sha256"] == v1 and linha.get_by_role("button", name="Voltar à anterior").count() == 0, 10), linha.inner_text().replace("\n", " | "))
    confere("M9.4: a pasta do app voltou ao texto de antes e a versão que saiu ficou guardada", "três linhas" in open(f"{e.DADOS}/habilidades/resumir/SKILL.md").read()
            and any(os.path.exists(f"{e.DADOS}/cargas/{c}/desfeito/resumir/SKILL.md") for c in os.listdir(f"{e.DADOS}/cargas")) and api("pz/habilidades/uso")[1]["habilidades"][0]["ligada"] is False)
T.fim()

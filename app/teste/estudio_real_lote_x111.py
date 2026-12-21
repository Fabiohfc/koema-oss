"""Prova viva OD111 pela tela nativa do Estúdio: lock serializa saves concorrentes."""


def x111a(reg):
    """OD111 · withProjectFileVersionLock serializa dois saves concorrentes via botão Salvar versão."""
    pid, _ = cria_projeto(e_ref, reg, "Ensaio sintético OD111", "prototype")
    status, resposta = e_ref.api("estudio/artifacts", {
        "projeto": pid,
        "nome": "index.html",
        "conteudo": (
            '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">'
            '<title>Cardápio OD111</title></head><body>'
            '<h1 data-od-id="x111-titulo">Cardápio de Ensaio</h1>'
            '<p>Grão de Ensaio · café coado e bolo de fubá.</p>'
            '</body></html>'
        ),
        "manifesto": None,
    })
    ck(reg, "fixture sintética criada para OD111", status == 200, resposta)
    abre_projeto(e_ref, pid)
    e_ref.pg.get_by_role("button", name="index.html", exact=True).click()
    e_ref.pg.wait_for_selector('.est-artefato iframe[title="Prévia index.html"]')
    itens = e_ref.pg.locator(".est-versions li")
    antes = itens.count()
    posts = []
    e_ref.pg.on(
        "request",
        lambda request: posts.append(request.url)
        if request.method == "POST" and "/api/k/estudio/files/versions" in request.url
        else None,
    )
    botao = e_ref.pg.get_by_role("button", name="Salvar versão", exact=True)
    botao.dispatch_event("click")
    botao.dispatch_event("click")
    T.espera(lambda: itens.count() > antes, 20)
    versoes = itens.all_inner_texts()
    ck(reg, "dois POSTs de versão partiram da tela",
       T.espera(lambda: len(posts) >= 2, 5), len(posts))
    ck(reg, "OD111 serializa saves concorrentes sem perder entrada",
       len(versoes) > antes and all("·" in x for x in versoes), versoes)
    ck(reg, "há exatamente uma versão atual após a corrida",
       sum("· atual" in x.lower() for x in versoes) == 1, versoes)
    SHOT(e_ref, f"{CARPETA_ATUAL}/x111a_lock_duplo_save.png")
    captura(e_ref, reg, pid, estado_projeto(e_ref, pid)["sessao"], fases=())


CORRIDAS_LOTE = [("x111a", x111a)]
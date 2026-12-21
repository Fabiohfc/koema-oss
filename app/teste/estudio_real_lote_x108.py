CORRIDAS_LOTE = []


def x108b(reg):
    """OD108 · modelo regrava HTML, polling atualiza a lista e tela salva o checkpoint."""
    e_ref.pg.set_viewport_size({"width": 1600, "height": 1200})
    pid, sess = cria_projeto(e_ref, reg, "Projeto Sintético OD108b", "prototype")
    html_v1 = (
        "<!doctype html><html lang='pt-BR'><head><meta charset='utf-8'>"
        "<title>Ensaio Sintético</title></head><body><main>"
        "<h1 id='od108-title' data-od-id='od108-title'>Ensaio Sintético v1</h1>"
        "<p>Conteúdo fictício para validar o histórico.</p></main></body></html>"
    )
    status, criado = api_m(e_ref, "POST", "estudio/artifacts", {
        "projeto": pid,
        "nome": "index.html",
        "conteudo": html_v1,
        "manifesto": None,
    })
    ck(reg, "fixture HTML sintética criada pela rota", status == 200, criado)
    abre_projeto(e_ref, pid)
    e_ref.pg.get_by_role("button", name="index.html", exact=True).click()
    linhas = e_ref.pg.locator(".est-versions li")
    ck(reg, "baseline v1 aparece ao abrir a lista", T.espera(lambda: linhas.count() == 1, 15),
       linhas.all_inner_texts())

    pedido = (
        "Regrave o arquivo existente index.html usando a ferramenta de escrita do Estúdio. "
        "Mantenha HTML completo e sintético, preserve o h1 com id e data-od-id od108-title e troque seu texto "
        "para 'Ensaio Sintético v2'. Não altere outros arquivos. Depois confirme o arquivo gravado."
    )
    envia_pedido(e_ref, sess, pedido, reg)
    resultado = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA, "reescrita-x108b")
    ck(reg, "turno real terminou", resultado.get("ok"), resultado)
    html_modelo = le_arquivo_projeto(e_ref, pid, "index.html")
    ck(reg, "drael-v2 regravou index.html pela ferramenta", bool(html_modelo)
       and "Ensaio Sintético v2" in html_modelo, hashlib.sha256((html_modelo or "").encode()).hexdigest())
    atualizou = T.espera(lambda: linhas.count() == 2 and "atual" in linhas.nth(0).inner_text()
                         and "v1 ·" in linhas.nth(1).inner_text(), 20)
    ck(reg, "histórico mostra a gravação nova e v1 sem reload", atualizou, linhas.all_inner_texts())

    frame = e_ref.pg.frame_locator(".est-artefato-stage iframe")
    e_ref.pg.get_by_role("button", name="Edição manual", exact=True).click()
    modo_ativo = lambda: frame.locator("html").evaluate("el => el.hasAttribute('data-od-edit-mode')")
    if not T.espera(modo_ativo, 2):
        e_ref.pg.get_by_role("button", name="Edição manual", exact=True).click()
        e_ref.pg.get_by_role("button", name="Edição manual", exact=True).click()
        assert T.espera(modo_ativo, 3), "modo de edição manual não ativou"
    titulo = frame.locator("#od108-title")
    titulo.wait_for(state="visible", timeout=10000)
    titulo.click(force=True)
    editando = frame.locator("[data-od-editing='true']").first
    editando.wait_for(state="visible", timeout=5000)
    editando.fill("Ensaio Sintético v2 · checkpoint")
    editando.press("Enter")
    botao = e_ref.pg.get_by_role("button", name="Salvar versão", exact=True)
    assert T.espera(lambda: botao.is_enabled(), 10), "Salvar versão não habilitou após edição"
    botao.click()
    ok_lista = T.espera(lambda: not botao.is_enabled() and linhas.count() == 3
                        and linhas.nth(0).inner_text().startswith("v2 ·"), 20)
    textos = linhas.all_inner_texts()
    ck(reg, "checkpoint criado pelo botão Salvar versão", ok_lista, textos)
    ck(reg, "lista sem reload mostra v2, AI e v1, com v2 atual", len(textos) == 3
       and textos[0].startswith("v2 ·") and "· ai" in textos[1]
       and textos[2].startswith("v1 ·")
       and "atual" in textos[0], textos)
    SHOT(e_ref, f"{CARPETA_ATUAL}/x108b_lista_v1_v2_sem_reload.png")
    captura(e_ref, reg, pid, sess, fases=("producao",))


CORRIDAS_LOTE = [("x108b", x108b)]

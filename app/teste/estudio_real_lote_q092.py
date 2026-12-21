def q092a(reg):
    """OD092 · export standalone disparado pelo botão HTML da prévia do Estúdio."""
    pid, _ = cria_projeto(e_ref, reg, "Projeto sintético OD092", "prototype")
    arquivos = [
        ("index.html", (
            '<!doctype html><html><head><meta charset="utf-8">'
            '<link rel="stylesheet" href="styles/site.css"></head><body>'
            '<h1>Ensaio visual sintético</h1><img src="assets/sinal.svg">'
            '<script src="scripts/site.js"></script></body></html>'
        ), None),
        ("styles/site.css", "body { color: #334155; } img { width: 1px; }", {
            "kind": "code-snippet", "renderer": "code", "exports": ["txt"],
        }),
        ("scripts/site.js", "document.body.dataset.od092 = 'bundled';", {
            "kind": "code-snippet", "renderer": "code", "exports": ["txt"],
        }),
        ("assets/sinal.svg", '<svg xmlns="http://www.w3.org/2000/svg"><title>Ensaio</title></svg>', None),
    ]
    for nome, conteudo, manifesto in arquivos:
        status, resposta = e_ref.api("estudio/artifacts", {
            "projeto": pid,
            "nome": nome,
            "conteudo": conteudo,
            "manifesto": manifesto,
        })
        ck(reg, f"fixture sintética criada: {nome}", status == 200, resposta)

    abre_projeto(e_ref, pid)
    e_ref.pg.get_by_role("button", name="index.html", exact=True).click()
    e_ref.pg.wait_for_selector('.est-artefato iframe[title="Prévia index.html"]')
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_artefato_pronto.png")
    with e_ref.pg.expect_download(timeout=20000) as download_info:
        e_ref.pg.get_by_role("button", name="HTML", exact=True).click()
    download = download_info.value
    destino = f"{CARPETA_ATUAL}/export-standalone.html"
    download.save_as(destino)
    with open(destino, encoding="utf-8") as exportado:
        html = exportado.read()
    ck(reg, "a tela exporta arquivo HTML autônomo", download.suggested_filename.endswith(".html"),
       download.suggested_filename)
    ck(reg, "CSS local foi incorporado no bundle",
       'data-koema-bundled="styles/site.css"' in html)
    ck(reg, "imagem local foi incorporada no bundle", "data:image/svg+xml;base64," in html)
    ck(reg, "script local foi incorporado no bundle", "document.body.dataset.od092" in html)
    ck(reg, "bundle não mantém referências locais da fixture",
       not any(ref in html for ref in (
           'href="styles/site.css"', 'src="assets/sinal.svg"', 'src="scripts/site.js"',
       )))
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_export_standalone.png")
    captura(e_ref, reg, pid, estado_projeto(e_ref, pid)["sessao"], fases=())


CORRIDAS_LOTE = [("q092a", q092a)]

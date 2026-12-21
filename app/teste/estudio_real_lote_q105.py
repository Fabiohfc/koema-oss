CORRIDAS_LOTE = []


def q105a(reg):
    pid, _sess = cria_projeto(e_ref, reg, "Q105 Artefato Vivo", "live-artifact")
    template = (
        '<main><h1>{{ data.title }}</h1>'
        '<ul><li data-od-repeat="item in data.cards">{{ item }}</li></ul></main>'
    )
    input_artifact = {
        "title": "Painel Sintético",
        "slug": "painel-sintetico-q105",
        "preview": {"type": "html", "entry": "index.html"},
        "document": {
            "format": "html_template_v1",
            "templatePath": "template.html",
            "generatedPreviewPath": "index.html",
            "dataPath": "data.json",
            "dataJson": {
                "title": "Resumo de Ensaio",
                "cards": ["Amostra Alfa", "<em>Texto escapado</em>"],
            },
        },
    }
    status, body = api_m(e_ref, "POST", "estudio/live-artifacts", {
        "projeto": pid,
        "input": input_artifact,
        "templateHtml": template,
    })
    artifact = body.get("artifact") or {}
    preview_file = body.get("previewFile") or ""
    ck(reg, "rota viva cria artefato html_template_v1", status == 200
       and artifact.get("document", {}).get("format") == "html_template_v1" and bool(preview_file), body)
    rendered = le_arquivo_projeto(e_ref, pid, preview_file) if preview_file else ""
    ck(reg, "OD105 aplica repeat e escape no arquivo pré-gerado", rendered == (
        "<main><h1>Resumo de Ensaio</h1><ul><li>Amostra Alfa</li>"
        "<li>&lt;em&gt;Texto escapado&lt;/em&gt;</li></ul></main>"
    ), rendered)
    abre_projeto(e_ref, pid)
    e_ref.pg.get_by_role("button", name=preview_file, exact=True).click()
    frame = e_ref.pg.frame_locator(f"iframe[title='Prévia {preview_file}']")
    T.espera(lambda: "Resumo de Ensaio" in frame.locator("body").inner_text(), 20)
    texto = frame.locator("body").inner_text()
    ck(reg, "tela do Estúdio mostra os valores renderizados", texto == (
        "Resumo de Ensaio\nAmostra Alfa\n<em>Texto escapado</em>"
    ), texto)
    SHOT(e_ref, f"{CARPETA_ATUAL}/q105a_previa.png")
    captura(e_ref, reg, pid, _sess)


CORRIDAS_LOTE = [("q105a", q105a)]

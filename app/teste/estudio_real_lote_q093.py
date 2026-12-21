def q093a(reg):
    pid, sess = cria_projeto(e_ref, reg, "Feira Sintética Q093", "marketing")
    html_origem = """<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Feira do Vento Q093</title><style>body{color:#234;background:#f4efe6}</style></head>
<body><main><h1>Feira do Vento Q093</h1><p>Feira fictícia de sementes de papel.</p>
<script>document.body.dataset.q093 = 'sintetico';</script></main></body></html>"""
    status, criado = e_ref.api("estudio/artifacts", {
        "projeto": pid,
        "nome": "index.html",
        "conteudo": html_origem,
    })
    ck(reg, "arquivo sintético criado no perfil de ensaio", status == 200
       and criado.get("fileName") == "index.html", {"status": status, "retorno": criado})
    abre_projeto(e_ref, pid)
    estado = estado_projeto(e_ref, pid)
    arquivos = estado.get("arquivos") or []
    principal = "index.html" if "index.html" in arquivos else None
    ck(reg, "tela abriu o artefato sintético", principal is not None, arquivos)
    if not principal:
        captura(e_ref, reg, pid, sess)
        return

    abre_projeto(e_ref, pid)
    e_ref.pg.locator(".est-artefato-toolbar").wait_for(state="visible", timeout=30000)
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_exportacao_q093.png")
    ck(reg, "gatilho HTML está visível na prévia do Estúdio",
       e_ref.pg.get_by_role("button", name="HTML", exact=True).count() == 1)
    download_path = f"{CARPETA_ATUAL}/feira_q093.html"
    try:
        with e_ref.pg.expect_download(timeout=30000) as download_info:
            e_ref.pg.get_by_role("button", name="HTML", exact=True).click()
        download_info.value.save_as(download_path)
        html = open(download_path, encoding="utf-8").read()
    except Exception as erro:
        ck(reg, "exportação HTML pela tela baixa o documento", False, str(erro))
        captura(e_ref, reg, pid, sess)
        return
    ck(reg, "HTML da tela contém o conteúdo sintético", "Feira do Vento Q093" in html)
    ck(reg, "bundle da tela preserva style e script inline",
       "body{color:#234;background:#f4efe6}" in html
       and "document.body.dataset.q093 = 'sintetico'" in html)
    ck(reg, "bundle da tela manteve o documento HTML íntegro", "<html" in html and "</html>" in html)
    captura(e_ref, reg, pid, sess)


CORRIDAS_LOTE = [("q093a", q093a)]

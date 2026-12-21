def _p05_brand(e, reg, title, marker, design_md=""):
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Fixture)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}/"
    try:
        entrada_fresca(e)
        sec = secao_marca(e)
        sec.get_by_role("button", name="Extrair marca de um site", exact=True).click()
        form = sec.get_by_role("form", name="Extrair marca de um site")
        form.get_by_label("Endereço do site", exact=True).fill(url)
        if design_md:
            form.locator("textarea").fill(design_md)
        SHOT(e, f"{CARPETA_ATUAL}/tela_{marker}.png")
        criado = responde(
            e,
            "POST",
            "estudio/marcas",
            lambda: form.get_by_role("button", name="Extrair", exact=True).click(),
        )
        corpo = criado[1] or {}
        bid = corpo.get("id")
        pid = corpo.get("projectId")
        ck(reg, f"tela cria marca fictícia {marker}", criado[0] == 200 and bool(bid), corpo)
        if not bid or not pid:
            return None, None, None, {}
        try:
            e.pg.wait_for_function(
                "(p) => window.location.hash === '#/criar/estudio/' + encodeURIComponent(p)",
                arg=pid,
                timeout=30000,
            )
        except Exception:
            pass
        sess = estado_projeto(e, pid).get("sessao")
        if sess:
            fim = time.time() + TETO_CORRIDA
            turno = espera_turno(e, reg, sess, fim, marker)
            ck(reg, f"{marker} extração real concluiu pelo motor drael-v2", turno["ok"], turno)
            captura(e, reg, pid, sess)
        estado = api_m(e, "GET", f"estudio/marcas/{bid}")[1] or {}
        return bid, pid, corpo.get("designSystemId"), estado
    finally:
        srv.shutdown()
        srv.server_close()


def p05a(reg):
    """OD068 · o clique de criação da marca cria o projeto de marca pelo caminho da tela."""
    bid, pid, dsid, detail = _p05_brand(
        e_ref, reg, "Marca Ensaio Local", "p05a-vinculo-local"
    )
    meta = (detail.get("meta") or {})
    projeto = json.load(open(f"{e_ref.DADOS}/estudio/estado.json"))
    projeto = (projeto.get("projetos") or {}).get(pid, {})
    workspace = (projeto.get("metadata") or {}).get("workspaceProject")
    ck(reg, "OD068 cria projeto brand- e sistema user: pelo gatilho da tela",
       bool(bid and pid and pid.startswith("brand-") and dsid == meta.get("designSystemId")),
       {"brand": bid, "project": pid, "system": dsid})
    ck(reg, "OD068 vínculo local tem contrato personal/local, se há Workspace ativo",
       workspace is None or (workspace.get("visibility") == "personal"
       and workspace.get("syncState") == "local_only"), workspace)
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_p05a_projeto.png")


def p05b(reg):
    """OD074 · seleção de plugin na tela resolve o sistema declarado no snapshot."""
    catalogo = e_ref.api("estudio/projetos?catalogo=plugins")[1].get("plugins") or []
    plugin = next((p for p in catalogo if p.get("id") == "design-systems/cafe"), None)
    ck(reg, "catálogo da tela contém plugin sintético de sistema", bool(plugin),
       plugin.get("id") if plugin else [p.get("id") for p in catalogo[:8]])
    if not plugin:
        return
    pid, sess = cria_projeto(e_ref, reg, "Ensaio de sistema por plugin", "marketing")
    resumo = e_ref.pg.locator("summary").filter(
        has_text="Skills e plugins do projeto"
    ).first
    aberto = resumo.evaluate("el => el.closest('details').open")
    ck(reg, "OD074 tela abre o painel de plugins", aberto)
    resumo_plugins = e_ref.pg.locator("summary").filter(
        has_text="Plugins oficiais"
    ).first
    plugins_aberto = resumo_plugins.evaluate(
        "el => el.closest('details').open"
    )
    if not plugins_aberto:
        resumo_plugins.click()
    checkbox = e_ref.pg.get_by_label(plugin["nome"], exact=True)
    checkbox.scroll_into_view_if_needed()
    try:
        checkbox.check()
    except Exception:
        ativo = plugin["id"] in (
            estado_projeto(e_ref, pid).get("projeto", {}).get("pluginsAtivos") or []
        )
        if not ativo:
            raise
    ativo = plugin["id"] in (
        estado_projeto(e_ref, pid).get("projeto", {}).get("pluginsAtivos") or []
    )
    ck(reg, "OD074 tela marca o plugin ativo", ativo, plugin["id"])
    d0 = n_recebidos()
    envia_pedido(e_ref, sess,
        "Crie uma página para a cafeteria fictícia Cantinho de Ensaio usando o sistema do plugin ativo.", reg)
    r = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA, "p05b")
    ck(reg, "OD074 turno real terminou", r["ok"], r)
    sistemas = recebidos(d0)
    ck(reg, "OD074 sistema do plugin chegou ao motor real",
       any("Active design system" in s and "#5d4432" in s.lower()
       for s in sistemas), len(sistemas))
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_p05b_plugin_ativo.png")
    captura(e_ref, reg, pid, sess)


def _p05_provider_ui(reg, marker):
    """OD075/076 · o motor drael-v2 é HTTP; exercita o envio pela tela e registra o limite de escopo."""
    pid, sess = cria_projeto(e_ref, reg, f"Ensaio de transporte {marker}", "document")
    d0 = n_recebidos()
    envia_pedido(e_ref, sess,
        f"Escreva uma frase sintética de confirmação contendo {marker}; não crie arquivos.", reg)
    r = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA, marker)
    ck(reg, f"{marker} chat real aceito no provider HTTP", r["ok"], r)
    recebidos_ui = recebidos(d0)
    ck(reg, f"{marker} system prompt chegou à ponte drael-v2", bool(recebidos_ui), len(recebidos_ui))
    nota(reg, "O caminho da tela usa provider HTTP drael-v2, sem argv nem shim Windows; "
         "os ramos CLI de OD não são exercitados por este transporte.")
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_{marker}.png")
    captura(e_ref, reg, pid, sess)


def p05c(reg):
    """OD075 · orçamento de prompt argv; Koema usa o provider HTTP no Estúdio."""
    _p05_provider_ui(reg, "p05c-argv")


def p05d(reg):
    """OD076 · orçamento cmd shim do Windows; Koema usa o provider HTTP no Estúdio."""
    _p05_provider_ui(reg, "p05d-cmd-shim")


def p05e(reg):
    """OD077 · corrida de criação de DESIGN.md disparada pelo chat visível do Estúdio."""
    pid, sess = cria_projeto(e_ref, reg, "Sistema escrito em ensaio", "document")
    envia_pedido(e_ref, sess,
        "Crie um design system fictício para uma oficina imaginária. Grave DESIGN.md com "
        "paleta, tipografia e regras de componente; use apenas conteúdo sintético.", reg)
    r = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA, "p05e")
    ck(reg, "OD077 turno real de criação terminou", r["ok"], r)
    design = le_arquivo_projeto(e_ref, pid, "DESIGN.md") or ""
    ck(reg, "OD077 tela recebeu DESIGN.md gravado pelo agente", bool(design)
       and "paleta" in design.lower(), {"bytes": len(design), "inicio": design[:120]})
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_p05e_design_md.png")
    captura(e_ref, reg, pid, sess)


def p05f(reg):
    """OD079 · a tela inicia uma marca de texto sintético e sincroniza ao mesmo user:<id>."""
    design_md = (
        "---\nname: Oficina Ensaio Violeta\ncategory: Brands\n---\n\n"
        "# Oficina Ensaio Violeta\n\n"
        "## Overview\nOficina fictícia de restauro artesanal e atendimento acolhedor.\n\n"
        "## Colors\n- Primary: #7653a6\n- Background: #f4e9ff\n\n"
        "## Typography\n- Body: Inter\n"
    )
    bid, pid, dsid, detail = _p05_brand(
        e_ref, reg, "Marca Ensaio Sincronizada", "p05f-sincronia", design_md
    )
    entrada_fresca(e_ref)
    item = secao_marca(e_ref).locator(f"li[data-marca='{bid}']") if bid else None
    finalizado = (0, {})
    ready = bool((api_m(e_ref, "GET", f"estudio/marcas/{bid}")[1] or {})
                 .get("meta", {}).get("status") == "ready") if bid else False
    if item and item.count() and not ready:
        finalizado = responde(
            e_ref,
            "POST",
            f"estudio/marcas/{bid}/finalize",
            lambda: item.locator("button[aria-label^='Finalizar ']").click(),
        )
    ck(reg, "OD079 finalização pela tela conclui",
       finalizado[0] == 200 or ready, {"response": finalizado, "ready": ready})
    detail = (api_m(e_ref, "GET", f"estudio/marcas/{bid}")[1] or {}) if bid else {}
    meta = detail.get("meta") or {}
    sistema = le_ds(e_ref, dsid)[1] if dsid else ""
    catalogo = catalogo_ds(e_ref)
    marca = detail.get("brand") or {}
    cores = [c.get("hex") for c in marca.get("colors") or [] if c.get("hex")]
    ck(reg, "OD079 mantém o mesmo user:<id> criado no início",
       bool(bid and dsid and meta.get("designSystemId") == dsid
       and meta.get("status") == "ready" and dsid in catalogo
       and catalogo[dsid].get("origem") == "usuario"),
       {"brand": bid, "draft": dsid, "final": meta.get("designSystemId")})
    ck(reg, "OD079 sincroniza DESIGN.md sintético no sistema registrado",
       isinstance(sistema, str) and bool(marca.get("name"))
       and marca["name"] in sistema and any(c.lower() in sistema.lower() for c in cores),
       {"marca": marca.get("name"), "cores": cores, "inicio": (sistema or "")[:220]})
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_p05f_sistema.png")


CORRIDAS_LOTE = [
    ("p05a", p05a),
    ("p05b", p05b),
    ("p05c", p05c),
    ("p05d", p05d),
    ("p05e", p05e),
    ("p05f", p05f),
]

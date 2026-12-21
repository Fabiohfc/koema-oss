import socket


def porta_efemera():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


T.PONTE, T.MOTOR, T.CDP = (porta_efemera() for _ in range(3))
T.B = f"http://127.0.0.1:{T.PONTE}"


def b06a(reg):
    """OD066 pela tela: finalizar marca sintética, abrir o projeto e ler sua memória visível."""
    reg["sem_sessao"] = True
    entrada_fresca(e_ref)
    criada = e_ref.api("estudio/marcas", {"designMd": DESIGN_MD_POMAR})
    bid = (criada[1] or {}).get("id")
    pid = (criada[1] or {}).get("projectId")
    ck(reg, "OD066 marca sintética cria projeto de perfil", criada[0] == 200 and bool(bid) and bool(pid), criada)
    if not bid or not pid:
        return

    antes = e_ref.api(f"estudio/projeto?visao=memoria&id={pid}")[1].get("memoria") or {}
    ck(reg, "OD066 perfil começa sem entradas de marca", not antes.get("items"), antes)
    finalizada = e_ref.api(f"estudio/marcas/{bid}/finalize", {})
    depois = e_ref.api(f"estudio/projeto?visao=memoria&id={pid}")[1]
    entradas = depois.get("entradas") or []
    ck(reg, "OD066 finalização grava memória source: brand no projeto", finalizada[0] == 200
       and len([i for i in entradas if i.get("origem") == "brand"]) >= 5,
       {"finalize": finalizada[0], "entradas": len(entradas)})

    prompt = e_ref.api(f"estudio/prompt?projeto={pid}&fase=plano")[1].get("prompt") or ""
    ck(reg, "OD066 prompt do perfil inclui direção visual da marca",
       "visual direction" in prompt and "#fbf6ea" in prompt.lower(), prompt[-1200:])

    entrada_fresca(e_ref)
    item = secao_marca(e_ref).locator(f"li[data-marca='{bid}']")
    if item.count():
        link = item.get_by_role("link", name=re.compile(r"^Abrir projeto de "))
        if link.count():
            link.click()
    aberto = espera_hash_projeto(e_ref, pid)
    painel = e_ref.pg.locator("details.est-recursos", has_text="Memória deste perfil").first
    visivel = T.espera(lambda: painel.count() == 1 and "Memória deste perfil" in painel.inner_text(), 20)
    if visivel and painel.get_attribute("open") is None:
        painel.locator("summary").click()
    itens_tela = painel.locator("ul.est-memoria-itens li")
    T.espera(lambda: itens_tela.count() >= 5, 10)
    resumo = painel.locator("summary").inner_text() if painel.count() else ""
    texto_tela = painel.inner_text() if painel.count() else ""
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_memoria_marca.png")
    ck(reg, "OD066 tela mostra entradas da marca no perfil", aberto and visivel
       and "(6)" in resumo and itens_tela.count() >= 5 and "#fbf6ea" in texto_tela.lower(),
       {"aberto": aberto, "resumo": resumo, "itens": itens_tela.count(), "texto": texto_tela[:500]})


CORRIDAS_LOTE = [("b06a", b06a)]

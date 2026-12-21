import socket

# O runner fixa portas compartilhadas entre lotes; reserva portas próprias enquanto os outros lotes rodam.
_portas = []
for _ in range(3):
    with socket.socket() as _sock:
        _sock.bind(("127.0.0.1", 0))
        _portas.append(_sock.getsockname()[1])
T.PONTE, T.MOTOR, T.CDP = _portas
T.B = f"http://127.0.0.1:{T.PONTE}"


def b07a(reg):
    """OD067: excluir marca pelo Kit deve retirar marca e sistema no caminho visível."""
    reg["sem_sessao"] = True

    # A marca e o DESIGN.md são fictícios; só a confirmação da exclusão usa a tela.
    criada = e_ref.api("estudio/marcas", {"designMd": DESIGN_MD_POMAR})
    bid = (criada[1] or {}).get("id")
    detalhe = espera_marca(e_ref, bid, lambda estado: estado in ("ready", "failed"), 60) if bid else {}
    meta = detalhe.get("meta") or {}
    dsid = meta.get("designSystemId") or ""
    ck(reg, "pré-condição: marca fictícia pronta e ligada ao sistema user:<id>",
       criada[0] == 200 and meta.get("status") == "ready" and bool(dsid),
       {"status": meta.get("status"), "sistema": dsid})
    if not (criada[0] == 200 and meta.get("status") == "ready" and dsid):
        return

    entrada_fresca(e_ref)
    secao = secao_marca(e_ref)
    item = secao.locator(f"li[data-marca='{bid}']")
    ck(reg, "tela lista a marca sintética antes da exclusão", item.count() == 1, bid)
    if item.count() != 1:
        return
    SHOT(e_ref, f"{CARPETA_ATUAL}/antes.png")

    item.get_by_role("button", name=re.compile(r"^Excluir ")).click()
    dialogo = item.get_by_role("alertdialog", name="Confirmar exclusão")
    resposta = responde(e_ref, "DELETE", f"estudio/marcas/{bid}",
        lambda: dialogo.get_by_role("button", name="Confirmar exclusão", exact=True).click())
    sumiu = T.espera(lambda: item.count() == 0, 20)
    sistema_sumiu = T.espera(
        lambda: secao_ds(e_ref).locator(f"li[data-sistema='{dsid}']").count() == 0,
        20,
    )
    sistema_na_tela = secao_ds(e_ref).locator(f"li[data-sistema='{dsid}']").count()
    catalogo = catalogo_ds(e_ref)
    detalhe_depois = api_m(e_ref, "GET", f"estudio/marcas/{bid}")
    SHOT(e_ref, f"{CARPETA_ATUAL}/depois.png")

    ck(reg, "OD067 tela: DELETE remove marca e sistema ligado do catálogo", resposta[0] == 200
       and sumiu and sistema_sumiu and sistema_na_tela == 0 and dsid not in catalogo and detalhe_depois[0] == 404,
       {"delete": resposta[0], "marca_na_tela": item.count(), "sistema_na_tela": sistema_na_tela,
        "sistema_no_catalogo": dsid in catalogo, "detalhe": detalhe_depois[0]})

CORRIDAS_LOTE = [("b07a", b07a)]

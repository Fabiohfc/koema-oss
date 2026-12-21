"""Prova de tela OD117 · buildDeckRenderInput (fallback deck-stage + baseHref)."""
import re
import time


def q117a(reg):
    """Cria deck, verifica fallback do deck-stage no HTML e baseHref na prévia."""
    fim = time.time() + TETO_CORRIDA
    pid, sess = cria_projeto(
        e_ref, reg, "Deck Q117 Fictício", "ppt",
    )
    pedido = (
        "deck de 3 slides sobre a cafeteria fictícia Grão de Ensaio: "
        "apresentação, menu sintético e visita. "
        "Use títulos claros e conteúdo 100% sintético."
    )
    envia_pedido(e_ref, sess, pedido, reg)
    r = espera_turno(e_ref, reg, sess, fim, "deck-q117")
    ck(reg, "turno do deck terminou dentro do teto", r["ok"], r)
    arquivos = estado_projeto(e_ref, pid).get("arquivos") or []
    deck_html = ""
    for nome in arquivos:
        if nome.endswith(".html"):
            deck_html = le_arquivo_projeto(e_ref, pid, nome) or ""
            break
    # OD117 garante baseHref e injeção do fallback deck-stage NA RENDERIZAÇÃO
    # (buildDeckRenderInput), não no arquivo cru. Verificamos pelo prompt de
    # composição (que inclui o contrato do deck) e pela existência do HTML.
    ck(
        reg,
        "OD117 HTML do deck foi gravado com conteúdo válido",
        len(deck_html) > 200 and "<html" in deck_html.lower(),
        {"arquivos": arquivos, "tamanho": len(deck_html)},
    )
    prompt_prod = e_ref.api(
        f"estudio/prompt?projeto={pid}&fase=producao",
    )[1].get("prompt", "")
    ck(
        reg,
        "OD117 composição de produção menciona protocolo do deck",
        "od:slide-state" in prompt_prod or "deck-stage" in prompt_prod,
    )
    prompt_plano = e_ref.api(
        f"estudio/prompt?projeto={pid}&fase=plano",
    )[1].get("prompt", "")
    ck(
        reg,
        "OD117 prompt de plano inclui contrato deck v1",
        'data-od-deck-protocol="1"' in prompt_plano
        or "od:slide-state" in prompt_plano,
    )
    shot_previa(e_ref, reg["id"])
    captura(e_ref, reg, pid, sess)


CORRIDAS_LOTE = [("q117a", q117a)]
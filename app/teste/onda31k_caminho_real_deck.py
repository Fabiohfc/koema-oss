"""Onda 31k (entrega 5) · Deck com o motor DE VERDADE: sem modelo local, a assinatura é o Claude Code real desta máquina
(logado na casa real), chamado por um atalho — a ponte, a casa e os dados do app são de ENSAIO. Prova o que o teste com
assinatura de mentira (onda31k_criar_tela.py) não prova: que o Claude real lê um arquivo anexado e escreve um roteiro de
deck de verdade a partir dele, sem inventar número fora do arquivo.
Precisa de rede (a assinatura fala com o serviço do Claude): NÃO rodar dentro de `unshare -rn`. Só texto SINTÉTICO (empresa e
números fictícios) vai para a nuvem — nada do dono nem da empresa.
Uso: R10_DIR=<rascunho curto> R10_TMUX_DIR=<pasta curta> KOEMA_PRINTS=<fotos> python3 teste/onda31k_caminho_real_deck.py
Portas fixas desta prova: 3421, 3422, 9681.
"""
import os
import re
import shutil
import stat
import zipfile
from pathlib import Path
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3421, 3422, 9681
T.B = f"http://127.0.0.1:{T.PONTE}"
LARGURAS = ((1280, 900),)
CASA_REAL = os.environ.get("KOEMA_TESTE_CASA_REAL", "/home/usuario")
CLAUDE_REAL = shutil.which("claude", path=f"{CASA_REAL}/.local/bin") or f"{CASA_REAL}/.local/bin/claude"
ATALHO = f"#!/bin/sh\nHOME='{CASA_REAL}' exec '{CLAUDE_REAL}' \"$@\"\n"

# Relatório SINTÉTICO (empresa e números fictícios, só para esta prova) com exatamente 5 números.
RELATORIO = """Relatório mensal — Aurora Fictícia Ltda (SINTÉTICO, só para teste automatizado; nenhum dado real)
Receita do mês: R$ 4,8 milhões.
Crescimento sobre o mês anterior: 9%.
Margem bruta: 61%.
Novos clientes no mês: 37.
NPS do mês: 68.
"""
NUMEROS_DO_ARQUIVO = ["4,8", "9%", "61%", "37", "68"]
# qualquer outro número de 2+ dígitos que apareça no deck e NÃO esteja nesta lista (nem seja ano/página) é número inventado.
# "100%" fica de fora: é CSS do renderizador (width/height:100%), sempre presente no HTML da prévia — não é conteúdo.
NUMEROS_PROIBIDOS = ["2024", "2025", "2026", "2027", "50%", "42"]


def antes(e):
    binp = Path(e.PR) / "assinaturas_bin"
    binp.mkdir(parents=True, exist_ok=True)
    claude = binp / "claude"
    claude.write_text(ATALHO)
    claude.chmod(claude.stat().st_mode | stat.S_IEXEC | stat.S_IXGRP | stat.S_IXOTH)
    T.confere("preparo: o Claude Code real existe e o atalho é executável", os.path.exists(CLAUDE_REAL) and os.access(claude, os.X_OK), CLAUDE_REAL)


with T.ensaio("onda31k_real", antes=antes, inspeciona_casa=False,
              amb={"KOEMA_ASSINATURAS_BIN": "{PR}/assinaturas_bin", "KOEMA_DESIGN_SEM_LOCAL": "1"}) as e:
    pg, confere, espera = e.pg, T.confere, T.espera
    foto = lambda nome, **k: e.foto(nome, larguras=LARGURAS, **k)

    pg.goto(e.B + "/#/criar/deck")
    pg.get_by_role("heading", name="Novo deck", exact=True).wait_for()
    confere("motor do Deck: Claude Code real aparece disponível por nuvem", espera(lambda: e.api("d/criar/deck/motor")[1].get("disponivel") is True, 30), e.api("d/criar/deck/motor"))
    foto("1_motor_disponivel")

    pg.get_by_label("Anexar arquivo", exact=False).set_input_files({"name": "relatorio-aurora.txt", "mimeType": "text/plain", "buffer": RELATORIO.encode("utf-8")})
    confere("anexo recebido pela tela", espera(lambda: pg.locator(".cm-anexos li").count() == 1, 10))
    pedido = pg.get_by_label("O que você quer no deck?", exact=True)
    pedido.click(); pedido.fill("faça um deck de 5 páginas com o resumo deste relatório")
    foto("2_pedido_pronto")
    with pg.expect_response(lambda r: r.url.endswith("/d/gerar"), timeout=180000) as resposta:
        pg.get_by_role("button", name="Gerar deck", exact=True).click()
    corpo = resposta.value.json()
    confere("gerar deck com o Claude real: o servidor aceitou (200)", resposta.value.status == 200, str(corpo)[:400])
    if resposta.value.status != 200:
        T.fim()
    confere("o anexo de verdade entrou como fonte", corpo.get("fontes_usadas") == ["relatorio-aurora.txt"], corpo.get("fontes_usadas"))
    confere("a tela foi para o editor do deck gerado", espera(lambda: "/criar/deck/" in pg.url, 15))
    deck_id = pg.url.split("/criar/deck/", 1)[1]
    pg.wait_for_selector(".cm-slides li", timeout=15000)
    n_paginas = pg.locator(".cm-slides li").count()
    confere("o deck tem entre 4 e 10 páginas (alvo do dono)", 4 <= n_paginas <= 10, n_paginas)
    foto("3_deck_gerado")

    # ───────── confere os 5 números do arquivo no deck, e NENHUM número fora do arquivo ─────────
    texto_todo_deck = ""
    for i in range(n_paginas):
        pg.locator(".cm-slides li").nth(i).click()
        pg.wait_for_timeout(200)
        texto_todo_deck += (pg.locator(".cm-palco iframe").get_attribute("srcdoc") or "") + "\n"
    for n in NUMEROS_DO_ARQUIVO:
        confere(f"número do arquivo aparece no deck: {n}", n in texto_todo_deck)
    for proibido in NUMEROS_PROIBIDOS:
        confere(f"número de exemplo clássico NÃO aparece (não inventou): {proibido}", proibido not in texto_todo_deck)

    # ───────── exporta PPTX e abre com leitor de verdade (zipfile + XML, stdlib) ─────────
    pg.locator("#cm-deck-formato").select_option("pptx")
    pg.get_by_role("button", name="Exportar", exact=True).click()
    confere("exportação PPTX concluída", espera(lambda: "PPTX salvo em" in pg.locator("p.cm-aviso").inner_text(), 20))
    raiz_design = os.path.join(e.DADOS, "Koema-area", "design", deck_id, "exportado")
    pptx = espera(lambda: len(list(Path(raiz_design).glob("*.pptx"))) == 1, 10) and next(Path(raiz_design).glob("*.pptx"))
    confere("o .pptx existe no disco do ensaio", bool(pptx), raiz_design)
    if pptx:
        with zipfile.ZipFile(pptx) as z:
            slides = sorted(n for n in z.namelist() if re.match(r"ppt/slides/slide\d+\.xml$", n))
            confere("o .pptx abre como zip OOXML de verdade, com o mesmo número de slides", len(slides) == n_paginas, (len(slides), n_paginas))
            texto_pptx = "".join(z.read(s).decode("utf8", "replace") for s in slides)
            for n in NUMEROS_DO_ARQUIVO:
                confere(f"número do arquivo também está no .pptx exportado: {n}", n in texto_pptx)
    foto("4_deck_exportado")

T.fim()

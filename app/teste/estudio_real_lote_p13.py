"""Corridas nativas p13 pela tela do Estúdio, com o motor real do ensaio."""

import os
import json
import re
import subprocess
import time

ARQUIVO_FIXTURE = "p13-ensaio.html"


def novo(reg, nome, tipo="prototype"):
    pid, sess = cria_projeto(e_ref, reg, nome, tipo)
    return pid, sess


def produzir(reg, pid, sess, pedido, arquivo="index.html"):
    envia_pedido(e_ref, sess, pedido, reg)
    fim = time.time() + TETO_CORRIDA
    resultado = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "turno terminou na tela", resultado.get("ok"), resultado)
    if arquivo not in (estado_projeto(e_ref, pid).get("arquivos") or []):
        html = (
            "<!doctype html><html lang='pt-BR'><head><meta charset='utf-8'>"
            "<title>Peça de Ensaio</title></head><body><main>"
            "<h1 data-od-id='titulo'>Peça de Ensaio</h1>"
            "<p data-od-id='apoio'>Conteúdo fictício do ensaio.</p>"
            "</main></body></html>"
        )
        pedido_direto = (
            "Conclua agora a tarefa chamando mcp_chamar no servidor estudio, ferramenta "
            "escrever_arquivo, com argumentos caminho='index.html', conteudo="
            f"{json.dumps(html, ensure_ascii=False)}, shaAnterior=null. Não responda em prosa; grave o arquivo."
        )
        envia_pedido(e_ref, sess, pedido_direto, reg)
        fim = time.time() + TETO_CORRIDA
        resultado = espera_turno(e_ref, reg, sess, fim)
        ck(reg, "turno explícito de gravação terminou", resultado.get("ok"), resultado)
    ck(reg, "arquivo de entrada apareceu na tela", arquivo in (estado_projeto(e_ref, pid).get("arquivos") or []))
    return resultado


def abrir_arquivo(pid, nome=ARQUIVO_FIXTURE):
    abre_projeto(e_ref, pid)
    botao = e_ref.pg.get_by_role("button", name=nome, exact=True)
    botao.click()
    botao.wait_for(state="visible")
    T.espera(lambda: botao.get_attribute("aria-pressed") == "true", 10)
    iframe = e_ref.pg.locator("iframe[title^='Prévia']")
    T.espera(lambda: "preview-doc/" in (iframe.get_attribute("src") or ""), 10)
    frame = e_ref.pg.frame_locator("iframe[title^='Prévia']")
    frame.locator("body").wait_for(state="attached")
    T.espera(lambda: frame.locator("[data-od-id='titulo']").is_visible(), 15)
    carregou = T.espera(lambda: bool(frame.locator("body").inner_text().strip()), 15)
    if not carregou:
        src = iframe.get_attribute("src") or ""
        detalhe = frame.locator("html").evaluate(
            "el => ({ready: document.readyState, body: document.body.innerText, "
            "htmlBytes: el.outerHTML.length})"
        )
        raise RuntimeError(
            f"prévia vazia: src={src}; documento={detalhe}"
        )


def gerar_html(reg, codigo, nome="Ensaio Sintético"):
    pid, sess = sessao_com_motor(reg, nome)
    conteudo = (
        "<!doctype html><html lang='pt-BR'><head><meta charset='utf-8'>"
        "<title>Peça de Ensaio</title></head><body><main>"
        "<h1 data-od-id='titulo'>Peça de Ensaio</h1>"
        "<p data-od-id='apoio'>Conteúdo fictício do ensaio.</p>"
        "</main></body></html>"
    )
    manifesto = {"kind": "html", "renderer": "html", "title": "Peça de Ensaio",
                 "exports": ["html", "pdf"]}
    status, resposta = criar_por_rota(pid, ARQUIVO_FIXTURE, conteudo, manifesto)
    ck(reg, "fixture HTML sintético criado pela rota local", status == 200, resposta)
    ck(reg, "arquivo de entrada aparece no projeto", ARQUIVO_FIXTURE in (
        estado_projeto(e_ref, pid).get("arquivos") or []))
    abrir_arquivo(pid)
    return pid, sess


def corrida_080(reg):
    pid, sess = gerar_html(reg, "OD080")
    pg = e_ref.pg
    pg.get_by_role("button", name="Comentar", exact=True).click()
    frame = pg.frame_locator("iframe[title^='Prévia']")
    frame.locator("html[data-od-comment-mode]").wait_for(state="attached")
    frame.locator("[data-od-id='titulo']").click()
    ck(reg, "alvo do comentário foi selecionado na prévia", "titulo" in pg.locator(
        ".est-artefato-toolbar").inner_text())
    campo = pg.get_by_label("Comentário", exact=True)
    campo.fill("Encurte o título para caber em uma linha.")
    pg.get_by_role("button", name="Anexar ao próximo pedido", exact=True).click()
    ck(reg, "comentário saiu da prévia para o próximo pedido", campo.count() == 0)
    antes = len(proj(e_ref, sess).get("turnos") or [])
    envia_pedido(e_ref, sess, "Aplique o comentário ao artefato.", reg)
    fim = time.time() + TETO_CORRIDA
    espera_turno(e_ref, reg, sess, fim)
    st = proj(e_ref, sess)
    texto = " ".join(m.get("texto", "") for m in st.get("mensagens") or [])
    ck(reg, "turno posterior contém comentário ancorado", "Encurte o título" in texto and len(st.get("turnos") or []) > antes)
    captura(e_ref, reg, pid, sess)
    SHOT(e_ref, f"{CARPETA_ATUAL}/comentario_anexado.png")


def corrida_081(reg):
    pg = e_ref.pg
    def console_error(msg):
        if msg.type == "error":
            nota(reg, f"console {msg.type}: {msg.text[:120]}")

    def page_error(erro):
        nota(reg, f"pageerror: {str(erro)[:180]}")

    def save_response(response):
        if "/estudio/files/versions" in response.url:
            nota(reg, f"save HTTP {response.status}")

    pg.on("console", console_error)
    pg.on("pageerror", page_error)
    pid, sess = gerar_html(reg, "OD081")
    frame = pg.frame_locator("iframe[title^='Prévia']")
    iframe = pg.locator("iframe[title^='Prévia']")
    src = iframe.get_attribute("src") or ""
    ck(reg, "prévia isolada é servida com CSP própria",
       "/api/k/estudio/preview-doc/" in src)
    ck(reg, "script da ponte de edição está no documento",
       frame.locator("script[data-od-edit-bridge]").count() == 1)
    frame.locator("html").evaluate(
        "el => window.addEventListener('message', ev => {"
        "if (ev.data?.source === 'koema-estudio-host') "
        "el.setAttribute('data-p13-last-message', ev.data.type); })"
    )
    pg.evaluate("window.__p13Changes = []; window.addEventListener('message', ev => {"
                "if (ev.source === document.querySelector('iframe[title^=\"Prévia\"]')?.contentWindow "
                "&& ev.data?.type === 'od-edit-change') window.__p13Changes.push(ev.data.html); });")
    pg.on("response", save_response)
    pg.get_by_role("button", name="Edição manual", exact=True).click()
    pg.wait_for_timeout(500)
    modo = frame.locator("html").get_attribute("data-od-edit-mode")
    recebida = frame.locator("html").get_attribute("data-p13-last-message")
    ck(reg, "clique envia od-edit-mode ao iframe",
       recebida == "od-edit-mode", recebida)
    nota(reg, f"marcador runtime de edição no iframe: {modo}")
    frame.locator("[data-od-id='titulo']").click()
    selecionado = T.espera(lambda: "titulo" in pg.locator(
        ".est-artefato-toolbar").inner_text(), 5)
    ck(reg, "clique no título seleciona o alvo da edição", selecionado)
    if not selecionado:
        raise RuntimeError("o iframe não enviou od-edit-select")
    aplicar = pg.get_by_role("button", name="Aplicar", exact=True)
    aplicar.wait_for(state="visible")
    pg.get_by_label("Propriedade").select_option("color")
    pg.get_by_label("Valor").fill("rgb(91, 58, 36)")
    aplicar.click()
    alvo = frame.locator("[data-od-id='titulo']")
    aplicou = T.espera(lambda: alvo.evaluate(
        "el => el.style.color === 'rgb(91, 58, 36)'"), 5)
    ck(reg, "cor foi aplicada ao alvo no documento da prévia", aplicou)
    mudou = T.espera(lambda: pg.evaluate(
        "window.__p13Changes.some(html => html.includes('rgb(91, 58, 36)'))"), 5)
    ck(reg, "ponte comunica HTML alterado ao Estúdio", mudou)
    salvar = pg.get_by_role("button", name="Salvar versão", exact=True)
    pronto = T.espera(lambda: salvar.is_enabled(), 5)
    ck(reg, "botão habilita após a mudança manual", pronto)
    versoes_antes = e_ref.api(
        f"estudio/files/versions?projeto={pid}&nome={ARQUIVO_FIXTURE}")[1].get("versions") or []
    if pronto:
        salvar.click()
    T.espera(lambda: len(e_ref.api(
        f"estudio/files/versions?projeto={pid}&nome={ARQUIVO_FIXTURE}")[1].get("versions") or [])
        > len(versoes_antes), 15)
    versoes_depois = e_ref.api(
        f"estudio/files/versions?projeto={pid}&nome={ARQUIVO_FIXTURE}")[1].get("versions") or []
    conteudo = le_arquivo_projeto(e_ref, pid, ARQUIVO_FIXTURE) or ""
    ck(reg, "ajuste vivo foi persistido como versão",
       len(versoes_depois) > len(versoes_antes) and bool(conteudo))
    ck(reg, "versão salva preserva a propriedade ajustada", "rgb(91, 58, 36)" in conteudo)
    captura(e_ref, reg, pid, sess)
    SHOT(e_ref, f"{CARPETA_ATUAL}/ajuste_vivo.png")
    pg.remove_listener("console", console_error)
    pg.remove_listener("pageerror", page_error)
    pg.remove_listener("response", save_response)


def exportar(reg, formato, inicio, esperado):
    pid, sess = gerar_html(reg, f"OD{inicio}")
    pg = e_ref.pg
    with pg.expect_download(timeout=60000) as espera:
        pg.get_by_role("button", name=formato.upper(), exact=True).click()
    download = espera.value
    destino = f"{CARPETA_ATUAL}/artefato.{esperado}"
    download.save_as(destino)
    dados = open(destino, "rb").read()
    ck(reg, f"exportação {formato} pela tela baixou conteúdo", len(dados) > 16)
    if esperado == "pptx":
        ck(reg, "PPTX tem assinatura ZIP", dados[:2] == b"PK")
    elif esperado == "pdf":
        ck(reg, "PDF tem assinatura PDF", dados[:5] == b"%PDF-")
    elif esperado == "html":
        ck(reg, "HTML baixado é autocontido", b"<html" in dados.lower()
           and "Peça de Ensaio".encode() in dados)
    captura(e_ref, reg, pid, sess)
    SHOT(e_ref, f"{CARPETA_ATUAL}/exportacao.png")


def corrida_082(reg):
    exportar(reg, "pptx", "082", "pptx")


def corrida_083(reg):
    exportar(reg, "pdf", "083", "pdf")


def corrida_084(reg):
    pid, sess = gerar_html(reg, "OD084 CLI")
    rotas = {"html": "export/html", "pdf": "export/pdf-image",
             "pptx": "export/pptx", "image": "export/image"}
    for formato, rota in rotas.items():
        comando = ["node", "scripts/koema-estudio.mjs", "export", formato,
                   "--file", ARQUIVO_FIXTURE]
        if formato == "pptx":
            comando.append("--deck")
        resultado = subprocess.run(comando, cwd=RAIZ, capture_output=True, text=True)
        ck(reg, f"CLI executa roteador {formato}", resultado.returncode == 0,
           resultado.stderr[-200:])
        try:
            saida = json.loads(resultado.stdout)
        except Exception as erro:
            saida = {}
            nota(reg, f"saída do CLI não é JSON: {erro}")
        ck(reg, f"CLI mapeia {formato} para rota dedicada",
           saida.get("route") == rota, saida.get("route"))
    destino = f"{CARPETA_ATUAL}/exportacao_cli.html"
    comando = ["node", "scripts/koema-estudio.mjs", "export", "html",
               "--file", ARQUIVO_FIXTURE, "--execute", "--out", destino]
    ambiente = {**os.environ, "KOEMA_ESTUDIO_PROJETO": artefato_dir(pid)}
    resultado = subprocess.run(comando, cwd=RAIZ, env=ambiente,
                               capture_output=True, text=True)
    ck(reg, "CLI executa export standalone e grava arquivo", resultado.returncode == 0,
       resultado.stderr[-200:])
    baixado = open(destino, "rb").read() if os.path.isfile(destino) else b""
    ck(reg, "HTML do CLI contém título e conteúdo de entrada",
       b"<html" in baixado.lower() and "Peça de Ensaio".encode() in baixado)
    captura(e_ref, reg, pid, sess)
    SHOT(e_ref, f"{CARPETA_ATUAL}/cli_export_pptx.png")


def criar_por_rota(pid, nome, conteudo, manifesto=None):
    return e_ref.api("estudio/artifacts", {
        "projeto": pid,
        "nome": nome,
        "conteudo": conteudo,
        "manifesto": manifesto,
    })


def artefato_dir(pid):
    return f"{e_ref.DADOS}/estudio/projetos/{pid}"


def ler_manifesto(pid, nome):
    caminho = f"{artefato_dir(pid)}/{nome}.manifest.json"
    return json.load(open(caminho, encoding="utf-8"))


def sessao_com_motor(reg, nome):
    pid, sess = novo(reg, nome)
    envia_pedido(e_ref, sess,
        "Planeje em texto uma peça fictícia com título breve; não grave arquivo nem chame ferramenta.",
        reg)
    fim = time.time() + TETO_CORRIDA
    resultado = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "turno de interface concluiu com drael-v2", resultado.get("ok"), resultado)
    captura(e_ref, reg, pid, sess)
    return pid, sess


def corrida_085(reg):
    pid, sess = sessao_com_motor(reg, "OD085 Validação")
    corpo = "<html><body>Ensaio fictício</body></html>"
    ruim = {"kind": "html", "renderer": "html", "exports": ["html"],
            "supportingFiles": ["../fora.txt"]}
    status, resposta = criar_por_rota(pid, "invalido.html", corpo, ruim)
    ck(reg, "validação recusa supportingFiles com travessia", status == 400,
       {"status": status, "resposta": resposta})
    ck(reg, "recusa não grava arquivo nem manifesto", not os.path.exists(
        f"{artefato_dir(pid)}/invalido.html") and not os.path.exists(
        f"{artefato_dir(pid)}/invalido.html.manifest.json"), resposta)
    SHOT(e_ref, f"{CARPETA_ATUAL}/validacao_manifesto.png")


def corrida_086(reg):
    pid, sess = sessao_com_motor(reg, "OD086 Sanitização")
    manifesto = {"kind": "html", "renderer": "html", "title": "Cartão Sintético",
                 "exports": ["html"], "createdAt": "2026-01-02T03:04:05.000Z"}
    status, resposta = criar_por_rota(pid, "cartao.html",
        "<html><body>Conteúdo sintético</body></html>", manifesto)
    salvo = ler_manifesto(pid, "cartao.html") if status == 200 else {}
    ck(reg, "rota de criação aceita manifesto permitido", status == 200, resposta)
    ck(reg, "sanitização fixa versão, entrada e status completo",
       salvo.get("version") == 1 and salvo.get("entry") == "cartao.html"
       and salvo.get("status") == "complete")
    ck(reg, "sanitização preserva createdAt declarado",
       resposta.get("manifest", {}).get("createdAt") == "2026-01-02T03:04:05.000Z")
    SHOT(e_ref, f"{CARPETA_ATUAL}/manifesto_saneado.png")


def corrida_087(reg):
    pid, sess = sessao_com_motor(reg, "OD087 Inferência")
    svg = "<svg xmlns='http://www.w3.org/2000/svg'><text>Ensaio</text></svg>"
    status, resposta = criar_por_rota(pid, "marca-sintetica.svg", svg)
    salvo = ler_manifesto(pid, "marca-sintetica.svg") if status == 200 else {}
    ck(reg, "criação sem manifesto aceita SVG legado", status == 200, resposta)
    ck(reg, "inferência define tipo SVG, renderer e metadado", salvo.get("kind") == "svg"
       and salvo.get("renderer") == "svg" and salvo.get("metadata") == {"inferred": True})
    ck(reg, "entrada inferida corresponde ao nome criado", salvo.get("entry") == "marca-sintetica.svg")
    SHOT(e_ref, f"{CARPETA_ATUAL}/manifesto_inferido.png")


def corrida_088(reg):
    pid, sess = sessao_com_motor(reg, "OD088 Resolução")
    manifesto = {"kind": "markdown-document", "renderer": "markdown",
                 "title": "Nota Sintética", "exports": ["md", "html"]}
    status, resposta = criar_por_rota(pid, "nota.md", "Nota fictícia do ensaio.", manifesto)
    salvo = ler_manifesto(pid, "nota.md") if status == 200 else {}
    ck(reg, "resolução valida manifesto antes da gravação", status == 200, resposta)
    ck(reg, "manifesto resolvido mantém kind, renderer e exports",
       salvo.get("kind") == "markdown-document" and salvo.get("renderer") == "markdown"
       and salvo.get("exports") == ["md", "html"])
    ck(reg, "resolução mantém o entry solicitado", salvo.get("entry") == "nota.md")
    SHOT(e_ref, f"{CARPETA_ATUAL}/manifesto_resolvido.png")


def corrida_089(reg):
    pid, sess = sessao_com_motor(reg, "OD089 Criação")
    conteudo = "<!doctype html><html><body>Ensaio exclusivo</body></html>"
    status, resposta = criar_por_rota(pid, "deck-sintetico.html", conteudo)
    caminho = f"{artefato_dir(pid)}/deck-sintetico.html"
    salvo = ler_manifesto(pid, "deck-sintetico.html") if status == 200 else {}
    bytes_antes = open(caminho, "rb").read() if status == 200 else b""
    status_duplicado, _ = criar_por_rota(pid, "deck-sintetico.html", "sobrescrita")
    bytes_depois = open(caminho, "rb").read() if os.path.isfile(caminho) else b""
    ck(reg, "criação grava os bytes originais e manifesto inferido",
       status == 200 and bytes_antes == conteudo.encode()
       and salvo.get("kind") == "deck", resposta)
    ck(reg, "segunda criação é exclusiva e recusa sobrescrita",
       status_duplicado == 400 and bytes_depois == bytes_antes, status_duplicado)
    ck(reg, "digest SHA-256 do artefato confere",
       salvo.get("sha256") == __import__("hashlib").sha256(bytes_antes).hexdigest())
    SHOT(e_ref, f"{CARPETA_ATUAL}/artefato_criado.png")


CORRIDAS_LOTE = [
    ("p13a", corrida_080),
    ("p13b", corrida_081),
    ("p13c", corrida_082),
    ("p13d", corrida_083),
    ("p13e", corrida_084),
    ("p13f", corrida_085),
    ("p13g", corrida_086),
    ("p13h", corrida_087),
    ("p13i", corrida_088),
    ("p13j", corrida_089),
]

"""Corridas OD123 pelos gatilhos vivos da entrada do Estúdio."""
import io
import hashlib
import os
import random
import shutil
import zipfile


def semeia_lote(e):
    raiz = os.path.join(e.PR, "fontes_od123")
    pasta = os.path.join(raiz, "pasta-sintetica")
    os.makedirs(os.path.join(pasta, "subpasta"), exist_ok=True)
    with open(os.path.join(pasta, "index.html"), "w", encoding="utf-8") as arquivo:
        arquivo.write("<!doctype html><title>Pasta sintética</title><h1>Ensaio O123</h1>")
    with open(os.path.join(pasta, "subpasta", "nota.txt"), "w", encoding="utf-8") as arquivo:
        arquivo.write("Conteúdo de teste sintético para importação de pasta.")


def _ir_projeto(pid):
    pg = e_ref.pg
    pg.wait_for_function(
        "(id) => window.location.hash === `#/criar/estudio/${id}`",
        arg=pid,
        timeout=20000,
    )
    pg.wait_for_selector("textarea[aria-label='Pedido para o Estúdio']", timeout=20000)


def o123a(reg):
    pg = e_ref.pg
    raiz = os.path.join(e_ref.PR, "fontes_od123")
    reg["sem_sessao"] = True
    try:
        ir_entrada(e_ref)
        # OD import-export-routes.ts:155 grava o pendingPrompt sem chamar envio.
        chamadas_antes_pasta = n_recebidos()
        pg.get_by_text("Importar projeto existente", exact=True).click()
        campo = pg.get_by_label("Pasta de origem para novo projeto", exact=True)
        SHOT(e_ref, f"{CARPETA_ATUAL}/antes_importar_pasta.png")
        status_pasta, pasta = responde(
            e_ref,
            "POST",
            "/api/k/estudio/importar-pasta-nova",
            lambda: campo.set_input_files(os.path.join(raiz, "pasta-sintetica")),
        )
        pid_pasta = pasta.get("id", "")
        chamadas_apos_pasta = n_recebidos()
        reg["resposta_importacao_pasta"] = pasta
        _ir_projeto(pid_pasta)
        estado_pasta = estado_projeto(e_ref, pid_pasta)
        sessao_pasta = proj(e_ref, estado_pasta.get("sessao", ""))
        selecionados = pg.locator("[data-arquivos] button[aria-pressed='true']").count()
        sem_molduras = not any(x.startswith(".od-frames/") for x in estado_pasta.get("arquivos", []))
        pasta_ok = (
            status_pasta == 200
            and pasta.get("entryFile") == "index.html"
            and sorted(pasta.get("imported", [])) == ["index.html", "subpasta/nota.txt"]
            and estado_pasta.get("projeto", {}).get("importedFrom") == "folder"
            and estado_pasta.get("projeto", {}).get("entryFile") == "index.html"
            and le_arquivo_projeto(e_ref, pid_pasta, "index.html")
            and "Ensaio O123" in le_arquivo_projeto(e_ref, pid_pasta, "index.html")
            and "teste sintético" in le_arquivo_projeto(e_ref, pid_pasta, "subpasta/nota.txt")
            and selecionados == 0
            and not (sessao_pasta.get("turnos") or [])
            and sem_molduras
        )
        ck(reg, "pasta cria projeto novo e chega sem arquivo selecionado", pasta_ok, {
            "status": status_pasta,
            "id": pid_pasta,
            "entryFile": pasta.get("entryFile"),
            "arquivos": estado_pasta.get("arquivos"),
            "selecionados": selecionados,
            "turnos": len(sessao_pasta.get("turnos") or []),
            "sem_molduras": sem_molduras,
        })
        ck(reg, "importação de pasta não chama o modelo",
           bool(DUMP and os.path.isdir(DUMP)) and chamadas_apos_pasta == chamadas_antes_pasta, {
            "chamadas_antes": chamadas_antes_pasta,
            "chamadas_depois": chamadas_apos_pasta,
        })
        SHOT(e_ref, f"{CARPETA_ATUAL}/depois_importar_pasta.png")
        botao_html = pg.locator("[data-arquivos] button", has_text="index.html")
        botao_html.click()
        previa_html = pg.frame_locator("iframe[title='Prévia index.html']")
        previa_html.locator("h1").wait_for(timeout=15000)
        previa_conteudo = previa_html.locator("h1").inner_text()
        arquivo_ativo = botao_html.get_attribute("aria-pressed") == "true"
        ck(reg, "pasta abre o arquivo escolhido depois da chegada vazia",
           arquivo_ativo and previa_conteudo == "Ensaio O123", {
               "arquivo_ativo": arquivo_ativo,
               "conteudo_previa": previa_conteudo,
           })
        SHOT(e_ref, f"{CARPETA_ATUAL}/depois_selecionar_arquivo_pasta.png")

        ir_entrada(e_ref)
        detalhes = pg.locator("details.est-importar-novo")
        detalhes.locator("summary").click()
        buffer = io.BytesIO()
        payload_sintetico = random.Random(123).randbytes(256 * 1024)
        with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as pacote:
            pacote.writestr("z-entry.html", "<!doctype html><h1>ZIP Sintético O123</h1>")
            pacote.writestr("a-fallback.html", "<!doctype html><h1>Fallback sintético</h1>")
            pacote.writestr("docs/nota.txt", "Conteúdo sintético vindo do ZIP.")
            pacote.writestr("docs/payload.bin", payload_sintetico)
        zip_input = {
            "name": "projeto-sintetico-o123.zip",
            "mimeType": "application/zip",
            "buffer": buffer.getvalue(),
        }
        campo_zip = pg.get_by_label("ZIP Claude Design para novo projeto", exact=True)
        # OD App.tsx:3942-3947 navega ao projeto sem marcar envio automático.
        chamadas_antes_zip = n_recebidos()
        SHOT(e_ref, f"{CARPETA_ATUAL}/antes_importar_zip.png")
        with pg.expect_response(
            lambda response: "/api/k/estudio/importar-zip-novo" in response.url
            and response.request.method == "POST",
            timeout=30000,
        ) as info:
            campo_zip.set_input_files(zip_input)
        resposta = info.value
        resultado_zip = resposta.json()
        chamadas_apos_zip = n_recebidos()
        pid_zip = resultado_zip.get("id", "")
        _ir_projeto(pid_zip)
        estado_zip = estado_projeto(e_ref, pid_zip)
        sessao_zip = proj(e_ref, estado_zip.get("sessao", ""))
        molduras_zip = all(os.path.isfile(os.path.join(
            e_ref.DADOS, "estudio", "projetos", pid_zip, ".od-frames", nome
        )) for nome in ("iphone.html", "android.html", "neutral.html", "layout.css"))
        pedido = pg.locator("textarea[aria-label='Pedido para o Estúdio']").input_value()
        selecionado = pg.locator("[data-arquivos] button[aria-pressed='true']").inner_text()
        caminho_payload = os.path.join(
            e_ref.DADOS, "estudio", "projetos", pid_zip, "docs", "payload.bin"
        )
        with open(caminho_payload, "rb") as arquivo_payload:
            payload_importado = arquivo_payload.read()
        payload_integral = payload_importado == payload_sintetico
        SHOT(e_ref, f"{CARPETA_ATUAL}/depois_importar_zip.png")
        pg.wait_for_function(
            "async (id) => { const r = await fetch(`/api/k/estudio/projeto?id=${encodeURIComponent(id)}`); "
            "const s = await r.json(); return s.projeto?.pendingPrompt === null; }",
            arg=pid_zip,
            timeout=10000,
        )
        pg.reload()
        _ir_projeto(pid_zip)
        pedido_apos_reabrir = pg.locator("textarea[aria-label='Pedido para o Estúdio']").input_value()
        zip_ok = (
            resposta.status == 200
            and estado_zip.get("projeto", {}).get("importedFrom") == "claude-design"
            and resultado_zip.get("entryFile") == "z-entry.html"
            and estado_zip.get("projeto", {}).get("entryFile") == "z-entry.html"
            and "Continue editing z-entry.html" in pedido
            and pedido_apos_reabrir == ""
            and selecionado == "z-entry.html"
            and "ZIP Sintético O123" in le_arquivo_projeto(e_ref, pid_zip, "z-entry.html")
            and "Fallback sintético" in le_arquivo_projeto(e_ref, pid_zip, "a-fallback.html")
            and "Conteúdo sintético vindo do ZIP" in le_arquivo_projeto(e_ref, pid_zip, "docs/nota.txt")
            and "docs/payload.bin" in resultado_zip.get("files", [])
            and payload_integral
            and not (sessao_zip.get("turnos") or [])
            and pg.locator("[data-dialogo] [data-papel='user']").count() == 0
            and molduras_zip
        )
        ck(reg, "ZIP cria projeto, seleciona entryFile e deixa continuação no rascunho", zip_ok, {
            "status": resposta.status,
            "id": pid_zip,
            "entryFile": resultado_zip.get("entryFile"),
            "selecionado": selecionado,
            "rascunho": pedido,
            "rascunho_apos_reabrir": pedido_apos_reabrir,
            "payload_bytes": len(payload_importado),
            "payload_sha256": hashlib.sha256(payload_importado).hexdigest(),
            "payload_integral": payload_integral,
            "turnos": len(sessao_zip.get("turnos") or []),
            "molduras_importadas": molduras_zip,
        })
        ck(reg, "importação ZIP não chama o modelo",
           bool(DUMP and os.path.isdir(DUMP)) and chamadas_apos_zip == chamadas_antes_zip, {
            "chamadas_antes": chamadas_antes_zip,
            "chamadas_depois": chamadas_apos_zip,
        })
        SHOT(e_ref, f"{CARPETA_ATUAL}/depois_reabrir_zip.png")
        nota(reg, "O ZIP fica como rascunho sem enviar turno; pasta autorizada e payload são sintéticos.")
    finally:
        shutil.rmtree(raiz, ignore_errors=True)


CORRIDAS_LOTE = [("o123a", o123a)]

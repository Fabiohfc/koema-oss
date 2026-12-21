"""Corridas nativas do lote P18 no navegador e no motor real."""
import json
import os
import time
import zipfile


def produz(reg, titulo):
    fim = time.time() + TETO_CORRIDA
    pid, sess = cria_projeto(e_ref, reg, titulo, "prototype")
    prompt = (
        "Crie diretamente uma página HTML completa e responsiva para uma cafeteria fictícia. "
        "Grave index.html com h1 data-od-id=\"titulo-p18\" e um link a data-od-id=\"menu-p18\" "
        "com href #menu. Use texto sintético em português, sem nomes reais, sem frameworks. "
        "Escreva os arquivos pela ferramenta aprovada do Estúdio e não pergunte."
    )
    envia_pedido(e_ref, sess, prompt, reg)
    turno = espera_turno(e_ref, reg, sess, fim, "produção")
    ck(reg, "produção real terminou dentro do teto", turno["ok"], turno)
    pending = estado_projeto(e_ref, pid).get("perguntas")
    if pending and formularios_visiveis(e_ref):
        formulario = responde_formulario(e_ref, reg)
        ck(reg, "formulário OD real respondido pela tela", formulario["enviado"])
        turno = espera_turno(e_ref, reg, sess, fim, "respostas")
        ck(reg, "respostas concluíram turno real", turno["ok"], turno)
    if not os.path.exists(f"{e_ref.DADOS}/estudio/projetos/{pid}/index.html"):
        envia_pedido(e_ref, sess, "Produza agora index.html completo com os alvos HTML pedidos.", reg)
        turno = espera_turno(e_ref, reg, sess, fim, "arquivo-final")
        ck(reg, "pedido de produção final terminou", turno["ok"], turno)
    html = le_arquivo_projeto(e_ref, pid, "index.html") or ""
    ck(reg, "motor real gravou index.html com os alvos pedidos",
       "titulo-p18" in html and "menu-p18" in html, len(html))
    try:
        abre_projeto(e_ref, pid)
        e_ref.pg.locator("iframe[title='Prévia index.html']").wait_for(timeout=15000)
    except Exception:
        pass
    return pid, sess, html


def screenshot(reg, nome):
    SHOT(e_ref, f"{CARPETA_ATUAL}/{nome}.png")


def corrida_125(reg):
    pid, sess, _html = produz(reg, "Projeto sintético · manifesto")
    root = f"{e_ref.DADOS}/estudio/projetos/{pid}"
    sidecar = {
        "kind": "html", "title": "Peça sintética P18", "entry": "index.html",
        "primary": "index.html", "renderer": "html", "status": "complete",
        "exports": ["html", "zip"], "supportingFiles": ["styles.css"],
    }
    with open(f"{root}/index.html.manifest.json", "w", encoding="utf-8") as file:
        json.dump(sidecar, file)
    with open(f"{root}/styles.css", "w", encoding="utf-8") as file:
        file.write("body { color: #253b31; }\n")
    abre_projeto(e_ref, pid)
    e_ref.pg.get_by_role("button", name="Manifesto de exportação").click()
    manifesto = e_ref.pg.locator("[data-export-manifest] pre")
    manifesto.wait_for(state="visible", timeout=15000)
    texto = manifesto.inner_text()
    parsed = json.loads(texto)
    ck(reg, "OD125 pela tela: entry e supporting refletem sidecar validado",
       parsed.get("entryFile") == "index.html"
       and next(f for f in parsed["files"] if f["name"] == "styles.css")["role"] == "supporting")
    ck(reg, "OD125: sidecar não aparece entre os arquivos exportados",
       all(not item["name"].endswith(".manifest.json") for item in parsed["files"]))
    screenshot(reg, "od125_manifesto_tela")
    captura(e_ref, reg, pid, sess)


def corrida_126(reg):
    pid, sess, _html = produz(reg, "Projeto sintético · documento")
    root = f"{e_ref.DADOS}/estudio/projetos/{pid}"
    office = f"{root}/nota-sintetica.docx"
    with zipfile.ZipFile(office, "w", compression=zipfile.ZIP_DEFLATED) as docx:
        docx.writestr(
            "word/document.xml",
            "<w:document><w:p><w:r><w:t>Relatório sintético P18</w:t></w:r></w:p>"
            "<w:p><w:r><w:t>Leitura do arquivo pela prévia do Estúdio</w:t></w:r></w:p>"
            "</w:document>",
        )
    try:
        abre_projeto(e_ref, pid)
        arquivo = e_ref.pg.locator("[data-arquivos]").get_by_role(
            "button", name="nota-sintetica.docx", exact=True,
        )
        arquivo.click()
        preview = e_ref.pg.locator("[data-document-preview]")
        preview.wait_for(state="visible", timeout=15000)
        T.espera(lambda: "Relatório sintético P18" in preview.inner_text(), 15)
        texto = preview.inner_text()
        ck(reg, "OD126 pela tela: DOCX mostra título e parágrafos extraídos",
           "nota-sintetica.docx" in texto and "Relatório sintético P18" in texto
           and "Leitura do arquivo pela prévia do Estúdio" in texto, texto[:240])
        screenshot(reg, "od126_docx_tela")
        captura(e_ref, reg, pid, sess)
    finally:
        if os.path.exists(office):
            os.unlink(office)


def artefato_na_tela(reg, titulo):
    pid, sess, _html = produz(reg, titulo)
    abre_projeto(e_ref, pid)
    frame = e_ref.pg.frame_locator("iframe[title='Prévia index.html']")
    frame.locator("h1").wait_for(state="visible", timeout=15000)
    return pid, sess, frame


def edicao_manual(frame):
    e_ref.pg.get_by_role("button", name="Edição manual", exact=True).click()
    alvo = frame.locator("h1[data-od-id='titulo-p18']")
    alvo.wait_for(state="visible", timeout=10000)
    alvo.click()
    return alvo


def corrida_127(reg):
    pid, sess, _html = produz(reg, "Projeto sintético · srcdoc")
    abre_projeto(e_ref, pid)
    iframe = e_ref.pg.locator("iframe[title='Prévia index.html']")
    iframe.wait_for(state="visible", timeout=15000)
    srcdoc = iframe.get_attribute("srcdoc") or ""
    sandbox = iframe.get_attribute("sandbox") or ""
    ck(reg, "OD127 pela tela: srcDoc fixa base de assets e origem isolada",
       "data-koema-preview-base" in srcdoc and "data-od-edit-bridge" in srcdoc
       and sandbox == "allow-scripts")
    screenshot(reg, "od127_srcdoc_tela")
    captura(e_ref, reg, pid, sess)


def corrida_128(reg):
    pid, sess, frame = artefato_na_tela(reg, "Projeto sintético · edição manual")
    alvo = edicao_manual(frame)
    contenteditable = alvo.get_attribute("contenteditable")
    alvo.fill("Título manual sintético P18")
    e_ref.pg.get_by_role("button", name="Salvar versão", exact=True).click()
    T.espera(lambda: "Título manual sintético P18" in (le_principal(e_ref, pid) or ""), 15)
    ck(reg, "OD128 pela tela: seleção entrou em edição inline e salvou a versão",
       contenteditable == "plaintext-only"
       and "Título manual sintético P18" in (le_principal(e_ref, pid) or ""))
    screenshot(reg, "od128_edicao_manual_tela")
    captura(e_ref, reg, pid, sess)


def corrida_129(reg):
    pid, sess, frame = artefato_na_tela(reg, "Projeto sintético · id estável")
    alvo = edicao_manual(frame)
    painel = e_ref.pg.locator("[aria-label='Painel de inspeção']")
    T.espera(lambda: "titulo-p18" in painel.inner_text(), 10)
    ck(reg, "OD129 pela tela: id declarado acompanha seleção do elemento",
       alvo.get_attribute("data-od-id") == "titulo-p18"
       and "titulo-p18" in painel.inner_text())
    screenshot(reg, "od129_id_estavel_tela")
    captura(e_ref, reg, pid, sess)


def corrida_130(reg):
    pid, sess, frame = artefato_na_tela(reg, "Projeto sintético · tipo manual")
    edicao_manual(frame)
    link = frame.locator("a[data-od-id='menu-p18']")
    link.wait_for(state="visible", timeout=10000)
    link.click()
    painel = e_ref.pg.locator("[aria-label='Painel de inspeção']")
    ck(reg, "OD130 pela tela: âncora selecionada é classificada como link",
       "a · link" in painel.inner_text(), painel.inner_text()[:180])
    screenshot(reg, "od130_tipo_manual_tela")
    captura(e_ref, reg, pid, sess)


def corrida_131(reg):
    pid, sess, frame = artefato_na_tela(reg, "Projeto sintético · guarda de teclado")
    alvo = edicao_manual(frame)
    alvo.evaluate("""el => {
      window.__p18KeyHits = 0;
      window.addEventListener('keydown', () => { window.__p18KeyHits += 1; });
      window.dispatchEvent(new KeyboardEvent('keydown', {
        key: 's', ctrlKey: true, bubbles: true, cancelable: true,
      }));
    }""")
    hits = alvo.evaluate("() => window.__p18KeyHits")
    ck(reg, "OD131 pela tela: guarda suprime keydown enquanto edição inline está ativa",
       hits == 0, hits)
    screenshot(reg, "od131_guarda_teclado_tela")
    captura(e_ref, reg, pid, sess)


def corrida_132(reg):
    pid, sess, frame = artefato_na_tela(reg, "Projeto sintético · comentário")
    e_ref.pg.get_by_role("button", name="Comentar", exact=True).click()
    frame.locator("h1[data-od-id='titulo-p18']").click()
    campo = e_ref.pg.locator("[aria-label='Painel de inspeção'] textarea")
    campo.fill("Ajuste sintético: destaque o título com contraste maior.")
    e_ref.pg.get_by_role("button", name="Anexar ao próximo pedido", exact=True).click()
    screenshot(reg, "od132_comentario_anexado_tela")
    texto = "Aplique o comentário ancorado ao título e mantenha o restante da página."
    envia_pedido(e_ref, sess, texto, reg)
    resultado = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA, "pedido-com-anexo")
    ck(reg, "OD132 comentário da tela atravessou o próximo pedido ao motor real",
       resultado["ok"] and "<attached-preview-comments>" in texto_da_sessao(e_ref, sess)
       and "Ajuste sintético: destaque o título" in texto_da_sessao(e_ref, sess))
    ck(reg, "OD132 bridge identificou o alvo ancorado pelo id estável",
       "titulo-p18" in texto_da_sessao(e_ref, sess))
    captura(e_ref, reg, pid, sess)


def texto_da_sessao(e, sess):
    return "\n".join(m.get("texto", "") for m in (proj(e, sess).get("mensagens") or []))


CORRIDAS_LOTE = [
    ("p18a", corrida_125),
    ("p18b", corrida_126),
    ("p18c", corrida_127),
    ("p18d", corrida_128),
    ("p18e", corrida_129),
    ("p18f", corrida_130),
    ("p18g", corrida_131),
    ("p18h", corrida_132),
]

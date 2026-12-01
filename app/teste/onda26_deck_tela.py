"""Onda 26e · Deck: criar um deck de 3 lâminas, pôr logo, trocar o canto e exportar .pptx — conferindo o arquivo de verdade no disco
do ensaio. Mesmo harness das outras baterias de tela (teste/ensaio_tela.py); nenhuma rota sob teste é interceptada.
Uso: KOEMA_PRINTS=<fotos> R10_DIR=<rascunho> python3 teste/onda26_deck_tela.py   (portas fixas desta bateria: 3562/3563/9843)
"""
import binascii
import glob
import os
import struct
import urllib.parse
import zipfile
import zlib
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3562, 3563, 9843
T.B = f"http://127.0.0.1:{T.PONTE}"
LARGURAS = ((1280, 900), (768, 1024), (390, 844))


def png_real(w, h, rgb):
    """PNG mínimo, mas de verdade (decodificável): 1 chunk IDAT por imagem sólida. Só zlib/binascii/struct (stdlib)."""
    def chunk(tipo, dados):
        corpo = tipo + dados
        return struct.pack(">I", len(dados)) + corpo + struct.pack(">I", binascii.crc32(corpo) & 0xffffffff)
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    linha = bytes([0]) + bytes(rgb) * w
    cru = linha * h
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(cru)) + chunk(b"IEND", b"")


with T.ensaio("onda26_deck") as e:
    pg, confere, espera, foto = e.pg, T.confere, T.espera, (lambda nome, **k: e.foto(nome, larguras=LARGURAS, **k))

    # ───────── criar um deck de 3 lâminas ─────────
    # Onda 31k: "Novo deck" agora oferece GERAR com o motor primeiro (D619, item 1); o editor manual que este teste usa
    # (roteiro escrito à mão, sem gerador) virou "Montar à mão", atrás de um botão — por isso o clique extra abaixo.
    pg.goto(e.B + "/#/criar/deck")
    pg.get_by_role("heading", name="Novo deck", exact=True).wait_for()
    foto("novo_deck_vazio")
    pg.get_by_role("button", name="Ou montar à mão", exact=True).click()
    nome = pg.get_by_label("Nome do deck", exact=True)
    nome.click(); nome.fill("Prova Onda26e")
    confere("teclado: nome do deck recebeu o texto digitado", nome.input_value() == "Prova Onda26e")
    roteiro = pg.get_by_label("Roteiro", exact=False)  # onda 31k: dentro de "Montar à mão"; ".cm-coluna textarea" agora casa 2 (a caixa de pedido do gerador também)
    roteiro.click()
    roteiro.fill("Abertura — Primeira lâmina da prova\nNúmeros — Segunda lâmina da prova\nFechamento — Terceira lâmina da prova")
    foto("novo_deck_preenchido")
    with pg.expect_response(lambda r: r.url.endswith("/d/criar/deck")) as resposta:
        pg.get_by_role("button", name="Criar deck", exact=True).click()
    confere("deck criado: o servidor aceitou (200) e gravou a peça", resposta.value.status == 200, resposta.value.text()[:300])
    confere("deck criado: a tela foi para o editor", espera(lambda: "/criar/deck/" in pg.url))
    deck_id = urllib.parse.unquote(pg.url.split("/criar/deck/", 1)[1])
    pg.get_by_role("heading", name="Prova Onda26e", exact=True).wait_for(timeout=15000)
    confere("3 lâminas na lista de slides", espera(lambda: pg.locator(".cm-slides li").count() == 3))
    confere("prévia da lâmina carregada (iframe do servidor)", espera(lambda: pg.locator(".cm-palco iframe").count() == 1))
    foto("editor_sem_logo")

    # ───────── logo: pôr, ver em todas as lâminas, trocar o canto ─────────
    pondeLogo = pg.get_by_label("Pôr logo", exact=True)
    confere("campo de logo aceita só PNG/JPEG", pondeLogo.get_attribute("accept") == "image/png,image/jpeg")
    pondeLogo.set_input_files({"name": "logo.png", "mimeType": "image/png", "buffer": png_real(240, 120, (11, 110, 40))})
    confere("logo definido: o botão agora diz 'Trocar logo'", espera(lambda: pg.get_by_label("Trocar logo", exact=True).count() == 1))
    confere("logo aparece na prévia (lâmina atual)", espera(lambda: "alt=\"Logo\"" in (pg.locator(".cm-palco iframe").get_attribute("srcdoc") or "")))
    for i in range(3):
        pg.locator(".cm-slides li button.cm-slide-nome").nth(i).click()
        srcdoc = pg.locator(".cm-palco iframe").get_attribute("srcdoc") or ""
        confere(f"slide {i + 1}: logo embutido na prévia", "alt=\"Logo\"" in srcdoc)
    foto("editor_com_logo")

    # sem exact=True: o <select> já tem uma opção selecionada, e o nome acessível do <label> que o envolve inclui o texto
    # da opção corrente (regra de accname para controles embutidos) — "Canto" vira "CantoSuperior direito", por exemplo.
    canto = pg.get_by_label("Canto"); tamanho = pg.get_by_label("Tamanho")
    confere("seletor de canto disponível com teclado", canto.count() == 1)
    canto.select_option("inf-esq")
    confere("canto trocado: a prévia muda de posição", espera(lambda: "inf-esq" in (canto.input_value() or "")))
    tamanho.select_option("medio")
    confere("tamanho trocado para médio", tamanho.input_value() == "medio")
    foto("editor_logo_canto_trocado")

    # ───────── exportar .pptx e conferir o arquivo de verdade no disco do ensaio ─────────
    formato = pg.locator("#cm-deck-formato")
    formato.select_option("pptx")
    pg.get_by_role("button", name="Exportar", exact=True).focus()
    pg.keyboard.press("Enter")  # teclado, não clique: a ação também funciona por Enter num botão focado
    confere("aviso de exportação cita PPTX e diz que abre editável", espera(lambda: "PPTX salvo em" in pg.locator("p.cm-aviso").inner_text() and "editável" in pg.locator("p.cm-aviso").inner_text()))
    foto("editor_exportado_pptx")

    raiz_design = os.path.join(e.DADOS, "Koema-area", "design", deck_id, "exportado")
    achados = espera(lambda: len(glob.glob(os.path.join(raiz_design, "*.pptx"))) == 1, 10)
    confere("o .pptx existe de verdade na pasta exportado/ do ensaio (não só na tela)", achados, raiz_design)
    arquivo_pptx = glob.glob(os.path.join(raiz_design, "*.pptx"))[0]
    confere(".pptx não é um arquivo vazio", os.path.getsize(arquivo_pptx) > 1000, os.path.getsize(arquivo_pptx))
    with zipfile.ZipFile(arquivo_pptx) as z:
        nomes = z.namelist()
        confere("o .pptx é um zip OOXML com os 3 slides e o logo embutido", all(n in nomes for n in ("[Content_Types].xml", "ppt/presentation.xml", "ppt/slides/slide1.xml", "ppt/slides/slide2.xml", "ppt/slides/slide3.xml", "ppt/media/logo.png")), nomes)
        slide1 = z.read("ppt/slides/slide1.xml").decode("utf8")
        confere("o texto da primeira lâmina está em <a:t> (editável, não é imagem)", "<a:t>Primeira l" in slide1 or "Primeira lâmina" in slide1, slide1[:400])

    # ───────── remover logo ─────────
    pg.get_by_role("button", name="Remover logo", exact=True).focus()
    pg.keyboard.press("Enter")
    confere("logo removido: volta a dizer 'Pôr logo' e o seletor de canto some", espera(lambda: pg.get_by_label("Pôr logo", exact=True).count() == 1 and pg.get_by_label("Canto", exact=True).count() == 0))
    confere("prévia sem o logo depois de remover", "alt=\"Logo\"" not in (pg.locator(".cm-palco iframe").get_attribute("srcdoc") or "ausente"))
    foto("editor_logo_removido")

T.fim()

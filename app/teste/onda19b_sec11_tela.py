"""Onda 19b · seção 11 "Terminal, arquivos e código" na tela, no ensaio padrão (dados sintéticos, motor de mentira, tmux próprio).
Todo campo é preenchido com TECLADO DE VERDADE (pg.keyboard.type / press), nunca com valor posto por programa.
Cada tela mudada sai em 390, 768 e 1280, claro e escuro. Uso:
  R10_DIR=<rascunho> R10_TMUX_DIR=<pasta curta> KOEMA_PRINTS=<pasta das fotos> python3 teste/onda19b_sec11_tela.py"""
import base64, json, os, struct, subprocess, zlib
import ensaio_tela as T
# portas próprias desta bateria: outra rodada pode estar com o ensaio padrão (3062/3063/9343) no ar ao mesmo tempo
T.PONTE, T.MOTOR, T.CDP = 3162, 3163, 9443
T.B = f"http://127.0.0.1:{T.PONTE}"
LARGURAS = ((1280, 820), (768, 1024), (390, 844))
GIT = {**os.environ, "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null"}
def _png(lado=32, cor=(0, 98, 209)):  # PNG de verdade, sem biblioteca: um quadrado de uma cor só
    pedaco = lambda tipo, dado: struct.pack(">I", len(dado)) + tipo + dado + struct.pack(">I", zlib.crc32(tipo + dado) & 0xffffffff)
    linhas = b"".join(b"\x00" + bytes(cor) * lado for _ in range(lado))
    return b"\x89PNG\r\n\x1a\n" + pedaco(b"IHDR", struct.pack(">IIBBBBB", lado, lado, 8, 2, 0, 0, 0)) + pedaco(b"IDAT", zlib.compress(linhas)) + pedaco(b"IEND", b"")
PNG = _png()
PDF = b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"

def g(repo, *a): return subprocess.run(["git", *a], cwd=repo, env=GIT, capture_output=True, text=True, check=True).stdout

def antes(e):
    json.dump({"work": e.WORK}, open(f"{e.DADOS}/raizes.json", "w"))
    for nome, texto in (("app.ts", "// soma dois números\nexport function soma(a: number, b: number): number {\n    const total = a + b;\n    return total;\n}\n\nexport const nome = 'koema';\n"),
                        ("notas.md", "# Notas do ensaio\n\n- primeira\n- segunda\n"), ("dados.csv", "talhão,área,cultura\nA1,12.5,soja\n\"B2, leste\",8,milho\nC3,20,cana\n"), ("sub/outro.txt", "texto de outro arquivo\n")):
        os.makedirs(os.path.dirname(f"{e.WORK}/{nome}"), exist_ok=True); open(f"{e.WORK}/{nome}", "w").write(texto)
    open(f"{e.WORK}/ponto.png", "wb").write(PNG); open(f"{e.WORK}/doc.pdf", "wb").write(PDF)
    e.REPO = repo = f"{e.WORK}/repo_ensaio"; os.makedirs(repo)
    g(repo, "init", "-q", "-b", "principal"); g(repo, "config", "user.email", "ensaio@local"); g(repo, "config", "user.name", "Ensaio")
    open(f"{repo}/a.txt", "w").write("um\n"); open(f"{repo}/b.txt", "w").write("b\n"); g(repo, "add", "-A"); g(repo, "commit", "-qm", "primeiro")
    open(f"{repo}/a.txt", "w").write("um\ndois\n"); open(f"{repo}/b.txt", "w").write("b mudou\n"); open(f"{repo}/novo.md", "w").write("# novo\n")
    json.dump({"adicionados": [{"nome": "repo_ensaio", "caminho": repo}], "ocultos": []}, open(f"{e.DADOS}/repos.json", "w"))

with T.ensaio("onda19b", antes=antes, amb={"KOEMA_UI_RAIZES_ESCRITA": "{PR}/dados/work"}) as e:
    pg, confere, espera = e.pg, T.confere, T.espera
    foto = lambda rotulo, **k: e.foto(rotulo, larguras=LARGURAS, **k)
    ok = lambda: e.dlg().get_by_role("button").last.click()  # o botão principal do diálogo é o último
    tecla = pg.keyboard
    conta = lambda sel: pg.locator(sel).count()

    # ───────── item 1 · Repositório abre com a lista
    pg.goto(e.B + "/#/repositorio"); pg.wait_for_selector("[data-repos-escolher]", timeout=15000)
    confere("1: a tela abre com a lista de repositórios (sem pedir caminho)", espera(lambda: conta("[data-repo='repo_ensaio']") == 1, 15) and conta("input[aria-label='Pasta do projeto']") == 0)
    confere("1: cada repositório tem o ramo e o botão Abrir", "principal" in pg.locator("[data-repo='repo_ensaio']").inner_text() and pg.get_by_role("button", name="Abrir o repositório repo_ensaio").count() == 1, pg.locator("[data-repo='repo_ensaio']").inner_text())
    foto("repositorio_lista")
    pg.get_by_role("button", name="Abrir por caminho").click(); campo = pg.get_by_label("Pasta do projeto"); campo.wait_for(timeout=5000)
    confere("1: 'Abrir por caminho' é secundário e o campo nasce com o foco", campo.evaluate("e => document.activeElement === e"))
    tecla.type(e.REPO, delay=2)
    confere("1: o caminho digitado no teclado está no campo e ainda não abriu nada", campo.input_value() == e.REPO and conta("[data-repo-caminho]") == 0)
    foto("repositorio_colar_caminho")
    tecla.press("Enter")
    confere("1: Enter abre o repositório do caminho colado", espera(lambda: conta("[data-git-arquivos]") == 1, 15))
    pg.get_by_role("button", name="Voltar à lista de repositórios").click(); pg.wait_for_selector("[data-repos-escolher]")
    pg.get_by_role("button", name="Abrir o repositório repo_ensaio").click()
    confere("1: 'Abrir' na lista leva ao estado do repositório", espera(lambda: conta("[data-git-arquivo]") == 3, 15), conta("[data-git-arquivo]"))

    # ───────── item 5 · preparar por arquivo, commit só do preparado, guardar/aplicar, pull
    linha = lambda n: pg.locator(f"[data-git-arquivo='{n}']")
    pg.get_by_role("button", name="Preparar a.txt", exact=True).click()
    confere("5: preparar um arquivo marca só ele como preparado", espera(lambda: "preparado" in linha("a.txt").inner_text() and "alterado" in linha("b.txt").inner_text(), 10), linha("a.txt").inner_text())
    confere("5: o git tem só o a.txt no índice", g(e.REPO, "diff", "--cached", "--name-only").split() == ["a.txt"])
    pg.get_by_placeholder("Resumo curto do que mudou").click(); tecla.type("só o arquivo a")
    pg.get_by_label("Só o que está preparado (1)").check()
    foto("repositorio_status")
    pg.get_by_role("button", name="Commit", exact=True).click(); e.dlg().wait_for(timeout=8000)
    confere("5: o cartão do commit diz que entra SÓ o preparado", "Entra SÓ o que está preparado (1 arquivo)" in e.dlg().inner_text() and "b.txt" not in e.dlg().inner_text(), e.dlg().inner_text()[:300])
    foto("repositorio_commit_dialogo"); ok()
    confere("5: o commit levou só o a.txt; b.txt e novo.md continuam pendentes", espera(lambda: g(e.REPO, "show", "--name-only", "--pretty=", "HEAD").split() == ["a.txt"], 10) and espera(lambda: conta("[data-git-arquivo]") == 2, 10))
    pg.get_by_placeholder("Resumo curto do que mudou").click(); tecla.type("ideia pela metade")
    pg.get_by_role("button", name="Guardar", exact=True).click(); e.dlg().wait_for(timeout=8000)
    confere("5: guardar pede confirmação e diz o que sai e o que fica", "1 arquivo sai da pasta de trabalho" in e.dlg().inner_text() and "fica na pasta como está (1)" in e.dlg().inner_text(), e.dlg().inner_text()[:300]); ok()
    confere("5: depois de guardar, b.txt voltou ao que era e a pilha tem 1", espera(lambda: open(f"{e.REPO}/b.txt").read() == "b\n", 10) and espera(lambda: "Guardadas · 1" in pg.locator("[role=tablist]").inner_text(), 15))
    pg.get_by_role("tab", name="Guardadas · 1").click(); pg.wait_for_selector("[data-git-guardadas] li")
    confere("5: a mudança guardada aparece com o nome dado", "ideia pela metade" in pg.locator("[data-git-guardadas]").inner_text())
    foto("repositorio_guardadas")
    pg.get_by_role("button", name="Aplicar a mudança guardada 0").click(); e.dlg().wait_for(timeout=8000); ok()
    confere("5: aplicar devolve a mudança ao arquivo", espera(lambda: open(f"{e.REPO}/b.txt").read() == "b mudou\n", 10))
    pg.get_by_role("tab", name="Status").click(); pg.get_by_role("button", name="Pull", exact=True).click()
    confere("5: pull sem remoto diz o motivo em vez de falhar calado", espera(lambda: 'o remoto "origin" não existe' in pg.locator("body").inner_text(), 8))
    pg.get_by_role("button", name="b.txt", exact=True).click()
    confere("5: clicar no arquivo abre o diff dele, colorido", espera(lambda: "+b mudou" in pg.locator("[data-git-diff]").inner_text(), 10))
    foto("repositorio_diff")

    # ───────── item 4 · Arquivos: editor, abas, buscar/substituir, desfazer, Ctrl+P, prévias, arrastar
    pg.goto(e.B + "/#/arquivos"); pg.wait_for_selector("[data-entrada='app.ts']", timeout=15000)
    foto("arquivos_lista")
    pg.locator("[data-entrada='app.ts']").click(); pg.wait_for_selector(".cm-editor", timeout=15000)
    cores = pg.evaluate("() => new Set([...document.querySelectorAll('.cm-content span')].map((s) => getComputedStyle(s).color)).size")
    confere("4: o arquivo abre no editor com cores de sintaxe (mais de uma cor de texto)", cores >= 2, cores)
    foto("arquivos_editor")
    pg.get_by_role("button", name="Editar", exact=True).click(); pg.locator(".cm-content").click()
    tecla.press("Control+End"); tecla.type("// linha digitada\n")
    aba = lambda n: pg.locator(f"[data-aba='{n}']")
    confere("4: digitar no editor marca a aba como não salva", espera(lambda: aba("app.ts").get_attribute("data-suja") is not None, 5) and "Mudanças não salvas" in pg.locator("[data-acoes-arquivo]").inner_text())
    confere("4: o texto digitado no teclado está no editor", "// linha digitada" in pg.locator(".cm-content").inner_text())
    tecla.type("apagar isto"); tecla.press("Control+z")
    confere("4: Ctrl+Z desfaz o último trecho digitado e mantém o anterior", espera(lambda: "apagar isto" not in pg.locator(".cm-content").inner_text(), 5) and "// linha digitada" in pg.locator(".cm-content").inner_text())
    tecla.press("Control+f"); pg.wait_for_selector(".cm-search", timeout=5000); tecla.type("total")
    confere("4: Ctrl+F abre buscar e substituir, em português", pg.locator(".cm-search input[name=replace]").get_attribute("placeholder") == "Substituir por" and "substituir todas" in pg.locator(".cm-search").inner_text(), pg.locator(".cm-search").inner_text()[:200])
    foto("arquivos_buscar_substituir")
    pg.locator(".cm-search input[name=replace]").click(); tecla.type("soma_total"); pg.locator(".cm-search button[name=replaceAll]").click()
    confere("4: substituir todas troca no editor", espera(lambda: "const soma_total = a + b" in pg.locator(".cm-content").inner_text() and "return soma_total" in pg.locator(".cm-content").inner_text(), 5), pg.locator(".cm-content").inner_text()[:200])
    tecla.press("Escape"); pg.locator(".cm-content").click()
    # abrir rápido: Ctrl+P, digitar e Enter; a primeira aba segue aberta e não salva
    tecla.press("Control+p"); pg.wait_for_selector("[data-abrir-rapido]", timeout=5000); tecla.type("notas")
    confere("4: Ctrl+P acha o arquivo pelo nome", espera(lambda: "notas.md" in pg.locator("[data-abrir-rapido] [role=listbox]").inner_text(), 10))
    foto("arquivos_abrir_rapido")
    tecla.press("Enter")
    confere("4: Enter abre numa SEGUNDA aba; a primeira continua aberta e marcada como não salva", espera(lambda: conta("[data-aba]") == 2 and aba("notas.md").locator("[role=tab]").get_attribute("aria-selected") == "true", 10) and aba("app.ts").get_attribute("data-suja") is not None)
    confere("4: Markdown abre formatado", espera(lambda: pg.locator("article h1").count() >= 1, 8))
    foto("arquivos_abas")
    aba("app.ts").locator("[role=tab]").click(); pg.wait_for_selector(".cm-editor")
    confere("4: voltar à primeira aba traz a edição de volta (nada se perdeu)", espera(lambda: "// linha digitada" in pg.locator(".cm-content").inner_text() and "soma_total" in pg.locator(".cm-content").inner_text(), 8))
    pg.locator(".cm-content").click(); tecla.press("Control+End"); tecla.type("\n// depois de voltar à aba\n")
    pg.locator(".cm-content").click(); tecla.press("Control+s"); e.dlg().wait_for(timeout=8000); ok()
    confere("4: Ctrl+S salva também o que foi digitado DEPOIS de voltar à aba e a marca some", espera(lambda: "// linha digitada" in open(f"{e.WORK}/app.ts").read() and "soma_total" in open(f"{e.WORK}/app.ts").read() and "// depois de voltar à aba" in open(f"{e.WORK}/app.ts").read(), 10) and espera(lambda: aba("app.ts").get_attribute("data-suja") is None, 8))
    pg.get_by_role("button", name="Editar", exact=True).click(); pg.locator(".cm-content").click()
    tecla.press("Control+End"); tecla.type("\n// descartar esta edição\n")
    aba("app.ts").get_by_role("button", name="Fechar app.ts").click(); e.dlg().wait_for(timeout=8000); ok()
    tecla.press("Control+p"); pg.wait_for_selector("[data-abrir-rapido]"); tecla.type("app.ts")
    espera(lambda: "app.ts" in pg.locator("[data-abrir-rapido] [role=listbox]").inner_text(), 10); tecla.press("Enter")
    confere("4: fechar e descartar uma aba não recupera a edição descartada ao reabrir", espera(lambda: conta(".cm-content") == 1 and "descartar esta edição" not in pg.locator(".cm-content").inner_text() and "depois de voltar à aba" in pg.locator(".cm-content").inner_text(), 10))
    # prévias
    pg.locator("[data-entrada='dados.csv']").click(); pg.wait_for_selector("[data-previa='csv'] table", timeout=10000)
    confere("4: CSV vira tabela (campo com vírgula entre aspas fica numa célula)", "B2, leste" in pg.locator("[data-previa='csv'] tbody tr").nth(1).locator("td").first.inner_text() and pg.locator("[data-previa='csv'] th").count() == 3)
    foto("arquivos_previa_csv")
    pg.locator("[data-entrada='ponto.png']").click(); pg.wait_for_selector("[data-previa='imagem'] img", timeout=10000)
    confere("4: imagem aparece de verdade (largura natural 32)", espera(lambda: pg.locator("[data-previa='imagem'] img").evaluate("i => i.naturalWidth") == 32, 8))
    foto("arquivos_previa_imagem")
    pg.locator("[data-entrada='doc.pdf']").click(); pg.wait_for_selector("[data-previa='pdf']", timeout=10000)
    foto("arquivos_previa_pdf")
    # o Chrome sem janela baixa PDF em vez de mostrar: aqui se confere o que a tela entrega à aba nova (o endereço e os bytes), não o leitor
    pg.evaluate("() => { window.__pdf = null; window.open = () => ({ location: { set href(v) { window.__pdf = v; } }, close() {} }); }")
    pg.get_by_role("button", name="Abrir o PDF").click()
    espera(lambda: pg.evaluate("window.__pdf") is not None, 10)
    bruto = e.api("arquivo/bruto?raiz=work&caminho=doc.pdf")[1]
    confere("4: PDF: a aba nova recebe um endereço blob deste app, e a rota entrega os bytes do arquivo como application/pdf",
            str(pg.evaluate("window.__pdf")).startswith(f"blob:{e.B}") and bruto.get("tipo") == "application/pdf" and base64.b64decode(bruto.get("base64", "")) == PDF, [pg.evaluate("window.__pdf"), bruto.get("tipo"), bruto.get("tamanho")])
    pg.evaluate("() => { window.open = () => null; }"); pg.get_by_role("button", name="Abrir o PDF").click()
    confere("4: PDF: sem janela nova (app de mesa), a tela diz que não há prévia em vez de falhar calada", espera(lambda: "o PDF fica sem prévia" in pg.locator("body").inner_text(), 8))
    confere("4: cinco arquivos abertos em abas ao mesmo tempo", conta("[data-aba]") == 5, conta("[data-aba]"))
    # arrastar um arquivo para a conversa: a faixa de soltar aparece durante o arrasto
    origem = pg.locator("[data-entrada='notas.md']").bounding_box()
    pg.mouse.move(origem["x"] + 40, origem["y"] + origem["height"] / 2); pg.mouse.down(); pg.mouse.move(origem["x"] + 60, origem["y"] + 30, steps=4)
    confere("4: ao arrastar um arquivo aparece a faixa 'Solte aqui para levar à conversa'", espera(lambda: conta("[data-soltar-conversa]") == 1, 5))
    alvo = pg.locator("[data-soltar-conversa]").bounding_box()
    pg.mouse.move(alvo["x"] + alvo["width"] / 2, alvo["y"] + alvo["height"] / 2, steps=6); pg.mouse.up()
    confere("4: soltar leva o arquivo à conversa, citado pelo caminho no campo de mensagem", espera(lambda: "#/conversa" in pg.url and f"Sobre o arquivo {e.WORK}/notas.md" in e.campo().input_value(), 10), pg.url)

    # ───────── item 3 · arquivos alterados por turno: duas vistas, aceitar/rejeitar por arquivo, diff da sessão
    S = e.conversa_nova(); e.api("h/modo", {"sessao": S, "modo": "escrita_aprovada"}); pg.reload(); e.campo().wait_for(timeout=15000)
    def turno(texto, n, cartoes=2):
        e.campo().click(); tecla.type(texto); tecla.press("Enter")
        for _ in range(cartoes):
            b = pg.get_by_role("button", name="Uma vez", exact=True); b.wait_for(timeout=20000); b.click(); pg.wait_for_timeout(700)
        return espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == n)(e.proj(S)), 30)
    confere("3 (preparo): dois turnos gravam dois arquivos, em duas versões", turno("grave dois arquivos", 1) and turno("grave dois arquivos, segunda versão", 2), e.proj(S)["status"])
    ultimo = pg.locator("section[aria-label='Arquivos alterados neste turno']").last
    ultimo.get_by_role("button", name="par/a.txt", exact=True).click()
    confere("3: a diferença abre unificada", espera(lambda: ultimo.locator("[data-dif='unificada']").count() == 1 and "versão 2 do a" in ultimo.locator("[data-dif='unificada']").inner_text(), 10))
    ultimo.locator("[data-vista='lado']").click()
    # O prefixo "entrou:" é só para leitor de tela (.sr-only); comparar o texto da linha,
    # sem confundir esse rótulo acessível com conteúdo gravado no arquivo.
    linha_trocada = ultimo.locator("[data-dif='lado'] tr", has_text="versão 1 do a")
    confere("3: 'Lado a lado' põe o que saiu e o que entrou na mesma linha", espera(lambda: linha_trocada.locator("td").nth(1).evaluate("e => [...e.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join('').trim()") == "versão 2 do a", 8))
    foto("conversa_diff_lado_a_lado", alvo="[data-dif='lado']")
    ultimo.get_by_role("button", name="Rejeitar a mudança em par/b.txt").click(); e.dlg().wait_for(timeout=8000)
    confere("3: rejeitar um arquivo mostra antes o que volta", "par/b.txt: volta à versão anterior" in e.dlg().inner_text() and "Os outros arquivos do turno ficam como estão" in e.dlg().inner_text(), e.dlg().inner_text()[:300])
    foto("conversa_rejeitar_dialogo"); ok()
    confere("3: só o b.txt voltou à versão 1; o a.txt ficou na versão 2", espera(lambda: "versão 1 do b" in open(f"{e.AREA}/par/b.txt").read(), 10) and "versão 2 do a" in open(f"{e.AREA}/par/a.txt").read())
    ultimo.get_by_role("button", name="Aceitar a mudança em par/a.txt").click()
    confere("3: a tela registra as duas decisões", espera(lambda: ultimo.locator("[data-decisao='rejeitado']").count() == 1 and ultimo.locator("[data-decisao='aceito']").count() == 1, 10))
    foto("conversa_aceitar_rejeitar", alvo="section[aria-label='Arquivos alterados neste turno'] >> nth=-1")
    ultimo.locator("[data-dif-sessao]").click(); painel = pg.locator("[data-dif-sessao-painel]"); painel.wait_for(timeout=8000)
    confere("3: 'Diff da sessão' lista os dois arquivos contra o começo da conversa", espera(lambda: painel.locator("[data-dif-arquivo]").count() == 2 and "2 arquivos" in painel.inner_text(), 10), painel.inner_text()[:200])
    foto("conversa_diff_sessao")
    tecla.press("Escape"); confere("3: Esc fecha o diff da sessão", espera(lambda: conta("[data-dif-sessao-painel]") == 0, 5))

    # ───────── item 2 · terminal acoplado à conversa
    pg.locator("[data-terminal-acoplar]").click(); pg.wait_for_selector("[data-terminal-acoplado]", timeout=10000)
    confere("2: o painel abre ao lado da conversa e ela continua na tela", pg.locator("[data-terminal-acoplado]").bounding_box()["x"] > pg.locator("[data-compositor]").bounding_box()["x"] and e.campo().is_visible())
    foto("conversa_terminal_vazio")
    pg.locator("[data-terminal-acoplado]").get_by_role("button", name="Abrir um terminal", exact=True).click(); e.dlg().wait_for(timeout=8000); ok()
    pg.wait_for_selector("[data-terminal-acoplado] [data-terminal] .xterm-rows", timeout=20000)
    T1 = pg.locator("[data-terminal-acoplado] [data-terminal]").first.get_attribute("data-terminal")
    telas = lambda: pg.locator("[data-terminal-acoplado] .xterm-rows").first.inner_text()
    espera(lambda: "ligado" in pg.locator("[data-terminal-acoplado]").inner_text(), 15)
    pg.locator("[data-terminal-acoplado] [data-terminal]").first.click(); tecla.type("echo ola-19b-$((40+2))"); tecla.press("Enter")
    confere("2: o que se digita no painel roda no terminal (o shell respondeu)", espera(lambda: "ola-19b-42" in telas(), 15), telas()[-200:])
    tecla.press("Control+f"); pg.wait_for_selector("[data-terminal-busca]", timeout=5000); tecla.type("ola-19b"); tecla.press("Enter")
    confere("2: Ctrl+F busca no histórico do terminal e acha", conta("[data-terminal-nada]") == 0 and pg.get_by_label("Buscar no terminal").input_value() == "ola-19b")
    tecla.press("Control+a"); tecla.type("nao-existe-xyz"); tecla.press("Enter")
    confere("2: busca sem ocorrência diz 'nada encontrado'", espera(lambda: conta("[data-terminal-nada]") == 1, 5))
    foto("conversa_terminal_busca", mascara="[data-terminal]")
    tecla.press("Escape")
    # redimensionar: arrastando o divisor e pelo teclado
    larg = lambda: pg.locator("[data-terminal-acoplado]").bounding_box()["width"]
    antes_w = larg(); d = pg.locator("[data-divisor]").bounding_box()
    pg.mouse.move(d["x"] + d["width"] / 2, d["y"] + 200); pg.mouse.down(); pg.mouse.move(d["x"] - 120, d["y"] + 200, steps=6); pg.mouse.up()
    confere("2: arrastar o divisor alarga o painel", espera(lambda: larg() > antes_w + 80, 5), [antes_w, larg()])
    meio = larg(); pg.locator("[data-divisor]").focus(); tecla.press("ArrowRight"); tecla.press("ArrowRight")
    confere("2: as setas no divisor ajustam o tamanho", espera(lambda: abs((meio - larg()) - 48) <= 2, 5), [meio, larg()])
    pg.set_viewport_size({"width": 1100, "height": 820}); pg.wait_for_timeout(500)
    confere("2: ao estreitar a janela, o painel conserva pelo menos 320 px para a conversa", pg.locator("[data-com-terminal] > div").first.bounding_box()["width"] >= 310)
    pg.set_viewport_size({"width": 1280, "height": 820})
    # assumir o terminal da Koema: a conversa pede um comando nesse terminal; o painel passa para ele
    assumir = pg.locator("[data-assumir]")
    confere("2: antes de a Koema usar um terminal, 'Assumir' fica desligado e diz por quê", assumir.is_disabled() and "ainda não usou um terminal" in (assumir.get_attribute("title") or ""))
    pg.locator("[data-terminal-acoplado]").get_by_role("button", name="Abrir outro terminal").click(); e.dlg().wait_for(timeout=8000); ok()
    espera(lambda: pg.locator("[data-terminal-acoplado] select[aria-label='Sessão do terminal'] option").count() == 2, 15)
    espera(lambda: pg.locator("[data-terminal-acoplado] [data-terminal]").first.get_attribute("data-terminal") != T1, 10)  # a troca de painel chega um quadro depois da lista
    T2 = pg.locator("[data-terminal-acoplado] [data-terminal]").first.get_attribute("data-terminal")
    confere("2 (preparo): há dois terminais e o painel está no segundo", T2 and T2 != T1, [T1, T2])
    confere("2 (preparo): a Koema manda um comando ao PRIMEIRO terminal", turno(f"rode no terminal {T1}", 3, cartoes=1), e.proj(S)["status"])
    confere("2: com a Koema num terminal, 'Assumir o terminal da Koema' liga", espera(lambda: assumir.is_enabled(), 10), assumir.get_attribute("title"))
    foto("conversa_terminal_assumir", mascara="[data-terminal]")
    assumir.click()
    confere("2: assumir passa o painel para a sessão que a Koema usou, e ele mostra o comando dela", espera(lambda: pg.locator("[data-terminal-acoplado] [data-terminal]").first.get_attribute("data-terminal") == T1, 10) and espera(lambda: "ls -la" in telas() or "ponto.png" in telas(), 15), telas()[-160:])  # a linha do comando rola para fora quando a listagem é longa: o resultado dele também prova
    link = pg.locator("section[aria-label='Arquivos alterados neste turno'] a", has_text=T1).last
    confere("2: o link da ação da Koema aponta para esse terminal", link.count() == 1 and link.get_attribute("href").endswith(T1))
    # dividir
    pg.locator("[data-terminal-acoplado] [data-dividir]").click()
    confere("2: Dividir mostra dois terminais ao mesmo tempo", espera(lambda: pg.locator("[data-terminal-acoplado] [data-paineis='2'] [data-terminal]").count() == 2, 15), pg.locator("[data-terminal-acoplado] [data-terminal]").count())
    foto("conversa_terminal_dividido", mascara="[data-terminal]")
    pg.locator("[data-terminal-acoplado] [data-dividir]").click()
    # a tela cheia continua existindo, com os mesmos recursos
    pg.locator("[data-terminal-acoplado]").get_by_role("link", name="Abrir o terminal em tela cheia").click()
    confere("2: a tela cheia do Terminal continua existindo e abre na mesma sessão", espera(lambda: f"#/terminal/{T1}" in pg.url and conta(f"[data-terminal='{T1}'] .xterm-rows") == 1, 15), pg.url)
    confere("2: a tela cheia tem buscar, copiar, colar e dividir", conta("[data-terminal-acoes] button") >= 4)
    foto("terminal_tela_cheia", mascara="[data-terminal]")

    # ───────── item 6 · barra de estado sem conexão
    pg.goto(e.B + "/#/arquivos"); pg.wait_for_selector("[data-entrada='app.ts']", timeout=15000)
    pg.route("**/api/k/**", lambda r: r.abort())
    confere("6: sem conexão, o aviso aparece na barra de estado", espera(lambda: conta("[data-sem-conexao]") == 1, 40))
    for larg_px in (1280, 1024, 768):
        pg.set_viewport_size({"width": larg_px, "height": 820}); pg.wait_for_timeout(300)
        m = pg.locator("[data-sem-conexao]").evaluate("e => ({ cabe: e.scrollWidth <= e.clientWidth, texto: e.innerText, dentro: e.getBoundingClientRect().right <= e.closest('footer').getBoundingClientRect().right + 1, corte: getComputedStyle(e).textOverflow })")
        confere(f"6: em {larg_px} px o aviso 'sem conexão desde…' aparece inteiro, sem reticências", m["cabe"] and m["dentro"] and m["corte"] != "ellipsis" and m["texto"].startswith("sem conexão desde ") and "…" not in m["texto"], m)
    foto("barra_sem_conexao")
    pg.unroute("**/api/k/**")
T.fim()

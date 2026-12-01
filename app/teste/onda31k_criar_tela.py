"""Onda 31k · Deck de verdade, ponta a ponta na TELA (D619, item 1): sem modelo local + assinatura de MENTIRA (programa falso
no lugar de `claude`, respondendo um roteiro determinístico) — o mesmo molde de teste/onda26_deck_tela.py e
teste/onda29_caminho_vivo_tela.py (ensaio_tela), nunca o motor de verdade (isso é teste/onda31k_caminho_real_deck.py).
Cenário: pedido com arquivo anexado → deck com conteúdo do arquivo → trocar sistema de design → exportar .pptx → reabrir
depois de recarregar. Fotos 390/768/1280, claro e escuro.
Uso: KOEMA_PRINTS=<fotos> R10_DIR=<rascunho> python3 teste/onda31k_criar_tela.py   (portas fixas: 3424/3425/9684)
"""
import base64
import glob
import json
import os
import subprocess
import zipfile
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3424, 3425, 9684
T.B = f"http://127.0.0.1:{T.PONTE}"
LARGURAS = ((1280, 900), (768, 1024), (390, 844))

# Deck determinístico que a assinatura de mentira devolve (ignora o pedido de verdade — determinismo é o ponto do teste
# simulado; a prova com o motor REAL fica em onda31k_caminho_real_deck.py). 5 páginas, 1 número citando o arquivo anexado.
PECA_MENTIRA = {
    "formato": 1, "tipo": "deck", "quadro": {"largura": 1920, "altura": 1080}, "sistema": "koema", "nome": "Receita de outubro (prova 31k)",
    "paginas": [
        {"id": "p1", "titulo": "Receita cresceu 12% em outubro", "notas": "12%: relatorio-outubro.txt",
         "elementos": [{"id": "p1ti", "tipo": "titulo", "estilo": "display", "caixa": [120, 170, 1680, 200], "texto": "Receita cresceu 12% em outubro"}]},
        {"id": "p2", "titulo": "O número", "elementos": [{"id": "p2nu", "tipo": "numero", "caixa": [120, 300, 500, 300], "rotulo": "Receita", "valor": 12, "nota": "%"}]},
        {"id": "p3", "titulo": "O que isso significa", "elementos": [{"id": "p3tx", "tipo": "texto", "estilo": "corpo_grande", "caixa": [120, 300, 1200, 300], "texto": "- veio do relatório anexado"}]},
        {"id": "p4", "titulo": "Sem dado para isto", "elementos": [{"id": "p4tx", "tipo": "texto", "estilo": "corpo_grande", "caixa": [120, 300, 1200, 300], "texto": "Não encontrei isso no material."}]},
        {"id": "p5", "titulo": "Fechamento", "elementos": [{"id": "p5tx", "tipo": "texto", "estilo": "corpo", "caixa": [120, 300, 1200, 200], "texto": "Fim da prova onda 31k."}]},
    ],
}

# programa falso no lugar de `claude`: "auth status" diz logado; qualquer outra chamada devolve o JSON acima, de uma vez.
FALSO = """#!%s
const args = process.argv.slice(2).join(' ');
if (args === 'auth status') { process.stdout.write(JSON.stringify({ loggedIn: true })); process.exit(0); }
const PECA = %s;
const delta = (text) => JSON.stringify({ type: 'stream_event', event: { delta: { type: 'text_delta', text } } }) + '\\n';
let entrada = '';
process.stdin.on('data', (d) => { entrada += d; });
process.stdin.on('end', () => { process.stdout.write(delta(JSON.stringify(PECA))); });
""" % (subprocess.run(["which", "node"], capture_output=True, text=True).stdout.strip(), json.dumps(PECA_MENTIRA))


def antes(e):
    binp = f"{e.DADOS}/assinaturas_sem_programa"
    os.makedirs(binp, exist_ok=True)
    arq = f"{binp}/claude"
    open(arq, "w").write(FALSO)
    os.chmod(arq, 0o755)


with T.ensaio("onda31k_criar", antes=antes, amb={"KOEMA_DESIGN_SEM_LOCAL": "1"}) as e:
    pg, confere, espera, foto = e.pg, T.confere, T.espera, (lambda nome, **k: e.foto(nome, larguras=LARGURAS, **k))

    # sistema de design extra, criado ANTES de abrir o Deck (a lista de sistemas da tela é lida na abertura do módulo)
    novo_sistema = e.api("d/criar/sistema", {"nome": "Tema da prova 31k", "cores": {"acento": "#7a2bd6"}})[1]
    confere("sistema novo criado para a troca", "id" in novo_sistema, novo_sistema)

    pg.goto(e.B + "/#/criar/deck")
    pg.get_by_role("heading", name="Novo deck", exact=True).wait_for()
    # sem modelo local, com a assinatura falsa conectada: a tela pergunta ANTES de a pessoa escrever, e diz que há motor (nuvem)
    confere("motor do Deck: sem local, assinatura de mentira conectada -> disponível por nuvem", espera(lambda: e.api("d/criar/deck/motor")[1] == {"disponivel": True, "tipo": "nuvem"}, 20), e.api("d/criar/deck/motor"))
    confere("a tela mostra a caixa de pedido (não a mensagem de 'sem motor')", pg.get_by_placeholder("Ex.: faça um deck de 5 páginas com o resumo deste relatório").count() == 1)
    foto("novo_deck_com_motor")

    # ───────── pedido + arquivo anexado ─────────
    conteudo_arquivo = "Relatório de outubro (SINTÉTICO, só para este teste)\nReceita: 12% acima do plano."
    pg.get_by_label("Anexar arquivo", exact=False).set_input_files({"name": "relatorio-outubro.txt", "mimeType": "text/plain", "buffer": conteudo_arquivo.encode("utf-8")})
    confere("anexo aparece na lista, sem erro de envio", espera(lambda: pg.locator(".cm-anexos li").count() == 1 and "relatorio-outubro" in pg.locator(".cm-anexos li").inner_text(), 10), pg.locator(".cm-anexos").inner_text() if pg.locator(".cm-anexos").count() else "sem lista")
    pedido = pg.get_by_label("O que você quer no deck?", exact=True)
    pedido.click(); pedido.fill("faça um deck de 5 páginas com o resumo deste relatório")
    foto("pedido_com_anexo")
    with pg.expect_response(lambda r: r.url.endswith("/d/gerar")) as resposta:
        pg.get_by_role("button", name="Gerar deck", exact=True).click()
    confere("gerar deck: o servidor aceitou (200)", resposta.value.status == 200, resposta.value.text()[:300])
    corpo_resposta = resposta.value.json()
    confere("a rota devolve quais fontes entraram (o anexo foi usado, não ignorado)", corpo_resposta.get("fontes_usadas") == ["relatorio-outubro.txt"], corpo_resposta.get("fontes_usadas"))
    confere("o servidor foi para o deck (tela navegou para o editor)", espera(lambda: "/criar/deck/" in pg.url, 10))
    deck_id = pg.url.split("/criar/deck/", 1)[1]
    pg.get_by_role("heading", name="Receita de outubro (prova 31k)", exact=True).wait_for(timeout=15000)

    # ───────── conteúdo: 5 páginas, nada fora do que o pedido/fonte trouxe, "não encontrei" quando a fonte não tem o dado ─────────
    confere("5 páginas no deck (dentro do alvo de 4 a 10 do dono)", espera(lambda: pg.locator(".cm-slides li").count() == 5))
    confere("1ª página afirma algo (não é 'Contexto'/'O que mudou'/'Próximos passos' nem o pedido repetido como título)",
            "Receita cresceu 12%" in pg.locator(".cm-slides li").nth(0).inner_text(), pg.locator(".cm-slides li").nth(0).inner_text())
    pg.locator(".cm-slides li").nth(3).click()
    confere("página sem dado na fonte diz que não encontrou, em vez de inventar número", espera(lambda: "Não encontrei isso no material" in (pg.locator(".cm-palco iframe").get_attribute("srcdoc") or "")))
    pg.locator(".cm-slides li").nth(0).click()
    notas_p1 = pg.get_by_label("Notas desta página", exact=False)
    confere("o número 12% da fonte aparece citado nas notas da página (proveniência), não é tirado do nada",
            espera(lambda: "relatorio-outubro" in notas_p1.input_value(), 5), notas_p1.input_value())
    foto("deck_gerado")

    # ───────── trocar sistema de design: o deck inteiro acompanha ─────────
    tema = pg.locator("#cm-deck-tema")
    tema.select_option(novo_sistema["id"])
    confere("sistema trocado: o deck acompanha (a prévia muda de tokens)", espera(lambda: tema.input_value() == novo_sistema["id"], 10))
    foto("deck_outro_sistema")

    # ───────── exportar .pptx: mesmo conteúdo, mesmo desenho, abre editável ─────────
    pg.locator("#cm-deck-formato").select_option("pptx")
    pg.get_by_role("button", name="Exportar", exact=True).click()
    confere("aviso de exportação cita PPTX e diz que abre editável", espera(lambda: "PPTX salvo em" in pg.locator("p.cm-aviso").inner_text() and "editável" in pg.locator("p.cm-aviso").inner_text(), 15))
    raiz_design = os.path.join(e.DADOS, "Koema-area", "design", deck_id, "exportado")
    achados = espera(lambda: len(glob.glob(os.path.join(raiz_design, "*.pptx"))) == 1, 10)
    confere("o .pptx existe de verdade no disco do ensaio", achados, raiz_design)
    arquivo_pptx = glob.glob(os.path.join(raiz_design, "*.pptx"))[0]
    with zipfile.ZipFile(arquivo_pptx) as z:
        nomes = z.namelist()
        confere("5 slides no .pptx (mesmo número de páginas do deck)", sum(1 for n in nomes if n.startswith("ppt/slides/slide") and n.endswith(".xml")) == 5, nomes)
        slide1 = z.read("ppt/slides/slide1.xml").decode("utf8")
        confere("o texto da 1ª página está em <a:t> (editável, não imagem) e é o mesmo conteúdo da tela", "Receita cresceu 12%" in slide1, slide1[:400])
    foto("deck_exportado_pptx")

    # ───────── reabrir depois de recarregar ─────────
    pg.reload(); pg.wait_for_selector("main", timeout=15000)
    confere("depois de recarregar, o deck reabre com o mesmo nome e as mesmas 5 páginas", espera(lambda: pg.get_by_role("heading", name="Receita de outubro (prova 31k)", exact=True).count() == 1 and pg.locator(".cm-slides li").count() == 5, 15))
    foto("deck_reaberto_apos_recarregar")

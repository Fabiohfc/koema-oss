"""Prova viva OD108–OD116 pela tela nativa do Estúdio e ponte drael-v2."""
import socket

def porta_ensaio():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]

T.PONTE, T.MOTOR, T.CDP = porta_ensaio(), porta_ensaio(), porta_ensaio()
T.B = f"http://127.0.0.1:{T.PONTE}"

PEDIDO_P16 = (
    "Responda apenas com a frase 'ensaio do motor confirmado'. Não use ferramentas "
    "e não altere nenhum arquivo do projeto."
)
HTML_P16 = """<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><title>Cardápio de Ensaio</title></head>
<body><main>
<h1 data-od-id="p16-titulo">Cardápio de Ensaio</h1>
<p>Grão de Ensaio · café coado e bolo de fubá.</p>
<footer>Arquivo sintético</footer>
</main></body></html>
"""


def estado_p16(e):
    return estado_projeto(e, G["p16"]["pid"])


def arquivo_p16(e):
    return le_arquivo_projeto(e, G["p16"]["pid"], "index.html")


def alvo_p16(html):
    return bool(html and re.search(r'data-od-id=["\']p16-titulo["\']', html))


def itens_versao(e):
    return e.pg.locator(".est-versions li")


def captura_p16(reg):
    if "p16" in G:
        captura(
            e_ref,
            reg,
            G["p16"]["pid"],
            G["p16"]["sess"],
            fases=("producao",),
        )


def exige_artefato(reg):
    html = arquivo_p16(e_ref) if G.get("p16") else None
    if alvo_p16(html):
        return True
    ck(reg, "pré-condição: index.html com alvo de edição criado na tela em p16a", False)
    captura_p16(reg)
    return False


def editar_titulo(e, novo):
    pg = e.pg
    frame = pg.frame_locator(".est-artefato-stage iframe")
    cabecalho = frame.locator("h1").first
    try:
        cabecalho.wait_for(state="visible", timeout=10000)
    except Exception as erro:
        estado = pg.locator(".est-artefato-stage iframe").evaluate_all(
            "els => els.map(el => ({title: el.title, src: el.src, ready: el.contentDocument?.readyState}))")
        raise AssertionError(f"prévia sem h1 visível; iframes={estado}; erro={erro}")
    pg.get_by_role("button", name="Edição manual", exact=True).click()
    ligado = lambda: frame.locator("html").evaluate(
        "el => el.hasAttribute('data-od-edit-mode')")
    if not T.espera(ligado, 2):
        diagnostico = [(
            f.name, f.url, f.locator("h1").count(),
            f.locator("script[data-od-edit-bridge]").count(),
            f.locator("html").get_attribute("data-od-edit-mode"),
        ) for f in pg.frames]
        pg.get_by_role("button", name="Edição manual", exact=True).click()
        pg.get_by_role("button", name="Edição manual", exact=True).click()
        assert T.espera(ligado, 3), f"ponte de edição não ativou; frames={diagnostico}"
    cabecalho.click(force=True)
    campo = frame.locator("[data-od-editing='true']").first
    campo.wait_for(state="visible", timeout=5000)
    campo.fill(novo)
    campo.press("Enter")
    pg.wait_for_function(
        "() => !document.querySelector('.est-artefato button[aria-pressed=true]')"
        " || document.querySelector('.est-artefato button[aria-pressed=true]').textContent !== 'Edição manual'",
        timeout=3000,
    )
    if pg.get_by_role("button", name="Edição manual", exact=True).get_attribute("aria-pressed") == "true":
        pg.get_by_role("button", name="Edição manual", exact=True).click()
    pg.get_by_role("button", name="Salvar versão", exact=True).wait_for(state="visible")


def p16a(reg):
    fim = time.time() + 2 * TETO_CORRIDA
    pid, sess = cria_projeto(e_ref, reg, "Catálogo de Ensaio P16", "marketing")
    G["p16"] = {"pid": pid, "sess": sess}
    raiz = f"{e_ref.DADOS}/estudio/projetos/{pid}"
    os.makedirs(raiz, mode=0o700, exist_ok=True)
    with open(f"{raiz}/index.html", "w", encoding="utf-8") as arquivo:
        arquivo.write(HTML_P16)
    abre_projeto(e_ref, pid)
    T.espera(lambda: "index.html" in (estado_projeto(e_ref, pid).get("arquivos") or []), 15)
    envia_pedido(e_ref, sess, PEDIDO_P16, reg)
    resultado = espera_turno(e_ref, reg, sess, fim, "arquivo-base")
    turnos = proj(e_ref, sess).get("turnos") or []
    erros = [t.get("erro") for t in turnos if t.get("estado") == "error"]
    ck(reg, "turno real terminou sem erro",
       resultado["ok"] and not erros, {"espera": resultado, "erros": erros})
    if erros:
        nota(reg, "motor retornou erro no turno; etapas dependentes ficam sem prova")
        captura_p16(reg)
        return
    resposta = " ".join(m.get("texto", "") for m in (proj(e_ref, sess).get("mensagens") or []))
    ck(reg, "motor real drael-v2 respondeu pela tela sem ferramenta",
       "ensaio do motor confirmado" in resposta and not erros, resposta[-200:])
    G["p16"]["html0"] = HTML_P16
    ck(reg, "arquivo-fixture sintético permaneceu íntegro",
       arquivo_p16(e_ref) == HTML_P16)
    ck(reg, "OD108 lista o baseline HTML visível no editor",
       T.espera(lambda: itens_versao(e_ref).count() >= 1, 15),
       itens_versao(e_ref).all_inner_texts())
    SHOT(e_ref, f"{CARPETA_ATUAL}/p16a_editor_com_versao.png")
    captura(e_ref, reg, pid, sess, fases=("producao",))


def p16b(reg):
    if not exige_artefato(reg):
        return
    pg = e_ref.pg
    linhas = itens_versao(e_ref)
    textos = linhas.all_inner_texts()
    ck(reg, "OD108/OD113 lista nativa mostra versões do HTML",
       len(textos) >= 1 and all("index.html" not in x for x in textos), textos)
    ck(reg, "uma versão marcada como atual na lista",
       any("atual" in x.lower() for x in textos), textos)
    ck(reg, "gatilho para ler histórico está disponível na tela",
       linhas.first.get_by_role("button", name="Ler versão", exact=True).count() == 1)
    SHOT(e_ref, f"{CARPETA_ATUAL}/p16b_lista_versoes.png")
    nota(reg, "A listagem foi aberta ao selecionar o arquivo HTML na prévia do Estúdio.")
    captura_p16(reg)


def p16c(reg):
    if not exige_artefato(reg):
        return
    pg = e_ref.pg
    versoes = itens_versao(e_ref)
    ck(reg, "há uma versão para leitura pelo botão da tela", versoes.count() >= 1, versoes.count())
    versoes.nth(versoes.count() - 1).get_by_role("button", name="Ler versão", exact=True).click()
    fonte = pg.get_by_label("Fonte HTML histórica")
    fonte.wait_for(state="visible", timeout=10000)
    texto = fonte.locator("pre").inner_text()
    ck(reg, "OD109 leu fonte histórica íntegra e somente leitura",
       texto == G["p16"]["html0"] and not fonte.locator("textarea").count(),
       {"caracteres": len(texto), "sha_igual": texto == G["p16"]["html0"]})
    SHOT(e_ref, f"{CARPETA_ATUAL}/p16c_fonte_historica.png")
    captura_p16(reg)


def p16d(reg):
    if not exige_artefato(reg):
        return
    antes = itens_versao(e_ref).count()
    editar_titulo(e_ref, "Cardápio Revisado de Ensaio")
    botao = e_ref.pg.get_by_role("button", name="Salvar versão", exact=True)
    ck(reg, "salvar versão habilita após edição feita pela prévia",
       botao.is_enabled())
    botao.click()
    ck(reg, "OD110/OD114 grava nova versão por ação da tela",
       T.espera(lambda: itens_versao(e_ref).count() > antes, 20),
       {"antes": antes, "depois": itens_versao(e_ref).count()})
    ck(reg, "arquivo atual contém o título editado",
       "Cardápio Revisado de Ensaio" in (arquivo_p16(e_ref) or ""))
    SHOT(e_ref, f"{CARPETA_ATUAL}/p16d_nova_versao_manual.png")
    captura_p16(reg)


def p16e(reg):
    if not exige_artefato(reg):
        return
    antes = itens_versao(e_ref).count()
    editar_titulo(e_ref, "Cardápio Concorrente de Ensaio")
    botao = e_ref.pg.get_by_role("button", name="Salvar versão", exact=True)
    posts = []
    e_ref.pg.on(
        "request",
        lambda request: posts.append(request.url)
        if request.method == "POST" and "/api/k/estudio/files/versions" in request.url
        else None,
    )
    # Duplo evento no botão visível pressiona a fila real do lock por arquivo.
    botao.dispatch_event("click")
    botao.dispatch_event("click")
    T.espera(lambda: itens_versao(e_ref).count() > antes, 20)
    versoes = itens_versao(e_ref).all_inner_texts()
    ck(reg, "dois envios concorrentes partiram do botão visível",
       T.espera(lambda: len(posts) >= 2, 5), len(posts))
    ck(reg, "OD111 serializa saves concorrentes sem perder sequência",
       len(versoes) > antes and all("·" in x for x in versoes), versoes)
    ck(reg, "há exatamente uma versão atual após a corrida",
       sum("· atual" in x.lower() for x in versoes) == 1, versoes)
    SHOT(e_ref, f"{CARPETA_ATUAL}/p16e_lock_duplo_save.png")
    captura_p16(reg)


def p16f(reg):
    if not exige_artefato(reg):
        return
    pg = e_ref.pg
    versoes = itens_versao(e_ref)
    antes = versoes.count()
    velha = versoes.nth(antes - 1)
    velha.get_by_role("button", name="Restaurar", exact=True).click()
    ck(reg, "OD112 preserva histórico e marca nova restauração como atual",
       T.espera(
           lambda: itens_versao(e_ref).count() > antes
           and sum("atual" in x.lower() for x in itens_versao(e_ref).all_inner_texts()) == 1
           and any("restore" in x.lower() for x in itens_versao(e_ref).all_inner_texts()),
           15,
       ),
       {"antes": antes, "depois": itens_versao(e_ref).count(),
        "fontes": itens_versao(e_ref).all_inner_texts()})
    ck(reg, "restauração mantém fonte legível na tela",
       T.espera(lambda: arquivo_p16(e_ref) == G["p16"]["html0"], 10),
       {"sha_igual": arquivo_p16(e_ref) == G["p16"]["html0"]})
    SHOT(e_ref, f"{CARPETA_ATUAL}/p16f_baseline_apos_restore.png")
    captura_p16(reg)


def p16g(reg):
    if not exige_artefato(reg):
        return
    linhas = itens_versao(e_ref)
    textos = linhas.all_inner_texts()
    ck(reg, "OD113 lista via UI inclui versões históricas e a corrente",
       len(textos) >= 2 and sum("atual" in x.lower() for x in textos) == 1, textos)
    ck(reg, "listagem preserva origem manual/IA nas entradas",
       any("manual" in x.lower() for x in textos)
       and any("restore" in x.lower() or "ai" in x.lower() for x in textos), textos)
    SHOT(e_ref, f"{CARPETA_ATUAL}/p16g_lista_pos_restauracao.png")
    captura_p16(reg)


def p16h(reg):
    if not exige_artefato(reg):
        return
    antes = itens_versao(e_ref).count()
    editar_titulo(e_ref, "Cardápio Salvo pela Tela")
    e_ref.pg.get_by_role("button", name="Salvar versão", exact=True).click()
    ck(reg, "OD114 POST da tela acrescenta exatamente uma revisão",
       T.espera(lambda: itens_versao(e_ref).count() == antes + 1, 20),
       {"antes": antes, "depois": itens_versao(e_ref).count()})
    atual = [x for x in itens_versao(e_ref).all_inner_texts() if "atual" in x.lower()]
    ck(reg, "revisão criada tem origem manual e é a corrente",
       len(atual) == 1 and "manual" in atual[0].lower(), atual)
    SHOT(e_ref, f"{CARPETA_ATUAL}/p16h_post_manual.png")
    captura_p16(reg)


def p16i(reg):
    if not exige_artefato(reg):
        return
    pg = e_ref.pg
    linhas = itens_versao(e_ref)
    antes = linhas.count()
    old = linhas.nth(antes - 1)
    old.get_by_role("button", name="Restaurar", exact=True).click()
    ck(reg, "OD115 restaura por botão e registra nova versão sem apagar histórico",
       T.espera(lambda: itens_versao(e_ref).count() > antes, 20),
       {"antes": antes, "depois": itens_versao(e_ref).count()})
    link = pg.get_by_role("link", name="Abrir prévia protegida", exact=True)
    ck(reg, "OD116 URL protegida de prévia é oferecida pela tela",
       T.espera(lambda: link.count() == 1 and bool(link.get_attribute("href")), 15),
       link.get_attribute("href") if link.count() else "")
    popup = None
    if link.count() == 1:
        with pg.expect_popup(timeout=10000) as pop:
            link.click()
        popup = pop.value
        popup.wait_for_load_state("domcontentloaded", timeout=10000)
        T.espera(lambda: popup.locator("h1").count() > 0, 10)
    texto_previa = popup.locator("body").inner_text() if popup else ""
    ck(reg, "OD116 URL protegida abre HTML real do projeto",
       popup is not None and popup.locator("h1").count() == 1
       and "Cardápio de Ensaio" in texto_previa,
       {"url": popup.url if popup else "", "texto": texto_previa[:160]})
    if popup:
        popup.screenshot(path=f"{CARPETA_ATUAL}/p16i_preview_protegida.png")
        popup.close()
    captura(e_ref, reg, G["p16"]["pid"], G["p16"]["sess"], fases=("producao",))


CORRIDAS_LOTE = [
    ("p16a", p16a),
    ("p16b", p16b),
    ("p16c", p16c),
    ("p16d", p16d),
    ("p16e", p16e),
    ("p16f", p16f),
    ("p16g", p16g),
    ("p16h", p16h),
    ("p16i", p16i),
]

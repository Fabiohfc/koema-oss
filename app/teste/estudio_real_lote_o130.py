"""OD130: confere classificação manual no Estúdio pela ferramenta de produção."""
import os
import re
import time


def o130a(reg):
    ir_entrada(e_ref)
    pg = e_ref.pg
    pg.locator("label.est-campo", has_text="Nome do projeto").locator("input").fill(
        "Projeto Sintético OD130"
    )
    pg.locator("label.est-campo", has_text="O que vamos criar").locator(
        "select"
    ).select_option("prototype")
    pg.get_by_role("button", name="Criar projeto", exact=True).click()
    pg.wait_for_function(
        "() => /^#\\/criar\\/estudio\\/[0-9a-f-]+$/.test(window.location.hash)",
        timeout=20000,
    )
    pid = re.search(r"#/criar/estudio/([0-9a-f-]+)", pg.url).group(1)
    pg.wait_for_selector("textarea[aria-label='Pedido para o Estúdio']", timeout=20000)
    sess = estado_projeto(e_ref, pid)["sessao"]
    status, body = e_ref.api("modelos/modo", {"conversa": sess, "modo": MOTOR})
    ck(reg, f"motor fixado em {MOTOR}", status == 200, body)
    root = os.path.join(e_ref.DADOS, "estudio", "projetos", pid)
    antes_turnos = len(proj(e_ref, sess).get("turnos") or [])
    antes_motor = n_recebidos()
    pedido = (
        "Crie index.html completo, autocontido e 100% sintético para a cafeteria "
        "fictícia Grão de Ensaio. Inclua exatamente um h1 com id=od130-title, "
        "um parágrafo com id=od130-paragraph, um link com id=od130-link e href="#" contendo só texto (nenhum elemento dentro do link), "
        "uma imagem img com id=od130-image, fora do link, usando SVG inline ou data URI (nunca URL "
        "externa), e uma section com id=od130-container contendo pelo menos um "
        "filho. Dê conteúdo curto a todos e não adicione scripts."
    )
    pg.locator("textarea[aria-label='Pedido para o Estúdio']").fill(pedido)
    with pg.expect_response(
        lambda r: "/api/k/estudio/enviar" in r.url and r.request.method == "POST",
        timeout=30000,
    ) as resposta:
        pg.get_by_role("button", name="Enviar pedido", exact=True).click()
    ck(reg, "OD130 pedido enviado pela tela", resposta.value.status == 200,
       {"http": resposta.value.status})
    turno = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA, "OD130-criacao")
    ck(reg, "OD130 turno do modelo termina sem erro",
       turno["ok"] and turno["turnos"] > antes_turnos, turno)
    arquivo = os.path.join(root, "index.html")
    criado = open(arquivo, encoding="utf-8").read() if os.path.isfile(arquivo) else ""
    ck(reg, "OD130 HTML foi gravado pelo modelo", bool(criado), {"bytes": len(criado)})
    ck(reg, "OD130 chamada chegou ao drael-v2", n_recebidos() > antes_motor,
       {"dumps_antes": antes_motor, "dumps_depois": n_recebidos()})

    frame = pg.frame_locator("iframe[title^='Prévia']")
    pg.get_by_role("button", name="Edição manual", exact=True).click()
    frame.locator("html[data-od-edit-mode]").wait_for(state="attached", timeout=15000)
    editable = frame.locator("[data-od-editing='true']")
    inspector = pg.locator('[data-testid="inspect-panel"]')

    def click_and_check(element_id, kind, should_edit):
        target = frame.locator(f"#{element_id}")
        ck(reg, f"OD130 gerado contém #{element_id}", target.count() == 1,
           {"quantidade": target.count()})
        if kind == "container":
            # o centro de um contêiner cai num filho; o canto acerta o próprio contêiner
            target.click(timeout=8000, position={"x": 2, "y": 2})
        else:
            target.click(timeout=8000)
        rendered_kind = re.compile(rf"·\s*{re.escape(kind)}\s*·")
        inspector.get_by_text(rendered_kind).wait_for(timeout=5000)
        if should_edit:
            editable.wait_for(timeout=5000)
            ck(reg, f"#{element_id} abre edição de texto",
               editable.count() == 1 and editable.get_attribute("id") == element_id,
               {"kind": kind, "contenteditable": editable.get_attribute("contenteditable")})
        else:
            pg.wait_for_timeout(250)
            ck(reg, f"#{element_id} seleciona sem edição de texto",
               editable.count() == 0, {"kind": kind, "contenteditable": editable.count()})

    click_and_check("od130-title", "text", True)
    click_and_check("od130-paragraph", "text", True)
    click_and_check("od130-link", "link", True)  # OD: texto e link abrem edição (bridge.ts, kind text|link -> makeEditable)
    click_and_check("od130-image", "image", False)
    click_and_check("od130-container", "container", False)

    title = frame.locator("#od130-title")
    title.click(timeout=8000)
    editable.wait_for(timeout=5000)
    editable.fill("Título salvo OD130")
    editable.press("Enter")  # o Enter encerra a edição e manda o patch (como no lote o114)
    titulo_editado = "Título salvo OD130"
    pg.wait_for_function(
        "() => Array.from(document.querySelectorAll('.est-artefato-toolbar button'))"
        ".some(b => b.textContent.trim() === 'Salvar versão' && !b.disabled)",
        timeout=10000,
    )
    with pg.expect_response(
        lambda r: "/api/k/estudio/files/versions" in r.url
        and r.request.method == "POST",
        timeout=30000,
    ) as resposta_salvar:
        pg.get_by_role("button", name="Salvar versão", exact=True).click()
    ck(reg, "OD130 salvamento veio do botão da tela",
       resposta_salvar.value.status == 200,
       {"http": resposta_salvar.value.status})
    salvo = open(arquivo, encoding="utf-8").read() if os.path.isfile(arquivo) else ""
    def sem_titulo(html):
        return re.sub(
            r"(<h1\b[^>]*>)[\s\S]*?(</h1>)",
            r"\1__OD130_TITLE__\2",
            html,
            count=1,
            flags=re.IGNORECASE,
        )
    def eventos_html(html):
        # compara o DOM (tags, atributos, texto sem espaço), não a serialização do navegador
        from html.parser import HTMLParser
        ev = []
        class P(HTMLParser):
            def handle_starttag(self, t, a): ev.append(("s", t, tuple(sorted((k, v or "") for k, v in a))))
            def handle_startendtag(self, t, a): self.handle_starttag(t, a); ev.append(("e", t))
            def handle_endtag(self, t): ev.append(("e", t))
            def handle_data(self, d):
                d = " ".join(d.split())
                if d: ev.append(("d", d))
            def handle_decl(self, d): ev.append(("decl", d.lower()))
        P().feed(html)
        vazios = {"meta", "link", "img", "br", "hr", "input", "source", "col", "area", "base", "wbr", "track", "embed", "param"}
        return [e for e in ev if not (e[0] == "e" and e[1] in vazios)]
    ck(reg, "OD130 salvo muda apenas o título (fora serialização)",
       bool(salvo) and eventos_html(sem_titulo(criado)) == eventos_html(sem_titulo(salvo)),
       {"bytes_modelo": len(criado), "bytes_salvo": len(salvo)})
    novos = sorted(set(re.findall(r"data-od-[a-z-]+", salvo))
                   - set(re.findall(r"data-od-[a-z-]+", criado)))
    ck(reg, "OD130 salvo não introduz data-od-*", not novos, novos)
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_final.png")
    captura(e_ref, reg, pid, sess)


CORRIDAS_LOTE = [("o130a", o130a)]

"""OD132: confere seleção de comentários pela ferramenta de produção."""
import os
import re
import time


def o132a(reg):
    ir_entrada(e_ref)
    pg = e_ref.pg
    pg.locator("label.est-campo", has_text="Nome do projeto").locator("input").fill(
        "Projeto Sintético OD132"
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
        "fictícia Grão de Ensaio. Inclua exatamente um h1 com id=od132-title, "
        "um parágrafo com id=od132-paragraph, um link com id=od132-link e href="#" contendo só texto (nenhum elemento dentro do link), "
        "uma imagem img com id=od132-image, fora do link, usando SVG inline ou data URI (nunca URL "
        "externa), e uma section com id=od132-container contendo pelo menos um "
        "filho. Dê conteúdo curto a todos e não adicione scripts."
    )
    pg.locator("textarea[aria-label='Pedido para o Estúdio']").fill(pedido)
    with pg.expect_response(
        lambda r: "/api/k/estudio/enviar" in r.url and r.request.method == "POST",
        timeout=30000,
    ) as resposta:
        pg.get_by_role("button", name="Enviar pedido", exact=True).click()
    ck(reg, "OD132 pedido enviado pela tela", resposta.value.status == 200,
       {"http": resposta.value.status})
    turno = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA, "OD132-criacao")
    ck(reg, "OD132 turno do modelo termina sem erro",
       turno["ok"] and turno["turnos"] > antes_turnos, turno)
    arquivo = os.path.join(root, "index.html")
    criado = open(arquivo, encoding="utf-8").read() if os.path.isfile(arquivo) else ""
    ck(reg, "OD132 HTML foi gravado pelo modelo", bool(criado), {"bytes": len(criado)})
    ck(reg, "OD132 chamada chegou ao drael-v2", n_recebidos() > antes_motor,
       {"dumps_antes": antes_motor, "dumps_depois": n_recebidos()})

    frame = pg.frame_locator("iframe[title^='Prévia']")
    frame.locator("#od132-title").wait_for(timeout=15000)
    pg.get_by_role("button", name="Comentar", exact=True).click()
    frame.locator("html[data-od-comment-mode]").wait_for(state="attached", timeout=10000)
    target = frame.locator("#od132-title")
    alvo_id = target.get_attribute("data-od-id") or target.get_attribute("data-screen-label")
    alvo_selector = (
        f'[data-od-id="{alvo_id}"]' if target.get_attribute("data-od-id")
        else f'[data-screen-label="{alvo_id}"]'
    )
    target.click(timeout=8000)
    panel = pg.get_by_label("Editor e prévia do artefato")
    panel.get_by_label("Comentário").fill("Comentário sintético OD132")
    panel.get_by_role("button", name="Anexar ao próximo pedido", exact=True).click()
    # A UI guarda o alvo selecionado e o serializa no envelope do próximo pedido.
    pg.locator("textarea[aria-label='Pedido para o Estúdio']").fill(
        "Use o comentário anexado para revisar o título; não altere o arquivo."
    )
    before = len(proj(e_ref, sess).get("turnos") or [])
    with pg.expect_response(
        lambda r: "/api/k/estudio/enviar" in r.url and r.request.method == "POST",
        timeout=30000,
    ) as resposta:
        pg.get_by_role("button", name="Enviar pedido", exact=True).click()
    post_data = resposta.value.request.post_data_json or {}
    enviado = post_data.get("texto", "")
    ck(reg, "OD132 alvo e comentário chegam ao host no envelope do próximo pedido",
       resposta.value.status == 200 and "Comentário sintético OD132" in enviado
       and bool(alvo_id) and alvo_id in enviado and alvo_selector in enviado,
       {"http": resposta.value.status,
        "texto_contem_comentario": "Comentário sintético OD132" in enviado,
        "alvo_id_presente": bool(alvo_id) and alvo_id in enviado,
        "alvo_seletor_presente": alvo_selector in enviado})
    turno = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA, "OD132-comentario")
    ck(reg, "OD132 turno do comentário termina sem erro",
       turno["ok"] and turno["turnos"] > before, turno)
    frame.locator("html:not([data-od-comment-mode])").wait_for(timeout=10000)
    ck(reg, "OD132 desligar comentário remove a marcação de modo",
       frame.locator("html[data-od-comment-mode]").count() == 0,
       {"atributo": "data-od-comment-mode"})
    salvo = open(arquivo, encoding="utf-8").read() if os.path.isfile(arquivo) else ""
    runtime_tokens = ["data-od-comment-bridge", "data-od-comment-mode",
                      "od:comment-target", "od:comment-mode"]
    vazamentos = [token for token in runtime_tokens if token in salvo]
    ck(reg, "OD132 arquivo salvo não contém runtime da ponte",
       bool(salvo) and not vazamentos,
       {"bytes": len(salvo), "tokens": vazamentos})

    from html.parser import HTMLParser
    def dom(html):
        eventos = []
        class P(HTMLParser):
            def handle_starttag(self, tag, attrs):
                eventos.append(("s", tag, tuple(sorted((k, v or "") for k, v in attrs))))
            def handle_startendtag(self, tag, attrs):
                self.handle_starttag(tag, attrs)
                eventos.append(("e", tag))
            def handle_endtag(self, tag):
                eventos.append(("e", tag))
            def handle_data(self, data):
                data = " ".join(data.split())
                if data:
                    eventos.append(("d", data))
            def handle_decl(self, decl):
                eventos.append(("decl", decl.lower()))
        P().feed(html)
        vazias = {"meta", "link", "img", "br", "hr", "input", "source", "col",
                  "area", "base", "wbr", "track", "embed", "param"}
        return [e for e in eventos if not (e[0] == "e" and e[1] in vazias)]
    ck(reg, "OD132 DOM salvo é igual ao HTML gravado pelo modelo",
       bool(criado) and bool(salvo) and dom(criado) == dom(salvo),
       {"bytes_modelo": len(criado), "bytes_salvo": len(salvo),
        "eventos_modelo": len(dom(criado)), "eventos_salvos": len(dom(salvo))})
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_final.png")
    captura(e_ref, reg, pid, sess)


CORRIDAS_LOTE = [("o132a", o132a)]

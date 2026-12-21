"""OD106: criação pelo MCP da execução real e refresh pela tela do Estúdio."""
import json
import time


def o106a_refresh_por_tela(reg):
    pid, sess = cria_projeto(
        e_ref, reg, "Painel sintético O106", "live-artifact"
    )
    pedido = (
        "Respeite as fases do Estúdio: neste primeiro turno, apresente apenas o "
        "plano e termine com o marcador <od-production-ready key=\"studio-plan\"/>; "
        "o Estúdio iniciará a produção automaticamente. Na produção, crie dois "
        "artefatos vivos atualizáveis. Todos os dados devem ser sintéticos. Use "
        "mcp_ferramentas para conferir a ferramenta do "
        "Estúdio. Grave pelo caminho autorizado o arquivo o106-dados.json com "
        '{"title":"O106-SINTETICO-731","total":731}. Depois registre dois '
        "artefatos com `criar_artefato_vivo`. Envie no argumento separado "
        "templateHtml exatamente `<!doctype html><html><body><h1>{{data.title}}"
        "</h1><p>{{data.total}}</p></body></html>` para ambos. Não use "
        "data-od-repeat nem qualquer campo data.registros; a fonte só tem "
        "title e total. O template HTML mostra esses dois valores. "
        "Em cada input, inclua title, preview {type: html, entry: "
        "index.html} e document {format: html_template_v1, templatePath: "
        "template.html, generatedPreviewPath: index.html, dataPath: data.json, "
        "dataJson: {title: Inicial, total: 0}, sourceJson: {…}}. Coloque "
        "sourceJson dentro de document. Em outputMapping.dataPaths, use "
        "{from: json.title, to: title} e {from: json.total, to: total}, pois "
        "read_json retorna os campos dentro de json. O primeiro deve usar local_file, input.path "
        "o106-dados.json e refreshPermission "
        "manual_refresh_granted_for_read_only. O segundo deve usar a mesma "
        "fonte, mas refreshPermission none. Use nomes O106 Autorizado e O106 "
        "Negado. Não inclua projectId nem createdByRunId. Aprove os cartões "
        "necessários e encerre quando ambos estiverem registrados."
    )
    envia_pedido(e_ref, sess, pedido, reg)
    turno = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA, "criar-artefatos")
    ck(reg, "execução real registrou os artefatos pela ferramenta do Estúdio",
       turno.get("ok"), turno)
    artifacts = e_ref.api(f"estudio/live-artifacts?projeto={pid}")[1]
    authorized = next((x for x in artifacts if x.get("title") == "O106 Autorizado"), None)
    denied = next((x for x in artifacts if x.get("title") == "O106 Negado"), None)
    ck(reg, "artefato autorizado foi criado pela execução", bool(authorized), artifacts)
    ck(reg, "artefato sem permissão foi criado pela execução", bool(denied), artifacts)
    if not authorized or not denied:
        captura(e_ref, reg, pid, sess)
        return

    e_ref.pg.reload()
    e_ref.pg.get_by_role("region", name="Artefatos vivos").wait_for(
        state="visible", timeout=15000
    )
    card = e_ref.pg.locator("article").filter(has_text="O106 Autorizado")
    card.wait_for(state="visible", timeout=10000)
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_refresh_antes.png")
    card.get_by_role("button", name="Atualizar", exact=True).click()
    card.get_by_text("Atualização concluída.", exact=True).wait_for(timeout=20000)
    frame = card.locator("iframe[title='Prévia O106 Autorizado']")
    e_ref.pg.wait_for_function("""() => {
        const frame = document.querySelector("iframe[title='Prévia O106 Autorizado']");
        return frame && frame.getAttribute('srcdoc').includes('O106-SINTETICO-731');
    }""", timeout=15000)
    html = frame.get_attribute("srcdoc") or ""
    ck(reg, "tela: refresh executa a fonte OD e atualiza a prévia",
       "O106-SINTETICO-731" in html and ">731<" in html, html[:300])
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_refresh_sucesso.png")

    card.get_by_role("tab", name="Código", exact=True).click()
    code = card.get_by_label("Código O106 Autorizado").inner_text()
    ck(reg, "tela: código do template original", "{{data.title}}" in code, code[:240])
    card.get_by_role("tab", name="Dados", exact=True).click()
    data = card.get_by_label("Dados O106 Autorizado").inner_text()
    ck(reg, "tela: dados persistidos", "O106-SINTETICO-731" in data and '"total": 731' in data,
       data[:300])
    card.get_by_role("tab", name="Histórico", exact=True).click()
    history_text = card.get_by_label("Histórico O106 Autorizado").inner_text()
    ck(reg, "tela: histórico contém o ciclo completo", all(
        word in history_text for word in (
            "refresh:start", "document", "refresh:commit", "succeeded"
        )
    ), history_text[:500])
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_refresh_historico.png")

    persisted = e_ref.api(
        f"estudio/live-artifacts/preview?projeto={pid}&artifactId={authorized['id']}"
    )[1]
    ck(reg, "API confirma prévia persistida", "O106-SINTETICO-731" in persisted.get("html", "")
       and ">731<" in persisted.get("html", ""), persisted.get("html", "")[:300])
    history = e_ref.api(
        f"estudio/live-artifacts/refreshes?projeto={pid}&artifactId={authorized['id']}"
    )[1]
    ck(reg, "log OD grava quatro entradas numeradas e durações", len(history) == 4
       and [row.get("step") for row in history] == [
           "refresh:start", "document", "document", "refresh:commit"
       ] and [row.get("sequence") for row in history] == [0, 1, 2, 3]
       and all(row.get("refreshId") == history[0].get("refreshId") for row in history)
       and all("durationMs" in row for row in history[2:]), history)

    denied_card = e_ref.pg.locator("article").filter(has_text="O106 Negado")
    denied_card.get_by_role("button", name="Atualizar", exact=True).click()
    denied_card.get_by_text(
        "Ainda não há fonte de atualização somente leitura aprovada.", exact=True
    ).wait_for(timeout=10000)
    denied_card.get_by_text("A última atualização falhou.", exact=True).wait_for(timeout=10000)
    ck(reg, "tela: mantém Atualizar e mostra recusa OD",
       denied_card.get_by_role("button", name="Atualizar", exact=True).is_visible(),
       denied_card.inner_text()[:300])
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_refresh_negado.png")
    denied_state = e_ref.api(f"estudio/live-artifacts?projeto={pid}")[1]
    denied_saved = next((item for item in denied_state if item.get("id") == denied["id"]), {})
    ck(reg, "API persiste refreshStatus failed após a recusa",
       denied_saved.get("refreshStatus") == "failed", denied_saved)
    e_ref.pg.reload()
    denied_card = e_ref.pg.locator("article").filter(has_text="O106 Negado")
    denied_card.get_by_text("A última atualização falhou.", exact=True).wait_for(timeout=10000)
    ck(reg, "tela após recarga mantém o aviso da falha persistida",
       denied_card.get_attribute("data-refresh-status") == "failed",
       denied_card.get_attribute("data-refresh-status"))
    nota(reg, "Criação feita pelo MCP interno da execução; fonte JSON, template e resultados são sintéticos.")
    captura(e_ref, reg, pid, sess)


CORRIDAS_LOTE = [("o106a", o106a_refresh_por_tela)]

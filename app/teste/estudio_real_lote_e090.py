"""OD090 · cria artefato por MCP aprovado na instância sintética do ensaio_tela."""
import base64, glob, json, os, time

# porta de apps/daemon/src/mcp.ts:3008-3022 — aguarda o helper e devolve o resultado.

def e090(reg):
    e = e_ref
    reg["sem_sessao"] = True
    nome = "Projeto Sintético OD090"
    ir_entrada(e)
    e.pg.locator("[data-estudio] .est-novo input[maxlength='120']").fill(nome)
    e.pg.locator("label.est-campo", has_text="O que vamos criar").locator("select").select_option("prototype")
    e.pg.get_by_role("button", name="Criar projeto", exact=True).click()
    e.pg.wait_for_function("() => /^#\\/criar\\/estudio\\/[0-9a-f-]+$/.test(window.location.hash)", timeout=20000)
    pid = e.pg.url.rsplit("/", 1)[-1]
    sess = estado_projeto(e, pid)["sessao"]
    ck(reg, "projeto sintético criado pela tela do Estúdio", bool(pid) and bool(sess), pid)
    fixture = "<!doctype html><title>Fixture sintético OD090</title><p>Base local do ensaio.</p>"
    manifesto_fixture = {"kind": "html", "renderer": "html", "exports": ["html"],
                         "entry": "fixture.html", "title": "Fixture sintético OD090"}
    status, resposta = e.api("estudio/artifacts", {
        "projeto": pid, "nome": "fixture.html", "conteudo": fixture,
        "manifesto": manifesto_fixture,
    })
    ck(reg, "fixture sintético prepara o projeto para edição", status == 200, resposta)
    html = "<!doctype html><html lang='pt-BR'><meta charset='utf-8'><title>Ensaio OD090</title>"
    html += "<main><h1>Artefato sintético OD090</h1><p>Conteúdo fictício de teste.</p></main></html>"
    manifesto = {"kind": "html", "renderer": "html", "exports": ["html"],
                 "entry": "index.html", "title": "Ensaio OD090"}
    conteudo_base64 = base64.b64encode(html.encode("utf-8")).decode("ascii")
    pedido = (
        "Atualize este projeto criando index.html exclusivamente por mcp_chamar no servidor "
        "estudio, ferramenta criar_artefato, com argumentos "
        + json.dumps({"project": pid, "name": "index.html", "content": conteudo_base64,
                      "encoding": "base64", "artifactManifest": manifesto})
        + ". Aguarde o cartão de escrita e não use outro caminho."
    )
    envia_pedido(e, sess, pedido, reg)
    cartao = e.pg.get_by_role("group", name="Pedido de aprovação")
    apareceu = T.espera(lambda: cartao.count() == 1, 90)
    ck(reg, "MCP criar_artefato abriu o cartão antes de gravar", apareceu)
    if apareceu:
        cartao.get_by_role("button", name="Uma vez", exact=True).click()
    resultado = espera_turno(e, reg, sess, time.time() + TETO_CORRIDA,
                             "mcp-create-artifact-aprovado")
    arquivo = os.path.join(e.DADOS, "estudio", "projetos", pid, "index.html")
    ck(reg, "turno MCP aprovado terminou", resultado.get("ok"), resultado)
    eventos = []
    for caminho in glob.glob(os.path.join(e.DADOS, "harness", "sessoes", "*.jsonl")):
        with open(caminho, encoding="utf-8") as arquivo_eventos:
            eventos.extend(json.loads(linha) for linha in arquivo_eventos if linha.strip())
    chamadas_mcp = [ev for ev in eventos if ev.get("type") == "tool.start"
                    and ev.get("payload", {}).get("name") == "mcp_chamar"
                    and ev.get("payload", {}).get("args", {}).get("servidor") == "estudio"
                    and ev.get("payload", {}).get("args", {}).get("ferramenta") == "criar_artefato"]
    ids_mcp = {ev.get("payload", {}).get("call_id") for ev in chamadas_mcp}
    ids_aprovacao = {ev.get("payload", {}).get("id") for ev in eventos
                     if ev.get("type") == "approval.ask"
                     and ev.get("payload", {}).get("call_id") in ids_mcp}
    with open(os.path.join(e.DADOS, "harness", "aprovacoes.jsonl"), encoding="utf-8") as arquivo_aprovacoes:
        aprovacoes = [json.loads(linha) for linha in arquivo_aprovacoes if linha.strip()]
    aprovada = any(ev.get("tipo") == "resposta" and ev.get("escolha") == "uma_vez"
                   and ev.get("id") in ids_aprovacao
                   for ev in aprovacoes)
    finalizada = any(ev.get("type") == "tool.end" and ev.get("payload", {}).get("call_id") in ids_mcp
                     and ev.get("payload", {}).get("ok") is True for ev in eventos)
    ck(reg, "chamada MCP do Estúdio aprovada e concluída",
       bool(chamadas_mcp) and aprovada and finalizada,
       {"calls": len(chamadas_mcp), "aprovada": aprovada, "finalizada": finalizada})
    ck(reg, "MCP aprovado gravou o HTML sintético no projeto",
       os.path.isfile(arquivo) and open(arquivo, encoding="utf-8").read() == html, arquivo)
    arquivo_manifesto = arquivo + ".manifest.json"
    manifesto_salvo = json.loads(open(arquivo_manifesto, encoding="utf-8").read()) if os.path.isfile(arquivo_manifesto) else {}
    ck(reg, "MCP aprovado preservou manifesto e entry no helper compartilhado",
       manifesto_salvo.get("entry") == "index.html" and manifesto_salvo.get("kind") == "html",
       manifesto_salvo)
    e.pg.reload()
    e.pg.wait_for_timeout(1500)
    ck(reg, "tela do projeto lista index.html criado pelo helper OD090",
       e.pg.get_by_role("button", name="index.html", exact=True).count() > 0)
    e.foto("od090_artefato_cli", larguras=((1280, 820),))


CORRIDAS_LOTE = [("e090a", e090)]

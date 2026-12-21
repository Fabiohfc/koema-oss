"""Provas nativas do lote p10: Estúdio real e MCP CLI contra a ponte local."""
import json, os, re, sqlite3, subprocess, time, urllib.request

MCP_PORT = T.PONTE + 4
MCP_URL = f"http://127.0.0.1:{MCP_PORT}"
P10 = {}


def semeia_lote(e):
    # O CDP usa T.CDP; o listener MCP não pode ocupar a mesma porta.
    os.environ["KOEMA_UI_MCP_PORT"] = str(MCP_PORT)


def mcp_call(tool, arguments=None):
    pedido = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "tools/call",
        "params": {"name": tool, "arguments": arguments or {}},
    }
    proc = subprocess.run(
        ["node", "servidor/estudio/cli/index.mjs", "mcp", "--daemon-url", MCP_URL],
        input=json.dumps(pedido, ensure_ascii=False) + "\n",
        text=True,
        capture_output=True,
        timeout=40,
        cwd=RAIZ,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"CLI MCP saiu {proc.returncode}: {proc.stderr[-300:]}")
    resposta = json.loads(proc.stdout.splitlines()[-1])
    if resposta.get("error"):
        raise RuntimeError(resposta["error"].get("message", "erro JSON-RPC"))
    resultado = resposta.get("result") or {}
    if resultado.get("isError"):
        raise RuntimeError(resultado.get("content", [{}])[0].get("text", "erro MCP"))
    texto = (resultado.get("content") or [{}])[0].get("text")
    if texto:
        try:
            return json.loads(texto)
        except json.JSONDecodeError:
            return {"text": texto, "structuredContent": resultado.get("structuredContent")}
    return resultado


def corrida_168(reg):
    pid, sess = cria_projeto(
        e_ref, reg, "Projeto Sintético Lote P10", "prototype"
    )
    P10.update({"live_pid": pid, "pid": pid, "fixture": pid, "sess": sess})
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_projeto_criado.png")
    fim = time.time() + TETO_CORRIDA
    antes = n_recebidos()
    pedido = (
        "Crie um protótipo de página única totalmente sintético para uma cafeteria fictícia. "
        "Inclua no HTML o texto exato Marcador Sintético P10, um título e uma lista de dois itens. "
        "Não use marcas nem nomes de empresas reais."
    )
    envia_pedido(e_ref, sess, pedido, reg)
    turno = espera_turno(e_ref, reg, sess, fim, "p10")
    ck(reg, "OD168 turno real do Estúdio terminou", turno["ok"], turno)
    est = estado_projeto(e_ref, pid)
    ck(reg, "OD168 projeto criado pela tela manteve tipo prototype", est.get("projeto", {}).get("kind") == "prototype", est.get("projeto"))
    recebido = recebidos(antes)
    prompt_od = any(
        "od-next" in texto.lower() or "open design" in texto.lower()
        for texto in recebido
    )
    ck(
        reg,
        "OD168 motor drael recebeu prompt composto do projeto",
        bool(recebido) and prompt_od,
        len(recebido),
    )
    captura(e_ref, reg, pid, sess)
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_resultado_p10.png")
    P10["arquivos"] = est.get("arquivos") or []
    P10["html"] = principal(e_ref, pid)
    ck(reg, "OD168 arquivo index.html contém o marcador solicitado",
       P10["html"] == "index.html" and "Marcador Sintético P10" in (le_principal(e_ref, pid) or ""))
    nota(reg, "OD168: rollout é função daemon sem UI própria; prova pela criação e envio pela tela do Estúdio. Verificar seleção real pelo prompt recebido.")


def corrida_169(reg):
    reg["sem_sessao"] = True
    pid = P10.get("live_pid")
    if not pid:
        ck(reg, "OD169 depende do projeto real OD168", False, "projeto ausente")
        return
    est = estado_projeto(e_ref, pid)
    base = os.path.join(e_ref.DADOS, "estudio")
    encontrados = []
    for raiz, dirs, files in os.walk(base):
        dirs[:] = [d for d in dirs if d not in {"node_modules", "chrome"}]
        for nome in files:
            if nome.endswith((".sqlite", ".sqlite3", ".db")):
                banco = os.path.join(raiz, nome)
                try:
                    with sqlite3.connect(f"file:{banco}?mode=ro", uri=True) as db:
                        tabelas = {
                            linha[0] for linha in db.execute(
                                "SELECT name FROM sqlite_master WHERE type='table'"
                            )
                        }
                    if {"strategy_task_executions", "strategy_task_runs"} <= tabelas:
                        encontrados.append(banco)
                except sqlite3.Error:
                    continue
    persistiu = est.get("projeto", {}).get("id") == pid
    ck(reg, "OD169 estado do projeto persistido no runtime", persistiu, est.get("projeto"))
    ck(reg, "OD169 task-store SQLite ativo no caminho da tela", bool(encontrados), encontrados)
    if encontrados:
        nota(reg, "Bancos do runtime observados: " + json.dumps([os.path.relpath(p, base) for p in encontrados]))
    else:
        nota(reg, "Não há arquivo SQLite do task-store no runtime; sem integração daemon, OD169 não ficou provado por esta tela.")


def corrida_170(reg):
    reg["sem_sessao"] = True
    tools = mcp_call("collect_brief", {"artifactType": "website", "projectTitle": "Projeto Sintético P10"})
    valido = tools.get("view") == "brief-form" and tools.get("projectTitle") == "Projeto Sintético P10"
    ck(reg, "OD170 tools/call collect_brief retorna formulário de website", valido, {"view": tools.get("view"), "title": tools.get("projectTitle")})
    questions = tools.get("questionForm", {}).get("questions", [])
    ck(
        reg,
        "OD170 formulário expõe perguntas com ids estáveis",
        bool(questions) and all(q.get("id") for q in questions),
    )
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_estudio_sem_mcp_apps.png")
    nota(reg, "OD170 é acionado pelo MCP CLI, sem tela equivalente no Estúdio; a resposta interativa MCP Apps não foi renderizada.")


def corrida_171(reg):
    reg["sem_sessao"] = True
    draft = mcp_call("collect_brief", {"artifactType": "website", "projectTitle": "Projeto Sintético P10"})
    answers = {q["id"]: [q.get("defaultValue") or (q.get("options") or [{}])[0].get("value", "")]
               for q in draft.get("questionForm", {}).get("questions", [])}
    result = mcp_call("confirm_brief", {
        "briefDraftId": draft.get("briefDraftId"), "nonce": draft.get("nonce"), "answers": answers,
    })
    structured = result.get("structuredContent") or result
    ok = structured.get("view") == "brief-confirmed" and bool(structured.get("summary"))
    ck(reg, "OD171 tools/call confirma o rascunho coletado", ok, {"view": structured.get("view"), "summary": bool(structured.get("summary"))})
    texto = result.get("text", "")
    interno_oculto = (
        draft.get("briefDraftId") not in texto
        and draft.get("nonce") not in texto
    )
    ck(reg, "OD171 resumo não expõe id nem nonce internos", interno_oculto)
    nota(reg, "OD171 executado pelo MCP CLI; o OD não declara UI própria para a confirmação fora do recurso MCP Apps de OD170.")


def corrida_172(reg):
    reg["sem_sessao"] = True
    result = mcp_call("list_projects")
    projects = result if isinstance(result, list) else result.get("projetos", [])
    found = any(p.get("id") == P10.get("fixture") for p in projects or [])
    ck(reg, "OD172 list_projects inclui projeto da tela", found, len(projects or []))
    ck(reg, "OD172 chamada MCP usa catálogo de projetos", isinstance(projects, list))


def corrida_173(reg):
    reg["sem_sessao"] = True
    pid = P10.get("fixture")
    e_ref.pg.goto(e_ref.B + f"/#/criar/estudio/{pid}")
    e_ref.pg.wait_for_selector("textarea[aria-label='Pedido para o Estúdio']", timeout=20000)
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_contexto_ativo.png")
    result = mcp_call("get_active_context")
    ativo = (
        result.get("active") is True
        and result.get("projectId") == pid
        and result.get("fileName") == "index.html"
    )
    ck(reg, "OD173 contexto ativo acompanha o projeto aberto na tela", ativo, result)
    nota(reg, "OD173 foi chamado pelo MCP CLI enquanto o projeto e seu HTML estavam abertos na tela do Estúdio.")


def corrida_174(reg):
    reg["sem_sessao"] = True
    pid = P10.get("fixture")
    entry = "index.html"
    result = mcp_call("get_artifact", {"include": "shallow"})
    files = result.get("files") or []
    has_entry = any(x.get("name") == entry for x in files)
    active = result.get("usedActiveContext", {})
    valido = bool(pid and entry and has_entry and active.get("projectId") == pid)
    info = {"entryFile": result.get("entryFile"), "files": len(files), "active": active}
    ck(reg, "OD174 get_artifact resolve bundle pelo contexto ativo", valido, info)
    ck(reg, "OD174 bundle contém HTML sintético do projeto", any(
        "Marcador Sintético P10" in (x.get("content") or "") for x in files
    ))
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_projeto_artifact.png")


def corrida_175(reg):
    reg["sem_sessao"] = True
    pid = P10.get("fixture")
    result = mcp_call("get_project", {"project": pid})
    ck(reg, "OD175 get_project resolve id do projeto", result.get("id") == pid, result.get("id"))
    valid = (
        result.get("name") == "Projeto Sintético Lote P10"
        and isinstance(result.get("metadata"), dict)
    )
    ck(reg, "OD175 preserva nome sintético e metadados", valid, result.get("name"))


def corrida_176(reg):
    reg["sem_sessao"] = True
    entry = "index.html"
    result = mcp_call("get_file", {"path": entry, "offset": 0, "limit": 100})
    rows = result.get("content") or []
    content = "\n".join(row.get("text", "") for row in rows)
    ck(reg, "OD176 get_file devolve conteúdo do arquivo do Estúdio", bool(entry) and bool(content), {"path": entry, "linhas": len(rows)})
    ck(reg, "OD176 leitura contém marcador sintético", "Marcador Sintético P10" in content)


def corrida_177(reg):
    reg["sem_sessao"] = True
    result = mcp_call("search_files", {"query": "marcador sintético p10"})
    matches = result.get("matches") or result.get("results") or []
    encontrou = any(
        "Marcador Sintético P10" in (m.get("snippet") or "")
        for m in matches
    )
    ck(reg, "OD177 busca literal case-insensitive encontra o marcador", encontrou, len(matches))
    ck(reg, "OD177 resultado aponta o HTML do projeto", any(m.get("file") == "index.html" for m in matches))
    ck(reg, "OD177 busca registra o projeto ativo", result.get("usedActiveContext", {}).get("projectId") == P10.get("fixture"))


CORRIDAS_LOTE = [
    ("p10a", corrida_168), ("p10b", corrida_169), ("p10c", corrida_170),
    ("p10d", corrida_171), ("p10e", corrida_172), ("p10f", corrida_173),
    ("p10g", corrida_174), ("p10h", corrida_175), ("p10i", corrida_176),
    ("p10j", corrida_177),
]

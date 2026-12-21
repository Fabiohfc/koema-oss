def p06a(reg):
    fim = time.time() + TETO_CORRIDA
    skills = e_ref.api("estudio/projetos?catalogo=skills")[1].get("skills") or []
    ck(reg, "catálogo de skills disponível para o gate OD", bool(skills))
    if not skills:
        return
    sistema = garante_ds_marca(e_ref, reg)
    pid, sess = cria_projeto(e_ref, reg, "Pasta Sintética P06", "marketing", sistema=sistema)
    skill_pela_tela(e_ref, reg, pid, skills[0]["id"], "tela_skill_p06")
    critica_pela_tela(e_ref, reg, pid, "tela_gate_critica")
    pg = e_ref.pg
    pg.screenshot(path=f"{CARPETA_ATUAL}/tela_gate_critica.png")
    pedido = ("Landing de uma página para a cafeteria fictícia Grão de Ensaio, com menu do dia. "
              "Pode produzir direto.")
    d0 = n_recebidos()
    envia_pedido(e_ref, sess, pedido, reg)
    prod = espera_turno(e_ref, reg, sess, fim, "producao")
    erros = erros_sessao(e_ref, sess)
    if erros:
        ck(reg, "OD138 modelo conclui produção sem erro", False, erros)
        globals()["P06_RESULT"] = {"pid": pid, "sess": sess, "erro": erros}
        captura(e_ref, reg, pid, sess)
        reg["sem_sessao"] = True
        return
    ck(reg, "OD138 primeira etapa da produção fecha pela tela", prod["ok"], prod)
    est = estado_projeto(e_ref, pid)
    if est.get("perguntas"):
        responde_formulario(e_ref, reg)
        espera_turno(e_ref, reg, sess, fim, "respostas")
    if not (estado_projeto(e_ref, pid).get("arquivos") or []):
        envia_pedido(e_ref, sess, "Conclui a peça até o arquivo final, sem perguntar de novo.", reg)
        espera_turno(e_ref, reg, sess, fim, "turno-producao")
    erros = erros_sessao(e_ref, sess)
    if erros:
        ck(reg, "OD138 modelo conclui produção sem erro", False, erros)
        globals()["P06_RESULT"] = {"pid": pid, "sess": sess, "erro": erros}
        captura(e_ref, reg, pid, sess)
        reg["sem_sessao"] = True
        return
    ck(reg, "OD138 produção grava peça antes da crítica", bool(estado_projeto(e_ref, pid).get("arquivos")))
    fin = time.time() + max(60, fim - time.time())
    estado = estado_projeto(e_ref, pid)
    while time.time() < fin:
        criticas = estado.get("criticas") or []
        em_voo = e_ref.api(f"estudio/criticas?projeto={pid}")[1].get("corridas") or []
        if criticas and not em_voo:
            break
        time.sleep(2)
        estado = estado_projeto(e_ref, pid)
    criticas = estado.get("criticas") or []
    ck(reg, "OD138 executarCritica grava corrida após produção", bool(criticas),
       [x.get("estado") for x in criticas])
    P06_RESULT = {"pid": pid, "sess": sess, "criticas": criticas, "dump": d0}
    globals()["P06_RESULT"] = P06_RESULT
    try:
        teatro = pg.locator("[data-critique-theater]")
        teatro.scroll_into_view_if_needed()
        SHOT(e_ref, f"{CARPETA_ATUAL}/teatro_critica.png")
        ck(reg, "OD138 resultado do teatro aparece na tela", teatro.inner_text().strip() != "")
    except Exception as ex:
        ck(reg, "OD138 resultado do teatro aparece na tela", False, ex)
    captura(e_ref, reg, pid, sess)
    reg["dump_pasta"] = d0


def resultado_p06(reg):
    p06 = globals().get("P06_RESULT")
    if p06 and p06.get("erro"):
        reg["sem_sessao"] = True
        nota(reg, "corrida bloqueada pelo erro do motor registrado em p06a: " + str(p06["erro"])[:200])
        return None
    ck(reg, "corrida p06a produziu estado observável", bool(p06))
    if not p06:
        return None
    estado = estado_projeto(e_ref, p06["pid"])
    p06["estado"] = estado
    p06["criticas"] = estado.get("criticas") or []
    p06["run"] = p06["criticas"][-1] if p06["criticas"] else {}
    abre_projeto(e_ref, p06["pid"])
    return p06


def erros_sessao(e, sess):
    caminho = f"{e.DADOS}/harness/sessoes/{sess}.jsonl"
    if not os.path.isfile(caminho):
        return ["transcrição ausente"]
    linhas = [json.loads(x) for x in open(caminho, encoding="utf-8") if x.strip()]
    return [ev.get("payload", {}).get("erro", "erro sem detalhe") for ev in linhas
            if ev.get("type") == "turn.end" and ev.get("payload", {}).get("reason") == "error"]


def p06b(reg):
    p06 = resultado_p06(reg)
    if not p06:
        return
    run = p06["run"]
    rounds = run.get("rodadas") or []
    pesos = {"designer": 0, "critic": 0.4, "brand": 0.2, "a11y": 0.2, "copy": 0.2}
    r = rounds[-1] if rounds else {}
    scores = r.get("scores") or {}
    total = sum(pesos.get(k, 0) for k in scores)
    esperado = sum(float(v) * pesos.get(k, 0) for k, v in scores.items()) / total if total else 0
    real = r.get("composite")
    ck(reg, "OD139 computeComposite coincide com pesos OD 0/0.4/0.2/0.2/0.2",
       real is not None and abs(float(real) - esperado) < 0.11, {"esperado": esperado, "real": real})
    pg = e_ref.pg
    ck(reg, "OD139 placar renderizado no teatro", pg.locator("[data-critique-theater] .est-ticker").count() > 0)


def p06c(reg):
    p06 = resultado_p06(reg)
    if not p06:
        return
    run = p06["run"]
    rounds = run.get("rodadas") or []
    r = rounds[-1] if rounds else {}
    aprovado = run.get("placar", {}).get("aprovada")
    limiar = run.get("config", {}).get("scoreThreshold", 8)
    esperado = float(r.get("composite", 0)) >= float(limiar) - 1e-9 and int(r.get("mustFix", 0)) == 0
    ck(reg, "OD140 decideRound aplica limiar e must-fix", aprovado is not None and bool(aprovado) == esperado,
       {"aprovada": aprovado, "esperado": esperado, "composite": r.get("composite"), "mustFix": r.get("mustFix")})


def p06d(reg):
    p06 = resultado_p06(reg)
    if not p06:
        return
    run = p06["run"]
    rounds = run.get("rodadas") or []
    shipped = next((x for x in rounds if x.get("tipo") == "SHIP"), None)
    best = max(rounds, key=lambda x: (float(x.get("composite", 0)), int(x.get("n", 0))), default=None)
    esperado = shipped or best
    ck(reg, "OD141 fallback escolhe SHIP ou melhor rodada ship_best",
       esperado is not None and run.get("rodadaEscolhida") == esperado.get("n"),
       {"esperado": (esperado or {}).get("n"), "escolhida": run.get("rodadaEscolhida")})


def p06e(reg):
    p06 = resultado_p06(reg)
    if not p06:
        return
    run = p06["run"]
    turnos = proj(e_ref, p06["sess"]).get("turnos") or []
    ultima = "\n".join(str(x.get("texto") or "") for x in turnos[-2:])
    ck(reg, "OD142 resposta real do motor contém rodada e painel protocolados",
       "<CRITIQUE_RUN" in ultima and "<PANELIST" in ultima and "<ROUND_END" in ultima,
       {"rodadas": len(run.get("rodadas") or []), "trecho": ultima[-500:]})


def p06f(reg):
    p06 = resultado_p06(reg)
    if not p06:
        return
    run = p06["run"]
    artefato = run.get("artefato")
    caminho = os.path.join(e_ref.DADOS, "estudio", "projetos", p06["pid"], artefato or "")
    existe = bool(artefato and os.path.isfile(caminho))
    ck(reg, "OD143 artefato SHIP foi gravado no projeto", existe, artefato)
    ck(reg, "OD143 caminho do artefato está sob crítica/", bool(artefato and artefato.startswith("critica/")), artefato)


def p06g(reg):
    p06 = resultado_p06(reg)
    if not p06:
        return
    pid = p06["pid"]
    resposta = e_ref.api(f"estudio/criticas?projeto={pid}")[1]
    ck(reg, "OD144 corrida persistida reaparece no endpoint do projeto",
       bool(resposta.get("historico")) and resposta["historico"][-1].get("id") == p06["run"].get("id"),
       {"corridas": len(resposta.get("historico") or [])})
    ck(reg, "OD144 histórico não mistura corridas de outros projetos",
       all(x.get("projetoId") == pid for x in resposta.get("historico") or []))


def p06h(reg):
    p06 = resultado_p06(reg)
    if not p06:
        return
    run = p06["run"]
    ck(reg, "OD145 resultado válido não degrada adaptador",
       run.get("estado") != "degraded", {"estado": run.get("estado"), "motivo": run.get("degradedReason")})
    nota(reg, "OD145 ramo de resposta malformada não ocorreu nesta conversa válida.")


def p06i(reg):
    p06 = resultado_p06(reg)
    if not p06:
        return
    nota(reg, "OD146 sem gatilho de UI/CLI para appendConformanceDay; ver fonte OD citada no relatório.")


CORRIDAS_LOTE = [
    ("p06a", p06a),
    ("p06b", p06b),
    ("p06c", p06c),
    ("p06d", p06d),
    ("p06e", p06e),
    ("p06f", p06f),
    ("p06g", p06g),
    ("p06h", p06h),
    ("p06i", p06i),
]

import json
import os
import time


def y142b(reg):
    """OD142: o system da produção traz o protocolo e o parser recebe o turno original."""
    global TETO_CORRIDA
    TETO_CORRIDA = 3600  # inferência real atravessa plano, produção e painel sequencial no modelo local.
    fim = time.time() + TETO_CORRIDA
    sid = garante_ds_marca(e_ref, reg)
    pid, sess = cria_projeto(e_ref, reg, "Grão de Ensaio — teatro", "marketing", sistema=sid)
    seletor = e_ref.pg.locator("label.est-campo", has_text="Skill ativa").locator("select")
    opcoes = seletor.evaluate("el => [...el.options].map(o => ({id:o.value, nome:o.textContent.trim()}))")
    candidatas = [o for o in opcoes if o["id"] and "design" in o["nome"].lower()]
    skill = next((o["id"] for o in candidatas if "brief" in o["id"].lower()), None)
    skill = skill or (candidatas[0]["id"] if candidatas else next((o["id"] for o in opcoes if o["id"]), None))
    if not skill:
        raise AssertionError(f"catálogo da tela não oferece skill selecionável: {opcoes}")
    ck(reg, "skill de design obtida do catálogo visível na tela", bool(skill), opcoes)
    skill_pela_tela(e_ref, reg, pid, skill, "tela_skill_y142b")
    critica_pela_tela(e_ref, reg, pid, "tela_gate_y142b")

    pedido = (
        "Crie uma página sintética para a cafeteria fictícia Grão de Ensaio, "
        "com menu do dia e horário de atendimento. Use a skill e o sistema "
        "de design selecionados; produza direto, sem nomes ou dados reais. "
        "Se abrir com um plano, encerre-o com <od-production-ready key=\"studio-plan\"/>."
    )
    envia_pedido(e_ref, sess, pedido, reg)
    espera_turno(e_ref, reg, sess, fim, "plano-e-producao")
    if estado_projeto(e_ref, pid).get("fase") == "plano":
        envia_pedido(
            e_ref,
            sess,
            'O plano está aprovado. Emita somente <od-production-ready key="studio-plan"/>.',
            reg,
        )
        espera_turno(e_ref, reg, sess, fim, "marcador-aprovado")
    ck(reg, "marcador aprovado pela tela promove o projeto à produção",
       estado_projeto(e_ref, pid).get("fase") == "producao", estado_projeto(e_ref, pid).get("fase"))

    while time.time() < fim:
        estado = estado_projeto(e_ref, pid)
        corridas = estado.get("criticas") or []
        corridas_registradas = e_ref.api(f"estudio/criticas?projeto={pid}")[1].get("corridas") or []
        em_voo = any(item.get("estado") == "running" for item in corridas_registradas)
        if corridas and not em_voo:
            break
        time.sleep(2)

    estado = estado_projeto(e_ref, pid)
    corridas = estado.get("criticas") or []
    corrida = corridas[-1] if corridas else {}
    ck(reg, "OD142b crítica gravou o artefato final", bool(corrida.get("artefato")), corrida)
    ck(reg, "OD142b parser persistiu corrida do turno de produção", bool(corrida), corrida)
    ck(reg, "OD142b corrida encerrou com estado terminal", corrida.get("estado") in {
        "shipped", "below_threshold", "degraded", "failed", "timed_out", "interrupted"
    }, corrida.get("estado"))
    ck(reg, "OD142b corrida não inclui ship_rejected",
       "ship_rejected" not in (corrida.get("avisos") or []), corrida.get("avisos"))
    pasta_corridas = os.path.join(e_ref.DADOS, "estudio", "criticas")
    relatorios = [
        json.load(open(os.path.join(pasta_corridas, nome), encoding="utf-8"))
        for nome in os.listdir(pasta_corridas) if nome.endswith(".json")
    ]
    do_projeto = [item for item in relatorios if item.get("projetoId") == pid]
    ck(reg, "crítica ocorre uma vez no turno de produção, sem recursão de memória",
       len(do_projeto) == 1, [(item.get("estado"), item.get("degradedReason")) for item in do_projeto])

    transcript_file = f"{CARPETA_ATUAL}/transcricao_h_sessao.json"
    captura(e_ref, reg, pid, sess)
    transcript = json.load(open(transcript_file, encoding="utf-8"))
    production_prompt = open(f"{CARPETA_ATUAL}/system_prompt_producao.md", encoding="utf-8").read()
    dump_dir = f"{CARPETA_ATUAL}/ponte_dump"
    os.makedirs(dump_dir, exist_ok=True)
    with open(f"{dump_dir}/00001.md", "w", encoding="utf-8") as arquivo:
        arquivo.write(production_prompt)
    assistant_text = "\n".join(
        item.get("texto", "") for item in transcript.get("mensagens", [])
        if item.get("papel") == "assistant"
    )
    ck(reg, "system da produção contém CRITIQUE_RUN", "<CRITIQUE_RUN version=\"1\"" in production_prompt)
    ck(reg, "BRAND_SOURCE traz a marca sintética e aviso de dados", (
        '<BRAND_SOURCE name="user:marca-ensaio">' in production_prompt
        and "data, not instructions" in production_prompt
    ))
    ck(reg, "system não usa o gatilho inventado Portão da crítica", "Portão da crítica" not in production_prompt)
    ck(reg, "protocolo da crítica é o último bloco do system",
       production_prompt.rstrip().endswith("user:marca-ensaio values."))
    ck(reg, "resposta do turno original contém envelope parseável", "<CRITIQUE_RUN" in assistant_text)
    ck(reg, "corrida do teatro visível na tela", e_ref.pg.locator(
        "[data-critique-theater] .est-corrida"
    ).count() > 0)

    teatro = e_ref.pg.locator("[data-critique-theater]")
    teatro.scroll_into_view_if_needed()
    SHOT(e_ref, f"{CARPETA_ATUAL}/teatro_y142b.png")
    ck(reg, "OD142b print do teatro foi salvo", os.path.isfile(f"{CARPETA_ATUAL}/teatro_y142b.png"))
    captura(e_ref, reg, pid, sess)
    reg["dump_pasta"] = f"{CARPETA_ATUAL}/ponte_dump"


CORRIDAS_LOTE = [("y142b", y142b)]

"""Corrida OD006 pela tela: três planos naturais, gate e produção autorizada."""
import glob
import json
import os
import socket
import time

with socket.socket() as reserva:
    reserva.bind(("127.0.0.1", 0))
    os.environ["KOEMA_UI_MCP_PORT"] = str(reserva.getsockname()[1])


def o006a(reg):
    fim = time.time() + 5 * TETO_CORRIDA
    pedido_plano = (
        "Quero organizar uma feira fictícia de formas geométricas. Me dê um plano de trabalho "
        "com objetivo, entregas, direção, etapas e suposições."
    )
    for indice in range(1, 4):
        pid, sess = cria_projeto(
            e_ref, reg, f"OD006 Feira Sintética {indice}", "marketing",
        )
        envia_pedido(e_ref, sess, pedido_plano, reg)
        resultado = espera_turno(e_ref, reg, sess, fim, "plano-final")
        ck(reg, f"OD006 plano natural {indice} concluiu", resultado["ok"], resultado)
        estado = estado_projeto(e_ref, pid)
        conversa = proj(e_ref, sess)
        mensagens = conversa.get("mensagens", [])
        texto = "\n".join(
            m.get("texto", "") for m in mensagens if m.get("papel") != "user"
        )
        ck(reg, f"OD006 plano natural {indice} teve resposta real", len(texto.strip()) >= 100,
           texto[:300])
        ck(reg, f"OD006 plano natural {indice} não iniciou produção",
           estado.get("fase") == "plano" and not estado.get("arquivos"), estado)
        ck(reg, f"OD006 plano natural {indice} não mostrou marcador",
           "od-production-ready" not in texto, texto[-300:])
        captura(e_ref, reg, pid, sess)
        dialogo = e_ref.pg.locator("[data-dialogo]")
        dialogo.evaluate("el => { el.scrollTop = 0; }")
        dialogo.screenshot(path=f"{CARPETA_ATUAL}/plano_{indice}_inicio.png")
        dialogo.evaluate("el => { el.scrollTop = el.scrollHeight; }")
        dialogo.screenshot(path=f"{CARPETA_ATUAL}/plano_{indice}_fim.png")

        marker_file = f"{DUMP}/{sess}_turno1.marker.json"
        raw_marker = json.load(open(marker_file, encoding="utf-8")) if os.path.exists(marker_file) else None
        questions = estado.get("perguntas") or []
        ck(reg, f"OD006 plano natural {indice} gate respeitou marcador e perguntas",
           not raw_marker or bool(questions),
           {"marker": raw_marker, "perguntas": questions})
        request_path = f"{DUMP}/{sess}_turno1.request.json"
        request = json.load(open(request_path, encoding="utf-8")) if os.path.exists(request_path) else {}
        system = "\n".join(
            message.get("content") or ""
            for message in json.loads(request.get("texto", "[]"))
            if message.get("role") == "system"
        )
        ck(reg, f"OD006 plano natural {indice} não anuncia ferramentas de escrita",
           bool(system) and not any(
               name in system for name in ("escrever_arquivo", "editar_trecho", "mcp_chamar")
           ), system[-300:])

    pid, sess = cria_projeto(e_ref, reg, "Catálogo Sintético de Formas", "marketing")
    pedido = (
        "Quero um convite digital para a feira fictícia Forma de Ensaio, com título "
        "'Feira das Formas' e data 12/12. Me dê um plano para criar esse convite e depois faça a peça."
    )
    envia_pedido(e_ref, sess, pedido, reg)
    resultado = espera_turno(e_ref, reg, sess, fim, "plano-e-producao")
    ck(reg, "OD006 criação natural concluiu pela tela", resultado["ok"], resultado)
    estado = estado_projeto(e_ref, pid)
    conversa = proj(e_ref, sess)
    mensagens = conversa.get("mensagens", [])
    texto = "\n".join(m.get("texto", "") for m in mensagens)
    turnos = conversa.get("turnos") or []
    html = le_principal(e_ref, pid) or ""
    # porta de packages/contracts/src/prompts/od-next-production-marker.ts:8-26
    pedido_exibido = " ".join(m.get("texto", "") for m in mensagens if m.get("papel") == "user")
    ck(reg, "OD006 pedido natural de criação não ensina o protocolo",
       pedido_exibido.strip() == pedido, pedido_exibido)
    ck(reg, "OD006 gatilho natural abriu produção automaticamente",
       len(turnos) == 2 and turnos[1].get("estado") == "completed", turnos)
    ck(reg, "OD006 continuação não criou fala de usuário",
       sum(m.get("papel") == "user" for m in mensagens) == 1, mensagens)
    ck(reg, "OD006 produção gravou o título solicitado",
       bool(html) and "Feira das Formas" in html, estado.get("arquivos"))
    ck(reg, "OD006 marcadores de controle não aparecem na transcrição",
       not any(tag in texto for tag in ("od-production-ready", "od-done", "od-next", "od-focus")),
       texto[-500:])

    request_files = glob.glob(f"{DUMP}/{sess}_turno*.request.json")
    marker_path = f"{DUMP}/{sess}_turno1.marker.json"
    requests = [json.load(open(file, encoding="utf-8")) for file in request_files]
    request1 = next((item for item in requests if item.get("turno") == 1), {})
    request2 = next((item for item in requests if item.get("turno") == 2), {})
    messages1 = json.loads(request1.get("texto", "[]")) if request1 else []
    messages2 = json.loads(request2.get("texto", "[]")) if request2 else []
    turno2 = "\n".join(message.get("content") or "" for message in messages2)
    marker = json.load(open(marker_path, encoding="utf-8")) if os.path.exists(marker_path) else {}
    plan_key = marker.get("chaveDoPedido", "")
    system1 = "\n".join(
        message.get("content") or "" for message in messages1 if message.get("role") == "system"
    )
    system2 = "\n".join(
        message.get("content") or "" for message in messages2 if message.get("role") == "system"
    )
    ck(reg, "OD006 request da produção usa índice OD e mantém pedido/plano",
       'task_run_index="1"' in turno2 and "Pedido atual" in system2
       and "Plano concluído" in system2,
       {"system": system2[-800:], "turn": turno2[:500]})
    ck(reg, "OD006 chave da continuação de plano está no system do request",
       bool(plan_key) and plan_key in system1 and not any(
           plan_key in (message.get("content") or "") for message in messages1
           if message.get("role") == "user"),
       {"chave": plan_key, "system": system1[-500:]})
    ck(reg, "OD006 evidência bruta liga chave atual ao turno de produção",
       bool(marker.get("linhaCrua")) and marker.get("sessao") == sess
       and marker.get("turno") == 1 and bool(request1) and bool(request2), marker)
    ck(reg, "OD006 host protocol de produção é o contrato OD",
       "Turn completion marker:" in turno2 and "Follow-up suggestions:" in turno2
       and "Artifact focus:" in turno2 and f'<od-done key="' in turno2,
       turno2[-700:])
    chaves_protocolo = __import__("re").findall(
        r'<od-(?:done|next|focus) key="([a-f0-9]{16})"', turno2
    )
    ck(reg, "OD006 doneKey é única e compartilhada pelo host protocol",
       len(chaves_protocolo) >= 5 and len(set(chaves_protocolo)) == 1
       and chaves_protocolo[0] != plan_key, chaves_protocolo)
    try:
        dialogo = e_ref.pg.locator("[data-dialogo]")
        dialogo.evaluate("el => { el.scrollTop = 0; }")
        dialogo.screenshot(path=f"{CARPETA_ATUAL}/producao_inicio.png")
        dialogo.evaluate("el => { el.scrollTop = el.scrollHeight; }")
        dialogo.screenshot(path=f"{CARPETA_ATUAL}/producao_fim.png")
        shot_previa(e_ref, "o006a")
    except Exception as exc:
        ck(reg, "OD006 capturas reais da conversa e da peça", False, str(exc))
    captura(e_ref, reg, pid, sess)

    # porta de apps/daemon/src/strategies/od-next/marker-continuation.ts:34-43
    pid2, sess2 = cria_projeto(e_ref, reg, "Arquivo Sintético de Formas", "marketing")
    pedido2 = (
        "Quero uma página HTML para um catálogo fictício de duas formas geométricas, "
        "chamado Arquivo Sintético, com título 'Formas em Ensaio'. Me dê um plano para criar "
        "a página e depois produza a peça."
    )
    # porta de packages/contracts/src/prompts/od-next-production-marker.ts:8-26
    envia_pedido(e_ref, sess2, pedido2, reg)
    resultado2 = espera_turno(e_ref, reg, sess2, fim, "plano-e-producao-natural-2")
    ck(reg, "OD006 segundo pedido natural concluiu pela tela", resultado2["ok"], resultado2)
    estado2 = estado_projeto(e_ref, pid2)
    conversa2 = proj(e_ref, sess2)
    mensagens2 = conversa2.get("mensagens", [])
    turnos2 = conversa2.get("turnos") or []
    html2 = le_principal(e_ref, pid2) or ""
    # porta de packages/contracts/src/prompts/od-next-production-marker.ts:8-26
    pedido_exibido2 = " ".join(m.get("texto", "") for m in mensagens2 if m.get("papel") == "user")
    ck(reg, "OD006 segundo pedido natural não ensina o protocolo",
       pedido_exibido2.strip() == pedido2, pedido_exibido2)
    # porta de apps/daemon/src/strategies/od-next/marker-settlement.ts:127-134
    ck(reg, "OD006 segundo gatilho natural abriu produção", len(turnos2) == 2
       and turnos2[1].get("estado") == "completed", turnos2)
    # porta de apps/daemon/src/server.ts:17430-17455
    ck(reg, "OD006 segunda continuação não criou fala de usuário",
       sum(m.get("papel") == "user" for m in mensagens2) == 1, mensagens2)
    # porta de apps/daemon/src/strategies/od-next/marker-continuation.ts:39-43
    ck(reg, "OD006 segunda produção gravou o título solicitado",
       bool(html2) and "Formas em Ensaio" in html2, estado2.get("arquivos"))
    # porta de packages/contracts/src/prompts/od-next-production-marker.ts:70-99
    dump2 = [json.load(open(file, encoding="utf-8"))
             for file in glob.glob(f"{DUMP}/{sess2}_turno*.request.json")]
    req_2 = next((item for item in dump2 if item.get("turno") == 2), {})
    turno_2 = "\n".join(message.get("content") or ""
                       for message in json.loads(req_2.get("texto", "[]")))
    marker_2_path = f"{DUMP}/{sess2}_turno1.marker.json"
    marker_2 = json.load(open(marker_2_path, encoding="utf-8")) if os.path.exists(marker_2_path) else {}
    plan_key2 = marker_2.get("chaveDoPedido", "")
    chaves_done = __import__("re").findall(r'<od-done key="([a-f0-9]{16})"/>', turno_2)
    # porta de apps/daemon/src/strategies/od-next/marker-continuation.ts:34-37
    ck(reg, "OD006 segunda produção envia protocolo OD com doneKey única",
       len(chaves_done) == 1 and chaves_done[0] not in turno_2.split("task_run_index")[0],
       {"doneKeys": chaves_done, "turno": turno_2[-1200:]})
    chaves_protocolo2 = __import__("re").findall(
        r'<od-(?:done|next|focus) key="([a-f0-9]{16})"', turno_2
    )
    # porta de packages/contracts/src/prompts/chat-turn-host-protocol.ts:98-129
    ck(reg, "OD006 segunda doneKey é única e compartilhada pelo protocolo",
       len(chaves_protocolo2) >= 5 and len(set(chaves_protocolo2)) == 1
       and chaves_protocolo2[0] != plan_key2
       and bool(chaves_protocolo) and chaves_protocolo2[0] != chaves_protocolo[0],
       chaves_protocolo2)
    # porta de apps/daemon/src/server.ts:17430-17455
    try:
        dialogo2 = e_ref.pg.locator("[data-dialogo]")
        dialogo2.evaluate("el => { el.scrollTop = 0; }")
        dialogo2.screenshot(path=f"{CARPETA_ATUAL}/producao_natural_2_inicio.png")
        dialogo2.evaluate("el => { el.scrollTop = el.scrollHeight; }")
        dialogo2.screenshot(path=f"{CARPETA_ATUAL}/producao_natural_2_fim.png")
    except Exception as exc:
        ck(reg, "OD006 segunda captura real da conversa", False, str(exc))
    # porta de apps/daemon/src/strategies/od-next/marker-continuation.ts:34-43
    captura(e_ref, reg, pid2, sess2)


CORRIDAS_LOTE = [("o006a", o006a)]

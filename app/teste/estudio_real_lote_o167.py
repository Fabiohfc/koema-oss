"""Corrida o167: observa envio pela tela e confere task-store OD167 persistido."""
import hashlib
import json
import os
import sqlite3
import time


def cria_projeto(e, reg, nome, kind, sistema=None, legado=None):
    """Adapta o helper comum ao formulário da base 1.1.111."""
    ir_entrada(e)
    pg = e.pg
    campo_nome = pg.locator(
        "label.est-campo", has_text="Nome do projeto"
    ).locator("input")
    campo_nome.fill(nome)
    pg.locator("label.est-campo", has_text="O que vamos criar")\
        .locator("select").select_option(kind)
    if sistema:
        pg.locator("label.est-campo", has_text="Sistema de design")\
            .locator("select").select_option(sistema)
    if legado:
        pg.locator("label.est-campo", has_text="Composição do prompt")\
            .locator("select").select_option(legado)
    pg.get_by_role("button", name="Criar projeto", exact=True).click()
    pg.wait_for_function(
        "() => /^#\\/criar\\/estudio\\/[0-9a-f-]+$/.test(window.location.hash)",
        timeout=20000,
    )
    pid = re.search(r"#/criar/estudio/([0-9a-f-]+)", pg.url).group(1)
    pg.wait_for_selector("textarea[aria-label='Pedido para o Estúdio']", timeout=20000)
    sess = estado_projeto(e, pid)["sessao"]
    resultado = e.api("modelos/modo", {"conversa": sess, "modo": MOTOR})
    ck(reg, f"modo da conversa fixado em {MOTOR}", resultado[0] == 200,
       (resultado[1].get("feito") or resultado[1]))
    G[nome] = {"pid": pid, "sess": sess}
    return pid, sess


def o167a(reg):
    nome = "Projeto Sintético O167"
    pedido = (
        "Crie uma página simples para uma cafeteria fictícia chamada Grão de Ensaio, "
        "com menu curto e horário de visita."
    )
    pid, sess = cria_projeto(e_ref, reg, nome, "prototype")
    project_dir = os.path.join(e_ref.DADOS, "estudio", "projetos", pid)
    os.makedirs(project_dir, exist_ok=True)
    with open(os.path.join(project_dir, "index.html"), "w", encoding="utf-8") as output:
        output.write("<!doctype html><title>Grão de Ensaio</title><main>Conteúdo sintético congelável.</main>")
    pg = e_ref.pg
    antes_turnos = len(proj(e_ref, sess).get("turnos") or [])
    antes_motor = n_recebidos()
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_entrada.png")
    pg.locator("textarea[aria-label='Pedido para o Estúdio']").fill(pedido)
    with pg.expect_response(
        lambda r: "/api/k/estudio/enviar" in r.url and r.request.method == "POST",
        timeout=30000,
    ) as resposta:
        pg.get_by_role("button", name="Enviar pedido", exact=True).click()
    corpo = resposta.value.json()
    ck(reg, "OD167 envio real pela tela foi aceito", resposta.value.status == 200, {
        "http": resposta.value.status,
        "campos": sorted(corpo),
    })
    fim = time.time() + TETO_CORRIDA
    resultado = espera_turno(e_ref, reg, sess, fim, "OD167")
    ck(reg, "OD167 turno da tela terminou", resultado["ok"]
       and resultado["turnos"] > antes_turnos, resultado)
    ck(reg, "OD167 pedido chegou ao motor nesta corrida", n_recebidos() > antes_motor, {
        "dumps_antes": antes_motor,
        "dumps_depois": n_recebidos(),
    })
    falas = falas_user(sess)
    ck(reg, "OD167 tela enviou o texto sintético", pedido in "\n".join(falas), falas[:2])
    estado = estado_projeto(e_ref, pid)
    tarefa = estado.get("strategyTaskExecution")
    decisao = estado.get("odNextRolloutDecision")
    ck(reg, "OD167 task-store real e rollout ativo observados", bool(
        tarefa and decisao and decisao.get("effectiveMode") == "active"
    ), {
        "strategyTaskExecution": tarefa,
        "odNextRolloutDecision": decisao,
    })
    identidade = (tarefa or {}).get("frozenInputIdentity") or {}
    task_id = (tarefa or {}).get("taskExecutionId")
    manifesto = os.path.join(
        e_ref.DADOS, "estudio", "task-input-snapshots", str(task_id), "manifest.json"
    )
    manifesto_sha = hashlib.sha256(open(manifesto, "rb").read()).hexdigest() if os.path.isfile(manifesto) else None
    store_path = os.path.join(e_ref.DADOS, "estudio", "estrategias", "task-store.sqlite")
    store_sha = None
    task_row = None
    if os.path.isfile(store_path) and task_id:
        with sqlite3.connect(f"file:{store_path}?mode=ro", uri=True) as db:
            row = db.execute(
                "SELECT frozen_input_identity_json, initial_run_id, created_at "
                "FROM strategy_task_executions "
                "WHERE task_execution_id = ?",
                (task_id,),
            ).fetchone()
        if row:
            store_sha = json.loads(row[0]).get("taskInputManifestSha256")
            task_row = {"initial_run_id": row[1], "created_at": row[2]}
        destino_db = os.path.join(CARPETA_ATUAL, "task-store.sqlite")
        with sqlite3.connect(store_path) as origem, sqlite3.connect(destino_db) as copia:
            origem.backup(copia)
    ck(reg, "OD167 manifesto congelado bate com SHA do SQLite", bool(
        manifesto_sha and manifesto_sha == identidade.get("taskInputManifestSha256")
        and manifesto_sha == store_sha
    ), {
        "manifesto": manifesto,
        "sha256_manifesto": manifesto_sha,
        "sha256_tarefa": identidade.get("taskInputManifestSha256"),
        "sha256_sqlite": store_sha,
        "sqlite_prova": os.path.join(CARPETA_ATUAL, "task-store.sqlite"),
    })
    response = e_ref.api(f"h/sessao?id={sess}&desde=0")[1]
    events = response.get("eventos") or []
    start_event = next((event for event in events if event.get("type") == "turn.start"), None)
    run_id = (start_event or {}).get("payload", {}).get("run_id")
    ck(reg, "OD167 initialRunId é o run_id persistido em turn.start", bool(
        task_row and start_event and task_row["initial_run_id"] == run_id
    ), {"initialRunId": (task_row or {}).get("initial_run_id"), "run_id": run_id})
    event_time = (start_event or {}).get("ts")
    if isinstance(event_time, str):
        try:
            from datetime import datetime
            event_time = int(datetime.fromisoformat(event_time.replace("Z", "+00:00")).timestamp() * 1000)
        except ValueError:
            event_time = None
    ck(reg, "OD167 preparo SQLite antecede turn.start pelos timestamps do estado", bool(
        task_row and isinstance(event_time, (int, float)) and task_row["created_at"] <= event_time
    ), {"preparacao_created_at": (task_row or {}).get("created_at"), "turn_start_ts": event_time})
    manifest_data = json.load(open(manifesto, encoding="utf-8")) if os.path.isfile(manifesto) else {}
    frozen_files = manifest_data.get("files") or []
    ck(reg, "OD167 manifesto congela arquivo real e perfil prototype", bool(
        frozen_files and frozen_files[0].get("sha256")
        and manifest_data.get("requestInputFacts", {}).get("attachments")
        and manifest_data.get("taskConfiguration", {}).get("taskType") == "prototype"
    ), {"files": frozen_files, "taskType": manifest_data.get("taskConfiguration", {}).get("taskType")})
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_envio_resultado.png")
    captura(e_ref, reg, pid, sess)


CORRIDAS_LOTE = [("o167a", o167a)]

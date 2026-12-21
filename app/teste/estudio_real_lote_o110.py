"""OD110: cria e altera um HTML pela tela, aprovando cada escrita do Estúdio."""
import hashlib
import json
import os
import re
import time


def cria_projeto_o110(e, reg):
    ir_entrada(e)
    pg = e.pg
    nome = pg.locator(
        "label.est-campo", has_text="Nome do projeto"
    ).locator("input")
    nome.fill("Projeto Sintético OD110")
    pg.locator("label.est-campo", has_text="O que vamos criar")\
        .locator("select").select_option("prototype")
    pg.get_by_role("button", name="Criar projeto", exact=True).click()
    pg.wait_for_function(
        "() => /^#\\/criar\\/estudio\\/[0-9a-f-]+$/.test(window.location.hash)",
        timeout=20000,
    )
    pid = re.search(r"#/criar/estudio/([0-9a-f-]+)", pg.url).group(1)
    pg.wait_for_selector("textarea[aria-label='Pedido para o Estúdio']", timeout=20000)
    sess = estado_projeto(e, pid)["sessao"]
    status, body = e.api("modelos/modo", {"conversa": sess, "modo": MOTOR})
    ck(reg, f"motor fixado em {MOTOR}", status == 200, body)
    return pid, sess


def verifica_versao(reg, root, content, sequencia, prompt_source):
    index_path = os.path.join(
        root, ".versions", hashlib.sha256(b"index.html").hexdigest(), "index.json"
    )
    index = json.load(open(index_path, encoding="utf-8")) if os.path.isfile(index_path) else []
    arquivo = os.path.join(root, "index.html")
    bytes_reais = open(arquivo, "rb").read() if os.path.isfile(arquivo) else b""
    digest = hashlib.sha256(bytes_reais).hexdigest()
    escritas_agente = [item for item in index if item.get("currentSnapshot") is False]
    digests_validos = []
    for item in escritas_agente:
        blob = os.path.join(os.path.dirname(index_path), f"{item.get('id', '')}.bin")
        blob_bytes = open(blob, "rb").read() if os.path.isfile(blob) else b""
        digest_blob = hashlib.sha256(blob_bytes).hexdigest()
        digests_validos.append(
            item.get("sha256") == digest_blob
            and item.get("bytes") == len(blob_bytes)
            and item.get("promptSource") == prompt_source
            and item.get("source") == "ai"
        )
    entrada = escritas_agente[-1] if escritas_agente else {}
    blob = os.path.join(os.path.dirname(index_path), f"{entrada.get('id', '')}.bin")
    blob_bytes = open(blob, "rb").read() if os.path.isfile(blob) else b""
    ck(reg, f"OD110 escrita {sequencia}: cartão aprovado", APROV.get(reg["sess"], 0) >= sequencia,
       {"aprovacoes": APROV.get(reg["sess"], 0)})
    ck(reg, f"OD110 escrita {sequencia}: arquivo e blob correspondem ao conteúdo real",
       bytes_reais == content.encode("utf-8") and blob_bytes == bytes_reais
       and all(digests_validos),
       {"arquivo": arquivo, "bytes": len(bytes_reais)})
    ck(reg, f"OD110 escrita {sequencia}: versão contém origem, sha e promptSource",
       entrada.get("sha256") == digest and entrada.get("promptSource") == prompt_source
       and len(escritas_agente) >= sequencia
       and entrada.get("bytes") == len(bytes_reais),
       {"id": entrada.get("id"), "sha256": entrada.get("sha256"),
        "promptSource": entrada.get("promptSource"), "bytes": entrada.get("bytes"),
        "escritas_agente": len(escritas_agente), "blobs_sha_validos": all(digests_validos)})


def o110a(reg):
    pid, sess = cria_projeto_o110(e_ref, reg)
    reg["sess"] = sess
    root = os.path.join(e_ref.DADOS, "estudio", "projetos", pid)
    os.makedirs(root, exist_ok=True)
    pg = e_ref.pg
    antes_turnos = len(proj(e_ref, sess).get("turnos") or [])
    antes_motor = n_recebidos()
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_inicial.png")
    primeiro = (
        "Crie index.html para uma cafeteria inteiramente fictícia chamada Grão de Ensaio. "
        "Inclua título, menu curto e horário. Use conteúdo sintético."
    )
    pg.locator("textarea[aria-label='Pedido para o Estúdio']").fill(primeiro)
    with pg.expect_response(
        lambda r: "/api/k/estudio/enviar" in r.url and r.request.method == "POST",
        timeout=30000,
    ) as resposta:
        pg.get_by_role("button", name="Enviar pedido", exact=True).click()
    ck(reg, "OD110 primeiro pedido enviado pela tela", resposta.value.status == 200,
       {"http": resposta.value.status})
    resultado1 = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA, "OD110-criacao")
    ck(reg, "OD110 primeira escrita terminou sem erro", resultado1["ok"]
       and resultado1["turnos"] > antes_turnos, resultado1)
    content1 = open(os.path.join(root, "index.html"), encoding="utf-8").read() \
        if os.path.isfile(os.path.join(root, "index.html")) else ""
    verifica_versao(reg, root, content1, 1, "ai")
    if content1:
        antes = len(proj(e_ref, sess).get("turnos") or [])
        segundo = (
            "Altere index.html: mantenha a página e o menu, mas acrescente uma seção "
            "'Visita' com horário fictício de terça a sábado, das 8h às 16h."
        )
        pg.locator("textarea[aria-label='Pedido para o Estúdio']").fill(segundo)
        with pg.expect_response(
            lambda r: "/api/k/estudio/enviar" in r.url and r.request.method == "POST",
            timeout=30000,
        ) as resposta2:
            pg.get_by_role("button", name="Enviar pedido", exact=True).click()
        ck(reg, "OD110 pedido de alteração enviado pela tela", resposta2.value.status == 200,
           {"http": resposta2.value.status})
        resultado2 = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA, "OD110-alteracao")
        ck(reg, "OD110 segunda escrita terminou sem erro", resultado2["ok"]
           and resultado2["turnos"] > antes, resultado2)
        content2 = open(os.path.join(root, "index.html"), encoding="utf-8").read() \
            if os.path.isfile(os.path.join(root, "index.html")) else ""
        verifica_versao(reg, root, content2, 2, "ai")
        ck(reg, "OD110 snapshot antes da escrita de agente preserva versão anterior",
           any(v.get("currentSnapshot") is True and v.get("sha256") == hashlib.sha256(
               content1.encode("utf-8")).hexdigest() for v in json.load(open(
                   os.path.join(root, ".versions", hashlib.sha256(b"index.html").hexdigest(),
                                "index.json"), encoding="utf-8"))),
           "snapshot exigido ao sobrescrever arquivo existente")
    ck(reg, "OD110 pedido chegou ao motor", n_recebidos() > antes_motor,
       {"dumps_antes": antes_motor, "dumps_depois": n_recebidos()})
    ck(reg, "OD110 nenhuma escrita no turno terminou em erro",
       resultado1.get("ok") and (not content1 or resultado2.get("ok")),
       {"primeira": resultado1, "segunda": resultado2 if content1 else None})
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_final.png")
    captura(e_ref, reg, pid, sess)


CORRIDAS_LOTE = [("o110a", o110a)]

"""Corrida O178: o motor lista arquivos sintéticos do projeto pela ferramenta MCP."""
import json
import os
import time


def o178a(reg):
    nome = "Projeto Sintético O178"
    pedido = (
        "Chame mcp_chamar com servidor \"estudio\" e ferramenta \"list_files\" "
        "(não use estudio_listar) para listar todos os arquivos do meu projeto, "
        "incluindo subpastas. Não crie nem altere arquivos; resuma os nomes e "
        "tamanhos que a ferramenta devolver."
    )
    ir_entrada(e_ref)
    pg = e_ref.pg
    pg.locator("label.est-campo", has_text="Nome do projeto").locator("input").fill(nome)
    pg.locator("label.est-campo", has_text="O que vamos criar")\
        .locator("select").select_option("prototype")
    pg.get_by_role("button", name="Criar projeto", exact=True).click()
    pg.wait_for_function(
        "() => /^#\\/criar\\/estudio\\/[0-9a-f-]+$/.test(window.location.hash)",
        timeout=20000,
    )
    pid = re.search(r"#/criar/estudio/([0-9a-f-]+)", pg.url).group(1)
    pg.wait_for_selector("textarea[aria-label='Pedido para o Estúdio']", timeout=20000)
    sess = estado_projeto(e_ref, pid)["sessao"]
    modo = e_ref.api("modelos/modo", {"conversa": sess, "modo": MOTOR})
    ck(reg, f"modo da conversa fixado em {MOTOR}", modo[0] == 200,
       (modo[1].get("feito") or modo[1]))
    G[nome] = {"pid": pid, "sess": sess}
    project_dir = os.path.join(e_ref.DADOS, "estudio", "projetos", pid)
    arquivos_esperados = {
        "index.html": "<!doctype html><title>Grão de Ensaio</title>",
        "notas.txt": "Cardápio inteiramente sintético.",
        "catalogo/menu.md": "# Menu\nCoado de ensaio.",
    }
    for relativo, conteudo in arquivos_esperados.items():
        destino = os.path.join(project_dir, relativo)
        os.makedirs(os.path.dirname(destino), exist_ok=True)
        with open(destino, "w", encoding="utf-8") as output:
            output.write(conteudo)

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
    ck(reg, "OD178 envio real pela tela aceito", resposta.value.status == 200,
       {"http": resposta.value.status})

    fim = time.time() + TETO_CORRIDA
    resultado = espera_turno(e_ref, reg, sess, fim, "OD178")
    ck(reg, "OD178 turno da tela terminou sem erro",
       resultado["ok"] and resultado["turnos"] > antes_turnos, resultado)
    ck(reg, "OD178 pedido chegou ao motor nesta corrida",
       n_recebidos() > antes_motor,
       {"dumps_antes": antes_motor, "dumps_depois": n_recebidos()})
    ck(reg, "OD178 texto solicitado chegou à conversa",
       pedido in "\n".join(falas_user(sess)), falas_user(sess)[:3])

    estado = e_ref.api(f"h/sessao?id={sess}&desde=0")[1]
    eventos = estado.get("eventos") or []
    comecos = [
        evento for evento in eventos
        if evento.get("type") == "tool.start"
        and evento.get("payload", {}).get("name") == "mcp_chamar"
        and evento.get("payload", {}).get("args", {}).get("servidor") == "estudio"
        and evento.get("payload", {}).get("args", {}).get("ferramenta") == "list_files"
        # sem project, o porte usa o projeto ativo (mcp/index.mjs:234-246); o resultado é conferido abaixo
        and evento.get("payload", {}).get("args", {}).get("argumentos", {}).get("project") in (pid, None)
    ]
    ids_chamada = {evento.get("payload", {}).get("call_id") for evento in comecos}
    fins = [
        evento for evento in eventos
        if evento.get("type") == "tool.end"
        and evento.get("payload", {}).get("call_id") in ids_chamada
        and evento.get("payload", {}).get("ok") is True
    ]
    saida = "\n".join(evento.get("payload", {}).get("saida", "") for evento in fins)
    ck(reg, "OD178 list_files devolveu o projeto deste ensaio", bool(fins) and pid in saida, saida[:300])
    ck(reg, "OD178 MCP list_files teve tool.start e tool.end bem-sucedido",
       bool(comecos and fins), {"starts": len(comecos), "ends_ok": len(fins)})

    nomes_no_disco = sorted(
        os.path.relpath(os.path.join(base, arquivo), project_dir).replace(os.sep, "/")
        for base, _, nomes in os.walk(project_dir)
        for arquivo in nomes
    )
    arquivos_batem = all(
        nome_arquivo in saida
        and str(os.path.getsize(os.path.join(project_dir, nome_arquivo))) in saida
        for nome_arquivo in nomes_no_disco
    )
    ck(reg, "OD178 resultado MCP contém nomes e tamanhos conferidos no disco",
       bool(nomes_no_disco) and arquivos_batem,
       {"disco": [
           {"name": arquivo,
            "size": os.path.getsize(os.path.join(project_dir, arquivo))}
           for arquivo in nomes_no_disco
       ], "saida_mcp": saida[:1200]})
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_resultado.png")
    captura(e_ref, reg, pid, sess)


CORRIDAS_LOTE = [("o178a", o178a)]

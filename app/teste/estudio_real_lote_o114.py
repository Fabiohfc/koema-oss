"""OD114: cria HTML pelo motor e salva edição pelo editor manual da tela."""
import hashlib
import json
import os
import re
import time


def o114a(reg):
    ir_entrada(e_ref)
    pg = e_ref.pg
    campo = pg.locator("label.est-campo", has_text="Nome do projeto").locator("input")
    campo.fill("Projeto Sintético OD114")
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
    status, body = e_ref.api("modelos/modo", {"conversa": sess, "modo": MOTOR})
    ck(reg, f"motor fixado em {MOTOR}", status == 200, body)
    root = os.path.join(e_ref.DADOS, "estudio", "projetos", pid)
    antes_turnos = len(proj(e_ref, sess).get("turnos") or [])
    antes_motor = n_recebidos()
    pedido = (
        "Crie index.html para a cafeteria fictícia Grão de Ensaio, com título, "
        "menu curto e horário. Todo o conteúdo deve ser sintético."
    )
    pg.locator("textarea[aria-label='Pedido para o Estúdio']").fill(pedido)
    with pg.expect_response(
        lambda r: "/api/k/estudio/enviar" in r.url and r.request.method == "POST",
        timeout=30000,
    ) as resposta:
        pg.get_by_role("button", name="Enviar pedido", exact=True).click()
    ck(reg, "OD114 pedido enviado pela tela", resposta.value.status == 200,
       {"http": resposta.value.status})
    turno = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA, "OD114-criacao")
    ck(reg, "OD114 turno do modelo termina sem erro", turno["ok"]
       and turno["turnos"] > antes_turnos, turno)
    arquivo = os.path.join(root, "index.html")
    criado = open(arquivo, encoding="utf-8").read() if os.path.isfile(arquivo) else ""
    ck(reg, "OD114 arquivo HTML gravado pelo turno", bool(criado), {"bytes": len(criado)})
    ck(reg, "OD114 pedido chegou ao motor drael-v2", n_recebidos() > antes_motor,
       {"dumps_antes": antes_motor, "dumps_depois": n_recebidos()})

    req = {"capturado": False, "status": None, "body": None}
    frame = pg.frame_locator("iframe[title^='Prévia']")
    pg.get_by_role("button", name="Edição manual", exact=True).click()
    # o modo liga por postMessage (ponteEstudio.ts:960-961); só depois o clique vira edição
    frame.locator("html[data-od-edit-mode]").wait_for(state="attached", timeout=15000)
    editable = frame.locator("[data-od-editing='true']")
    candidatos = frame.locator("h1, h2, h3, p, li, a, span, button")
    escolhido = None
    for i in range(min(candidatos.count(), 6)):
        alvo = candidatos.nth(i)
        try:
            alvo.click(timeout=5000)
            editable.wait_for(timeout=3000)
            escolhido = i
            break
        except Exception:
            continue
    ck(reg, "OD114 a tela abriu edição manual num texto da prévia", escolhido is not None,
       {"candidato": escolhido, "total": candidatos.count()})
    editable.fill("Grão de Ensaio — edição manual")
    editable.press("Enter")
    pg.wait_for_function(
        "() => Array.from(document.querySelectorAll('.est-artefato-toolbar button'))"
        ".some(b => b.textContent.trim() === 'Salvar versão' && !b.disabled)",
        timeout=10000,
    )
    def eh_post(r):
        if "/api/k/estudio/files/versions" not in r.url or r.request.method != "POST":
            return False
        req["capturado"] = True
        try:
            req["body"] = r.request.post_data_json
            req["status"] = r.status
        except Exception:
            pass
        return True
    with pg.expect_response(eh_post, timeout=30000):
        pg.get_by_role("button", name="Salvar versão", exact=True).click()
    conteudo_salvo = open(arquivo, encoding="utf-8").read() if os.path.isfile(arquivo) else ""
    index_path = os.path.join(
        root, ".versions", hashlib.sha256(b"index.html").hexdigest(), "index.json"
    )
    index = json.load(open(index_path, encoding="utf-8")) if os.path.isfile(index_path) else []
    manual = [v for v in index if v.get("source") == "manual"]
    ultima = manual[-1] if manual else {}
    digest = hashlib.sha256(conteudo_salvo.encode("utf-8")).hexdigest()
    ck(reg, "OD114 POST manual capturado do clique da tela", req["capturado"]
       and req["status"] == 200 and isinstance(req["body"], dict)
       and isinstance(req["body"].get("conteudo"), str)
       and req["body"].get("promptSource") == "manual", req)
    ck(reg, "OD114 versão manual no disco contém origem, SHA e current", bool(
        ultima and ultima.get("promptSource") == "manual" and ultima.get("current") is True
        and ultima.get("sha256") == digest
        and open(os.path.join(os.path.dirname(index_path), ultima.get("id", "") + ".bin"),
                 "rb").read() == conteudo_salvo.encode("utf-8")
    ), {"source": ultima.get("source"), "promptSource": ultima.get("promptSource"),
        "current": ultima.get("current"), "sha256": ultima.get("sha256"),
        "sha256_arquivo": digest})
    ck(reg, "OD114 arquivo de trabalho contém o conteúdo salvo pela tela",
       bool(conteudo_salvo) and conteudo_salvo == req.get("body", {}).get("conteudo"),
       {"bytes": len(conteudo_salvo), "sha256": digest})
    ck(reg, "OD114 origem manual persistida", ultima.get("source") == "manual", ultima)
    # o salvo é o arquivo do modelo com a edição: nada do runtime da prévia pode vazar
    # (OD salva por patch na fonte, edit-mode/source-patches.ts:109 applyManualEditPatch)
    import re as _re
    vazou = sorted(set(_re.findall(r"data-od-[a-z-]+", conteudo_salvo)) - set(_re.findall(r"data-od-[a-z-]+", criado)))
    scripts = (len(_re.findall(r"<script\b", criado)), len(_re.findall(r"<script\b", conteudo_salvo)))
    ck(reg, "OD114 arquivo salvo não leva atributo nem script do runtime da prévia",
       bool(conteudo_salvo) and not vazou and scripts[1] == scripts[0],
       {"atributos_novos": vazou, "scripts_antes_depois": scripts})
    ck(reg, "OD114 arquivo salvo traz o texto editado", "Grão de Ensaio — edição manual" in conteudo_salvo,
       {"bytes_antes": len(criado), "bytes_depois": len(conteudo_salvo)})
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_final.png")
    captura(e_ref, reg, pid, sess)


CORRIDAS_LOTE = [("o114a", o114a)]

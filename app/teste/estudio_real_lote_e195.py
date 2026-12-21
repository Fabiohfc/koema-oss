import json
import time


def semeia_lote(e):
    return None


def e195a(reg):
    pg = e_ref.pg
    nome = "Rotina sintética E195"
    pedido = (
        "Crie e grave index.html para a Casa de Ensaio, cafeteria totalmente fictícia. "
        "Inclua menu com coado de laranja, pão de milho e horário de visita; escolha defaults "
        "razoáveis, conclua sem perguntas e grave o arquivo pelo MCP do Estúdio."
    )
    token = pg.locator('meta[name="koema-token"]').get_attribute("content")
    criado = pg.evaluate("""async ({ name, prompt, token }) => {
      const response = await fetch('/api/routines', { method: 'POST',
        headers: { 'content-type': 'application/json', 'x-koema-token': token },
        body: JSON.stringify({ name, prompt, schedule: { kind: 'hourly', minute: 47 },
          target: { mode: 'create_each_run' } }) });
      return { status: response.status, body: await response.json() };
    }""", {"name": nome, "prompt": pedido, "token": token})
    rotina = (criado.get("body") or {}).get("routine") or {}
    ck(reg, "a rota HTTP cria a rotina sintética", criado.get("status") == 201 and bool(rotina.get("id")), criado)
    if not rotina.get("id"):
        return
    rotina_id = rotina["id"]
    modo = e_ref.api("modelos/modo", {"modo": MOTOR})
    ck(reg, "perfil de ensaio fixa o modelo confirmado pela ponte",
       modo[0] == 200 and modo[1].get("modo") == MOTOR, modo[1])
    iniciado = pg.evaluate("""async ({ id, token }) => {
      const response = await fetch('/api/routines/' + encodeURIComponent(id) + '/run', {
        method: 'POST', headers: { 'x-koema-token': token } });
      return { status: response.status, body: await response.json() };
    }""", {"id": rotina_id, "token": token})
    corpo_run = iniciado.get("body") or {}
    run = corpo_run.get("run") or {}
    project_id = corpo_run.get("projectId") or run.get("projectId")
    sessao = corpo_run.get("conversationId") or run.get("conversationId")
    ck(reg, "a rota inicia run manual e devolve projeto e sessão", iniciado.get("status") == 202
       and bool(project_id and sessao), iniciado)
    if not project_id or not sessao:
        return
    prazo = time.time() + TETO_CORRIDA
    terminal = None
    while time.time() < prazo:
        resposta = pg.evaluate("""async ({ id, token }) => {
          const response = await fetch('/api/routines/' + encodeURIComponent(id) + '/runs?limit=1',
            { headers: { 'x-koema-token': token } });
          return { status: response.status, body: await response.json() };
        }""", {"id": rotina_id, "token": token})
        runs = (resposta.get("body") or {}).get("runs") or []
        if runs and runs[0].get("status") not in ("running", "queued"):
            terminal = runs[0]
            break
        time.sleep(2)
    ck(reg, "a execução termina como succeeded", bool(terminal and terminal.get("status") == "succeeded"), terminal)
    estado = estado_projeto(e_ref, project_id)
    arquivos = estado.get("arquivos") or []
    ck(reg, "a execução autônoma grava index.html sem erro", "index.html" in arquivos
       and not estado.get("erro"), {"fase": estado.get("fase"), "erro": estado.get("erro"), "arquivos": arquivos})
    ck(reg, "sessão comum do perfil de ensaio aceita consulta MCP sem exceção", "mcpAutonomo is not a function"
       not in json.dumps(proj(e_ref, sessao), ensure_ascii=False))
    ck(reg, "run terminou sem cartão de aprovação", APROV.get(sessao, 0) == 0, APROV.get(sessao, 0))
    pg.goto(e_ref.B + "/#/conversa/" + sessao)
    pg.wait_for_timeout(1500)
    SHOT(e_ref, f"{CARPETA_ATUAL}/e195_conversa_autonoma.png")
    captura(e_ref, reg, project_id, sessao, fases=())


CORRIDAS_LOTE = [("e195a", e195a)]

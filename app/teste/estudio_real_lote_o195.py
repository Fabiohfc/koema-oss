import os
import pty
import re
import select
import socket
import subprocess
import time
from datetime import datetime


def semeia_lote(e):
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        porta = listener.getsockname()[1]
    if porta in (T.PONTE, T.MOTOR, T.CDP):
        raise RuntimeError("porta efêmera do MCP colidiu com as portas exclusivas do lote")
    os.environ["KOEMA_UI_MCP_PORT"] = str(porta)


def chama_cli(args, token):
    entrada = os.environ.copy()
    entrada["KOEMA_ESTUDIO_API_URL"] = T.B
    entrada["KOEMA_ESTUDIO_API_TOKEN"] = token
    script_path = os.path.join(RAIZ, "scripts", "koema-estudio.mjs")
    master, slave = pty.openpty()
    processo = subprocess.Popen(["node", script_path, *args], stdin=slave,
        stdout=slave, stderr=slave, cwd=RAIZ, env=entrada, close_fds=True)
    os.close(slave)
    saida = bytearray()
    aprovado = False
    prazo = time.time() + 60
    while processo.poll() is None and time.time() < prazo:
        prontos, _, _ = select.select([master], [], [], 0.2)
        if not prontos:
            continue
        try:
            trecho = os.read(master, 4096)
        except OSError:
            break
        saida.extend(trecho)
        if not aprovado and b"confirmar? [s/N]" in saida:
            os.write(master, b"s\n")
            aprovado = True
    if processo.poll() is None:
        processo.kill()
        processo.wait()
        codigo = 124
    else:
        codigo = processo.returncode
    os.close(master)
    return type("Resultado", (), {
        "returncode": codigo,
        "stdout": saida.decode("utf-8", errors="replace"),
        "stderr": "",
    })()


def o195a(reg):
    pg = e_ref.pg
    nome = "Rotina sintética O195"
    pedido = (
        "Crie e grave index.html para a cafeteria fictícia Grão de Ensaio: uma página de menu responsiva, "
        "com coado experimental, croissant de cardamomo e bolo de fubá. Escolha direção visual coerente, "
        "escreva conteúdo completo e adote padrões razoáveis sem perguntar."
    )
    minuto = (datetime.now().minute + 8) % 60
    token = pg.locator('meta[name="koema-token"]').get_attribute("content")
    criacao = chama_cli([
        "automation", "create", "--name", nome, "--prompt",
        pedido,
        "--schedule", f"hourly:{minuto}",
    ], token)
    ck(reg, "a CLI real cria rotina após aprovação no terminal",
       criacao.returncode == 0 and f"created " in criacao.stdout,
       {"exit": criacao.returncode, "stdout": criacao.stdout[-300:],
        "stderr": criacao.stderr[-300:]})

    pg.goto(e_ref.B + "/#/automacoes")
    secao = pg.get_by_role("region", name="Rotinas agendadas")
    secao.wait_for(state="visible", timeout=20000)
    card = secao.locator("[data-rotina-id]").filter(has_text=nome)
    card.wait_for(state="visible", timeout=20000)
    rotina_id = card.get_attribute("data-rotina-id")
    ck(reg, "a tela mostra a rotina que a CLI criou", bool(rotina_id), rotina_id)
    SHOT(e_ref, f"{CARPETA_ATUAL}/o195_rotina_criada_pela_cli.png")

    # porta de apps/daemon/src/server.ts:18147-18170 — a chamada manual recebe o prompt nomeado.
    antes_manual = len(recebidos())
    execucao = chama_cli(["automation", "run", rotina_id], token)
    ck(reg, "a CLI real aprova e inicia Rodar agora",
       execucao.returncode == 0 and f"triggered {rotina_id}" in execucao.stdout,
       {"exit": execucao.returncode, "stdout": execucao.stdout[-300:],
        "stderr": execucao.stderr[-300:]})
    projeto_cli = re.search(r"(?m)^projectId\t([^\r\n]+)", execucao.stdout)
    sessao_cli = re.search(r"(?m)^conversationId\t([^\r\n]+)", execucao.stdout)
    projeto_cli_id = projeto_cli.group(1) if projeto_cli else ""
    sessao_cli_id = sessao_cli.group(1) if sessao_cli else ""
    ck(reg, "a CLI devolve projeto e conversa do run manual",
       bool(projeto_cli and sessao_cli), execucao.stdout[-300:])
    # porta de apps/daemon/src/server.ts:18147-18170 — o run de rotina precisa iniciar gravável.
    sessao_manual = proj(e_ref, sessao_cli_id) if sessao_cli_id else {}
    ck(reg, "sessão manual da rotina aceita escrita do Estúdio",
       sessao_manual.get("modo") == "escrita_aprovada", sessao_manual.get("modo"))
    limite = time.time() + 900
    historico_manual = ""
    while time.time() < limite:
        card.get_by_role("button", name="Histórico", exact=True).click()
        time.sleep(1)
        historico_manual = card.inner_text()
        if "Concluída · Manual" in historico_manual or "Falhou · Manual" in historico_manual:
            break
        time.sleep(2)
    ck(reg, "a tela observa o run manual iniciado pela CLI",
       "Concluída · Manual" in historico_manual, historico_manual[-500:])
    SHOT(e_ref, f"{CARPETA_ATUAL}/o195_execucao_cli.png")
    dumps_manuais = "\n".join(recebidos()[antes_manual:])
    ck(reg, "dump manual traz a instrução unattended com o nome da rotina",
       "unattended scheduled routine named" in dumps_manuais and nome in dumps_manuais,
       dumps_manuais[-500:] if dumps_manuais else "sem dump novo após o run manual")
    estado_manual = estado_projeto(e_ref, projeto_cli_id) if projeto_cli_id else {}
    arquivos_manual = estado_manual.get("arquivos") or []
    # porta de apps/daemon/src/server.ts:18219-18264 — terminal cobre o trabalho todo da rotina.
    ck(reg, "run manual termina produção sem plano, pergunta ou erro",
       estado_manual.get("fase") != "plano" and not estado_manual.get("perguntas")
       and not estado_manual.get("erro") and any(item.endswith(".html") for item in arquivos_manual),
       {"fase": estado_manual.get("fase"), "perguntas": estado_manual.get("perguntas"),
        "erro": estado_manual.get("erro"), "arquivos": arquivos_manual})
    captura(e_ref, reg, projeto_cli_id, sessao_cli_id, fases=())
    runs_manuais = pg.evaluate("""async ({ id, token }) => {
      const response = await fetch('/api/routines/' + encodeURIComponent(id) + '/runs?limit=10',
        { headers: { 'x-koema-token': token } });
      return (await response.json()).runs || [];
    }""", {"id": rotina_id, "token": token})
    manual = next((run for run in runs_manuais if run.get("trigger") == "manual"), None)
    ck(reg, "contrato manual usa trigger e campos terminais do OD",
       bool(manual and manual.get("completedAt") and "errorCode" in manual
            and manual.get("summary") == f'Routine "{nome}" succeeded.'), manual)

    antes_agendada = len(recebidos())
    historico = ""
    prazo = time.time() + 650
    while time.time() < prazo:
        card.get_by_role("button", name="Histórico", exact=True).click()
        time.sleep(1)
        historico = card.inner_text()
        if "Concluída · Agendada" in historico or "Falhou · Agendada" in historico:
            break
        time.sleep(2)
    ck(reg, "a tela registra um disparo agendado separado", "Concluída · Agendada" in historico,
       historico[-500:])
    SHOT(e_ref, f"{CARPETA_ATUAL}/o195_execucao_agendada.png")
    dumps = "\n".join(recebidos()[antes_agendada:])
    ck(reg, "dump novo associa pedido de design ao system sem supervisão nomeado",
       "Grão de Ensaio" in dumps and "unattended scheduled routine named" in dumps
       and nome in dumps,
       dumps[-500:] if dumps else "sem dump novo após o início da execução agendada")

    token_atual = pg.locator('meta[name="koema-token"]').get_attribute("content")
    runs = pg.evaluate("""async ({ id, token }) => {
      const response = await fetch('/api/routines/' + encodeURIComponent(id) + '/runs?limit=10',
        { headers: { 'x-koema-token': token } });
      return (await response.json()).runs || [];
    }""", {"id": rotina_id, "token": token_atual})
    agendada = next((run for run in runs if run.get("trigger") == "scheduled"), None)
    ck(reg, "histórico contém run scheduled com ids da conversa e do projeto",
       bool(agendada and agendada.get("projectId") and agendada.get("conversationId")),
       agendada)
    if agendada:
        sessao = agendada["conversationId"]
        # porta de apps/daemon/src/server.ts:18147-18170 — gatilho agendado recebe o mesmo modo de run.
        sessao_agendada = proj(e_ref, sessao)
        ck(reg, "sessão agendada da rotina aceita escrita do Estúdio",
           sessao_agendada.get("modo") == "escrita_aprovada", sessao_agendada.get("modo"))
        turno = espera_turno(e_ref, reg, sessao, time.time() + TETO_CORRIDA, "o195-scheduled")
        ck(reg, "turno agendado termina sem erro", turno["ok"], turno)
        captura(e_ref, reg, agendada["projectId"], sessao, fases=())
        estado_agendado = estado_projeto(e_ref, agendada["projectId"])
        arquivos_agendados = estado_agendado.get("arquivos") or []
        # porta de apps/daemon/src/server.ts:18219-18264 — terminal cobre o trabalho todo da rotina.
        ck(reg, "run agendado termina produção sem plano, pergunta ou erro",
           estado_agendado.get("fase") != "plano" and not estado_agendado.get("perguntas")
           and not estado_agendado.get("erro")
           and any(item.endswith(".html") for item in arquivos_agendados),
           {"fase": estado_agendado.get("fase"), "perguntas": estado_agendado.get("perguntas"),
            "erro": estado_agendado.get("erro"), "arquivos": arquivos_agendados})
        pg.goto(e_ref.B + "/#/conversa/" + sessao)
        mensagem = "\n".join(item.get("texto") or ""
            for item in (proj(e_ref, sessao).get("mensagens") or [])
            if item.get("papel") == "assistant")
        ck(reg, "resposta do turno agendado descreve a peça gravada",
           bool(mensagem.strip()) and "<question-form" not in mensagem,
           mensagem[-500:])
        ck(reg, "execução autônoma não deixa formulário de follow-up pendente",
           not estado_agendado.get("perguntas")
           and not bool(pg.locator("[data-question-form]").count()),
           estado_agendado.get("perguntas"))
        SHOT(e_ref, f"{CARPETA_ATUAL}/o195_conversa_agendada.png")
        ck(reg, "contrato agendado usa trigger e campos terminais do OD",
           agendada.get("completedAt") is not None and "errorCode" in agendada
           and agendada.get("summary") == f'Routine "{nome}" succeeded.', agendada)

    # AUDITORIA_p195: `reuse` também cria uma conversa por execução no mesmo projeto.
    nome_reuso = "Rotina sintética O195 reuse"
    # porta de apps/daemon/src/server.ts:18147-18170 — a segunda rotina também pede design completo.
    pedido_reuso = (
        "Crie e grave index.html para uma oficina fictícia de café: página de inscrição com agenda, "
        "descrição da atividade e formulário acessível. Escolha padrões razoáveis e conclua sem perguntar."
    )
    criacao_reuso = chama_cli([
        "automation", "create", "--name", nome_reuso, "--prompt",
        pedido_reuso,
        "--schedule", f"hourly:{(minuto + 30) % 60}", "--target",
        "reuse=" + projeto_cli_id,
    ], token) if projeto_cli_id else None
    id_reuso = re.search(r"\[automation\] created ([^\r\n]+)", criacao_reuso.stdout) \
        if criacao_reuso else None
    ck(reg, "a CLI cria rotina reuse para o projeto selecionado",
       bool(criacao_reuso and criacao_reuso.returncode == 0 and id_reuso),
       {"exit": criacao_reuso.returncode if criacao_reuso else None,
        "stdout": criacao_reuso.stdout[-300:] if criacao_reuso else "sem projeto alvo"})
    reuse_id = id_reuso.group(1) if id_reuso else ""
    execucao_reuso = chama_cli(["automation", "run", reuse_id], token) if reuse_id else None
    ck(reg, "a CLI dispara a rotina reuse após aprovação",
       bool(execucao_reuso and execucao_reuso.returncode == 0
            and f"triggered {reuse_id}" in execucao_reuso.stdout),
       execucao_reuso.stdout[-300:] if execucao_reuso else "sem id de rotina reuse")
    if reuse_id:
        pg.goto(e_ref.B + "/#/automacoes")
        secao = pg.get_by_role("region", name="Rotinas agendadas")
        card_reuso = secao.locator(f'[data-rotina-id="{reuse_id}"]')
        card_reuso.wait_for(state="visible", timeout=20000)
        card_reuso.get_by_role("button", name="Histórico", exact=True).click()
        runs_reuso = []
        prazo_reuso = time.time() + TETO_CORRIDA
        while time.time() < prazo_reuso:
            runs_reuso = pg.evaluate("""async ({ id, token }) => {
              const response = await fetch('/api/routines/' + encodeURIComponent(id) + '/runs',
                { headers: { 'x-koema-token': token } });
              return (await response.json()).runs || [];
            }""", {"id": reuse_id, "token": token})
            manual_reuso = next((run for run in runs_reuso if run.get("trigger") == "manual"), None)
            if manual_reuso and manual_reuso.get("status") not in ("running", "queued"):
                break
            time.sleep(1)
        # porta de apps/daemon/src/server.ts:18147-18170 — valida o run manual real da rotina reuse.
        run_reuso = next((run for run in runs_reuso if run.get("trigger") == "manual"), None)
        mesmo_projeto = bool(run_reuso
            and run_reuso.get("projectId") == projeto_cli_id
            and run_reuso.get("conversationId") != sessao_cli_id)
        ck(reg, "reuse mantém o projeto e cria conversa distinta",
           mesmo_projeto and run_reuso.get("status") == "succeeded", run_reuso)
        if run_reuso and mesmo_projeto and run_reuso.get("status") == "succeeded":
            turno_reuso = espera_turno(e_ref, reg, run_reuso["conversationId"],
                time.time() + TETO_CORRIDA, "o195-reuse")
            captura(e_ref, reg, run_reuso["projectId"], run_reuso["conversationId"], fases=())
            pg.goto(e_ref.B + "/#/conversa/" + run_reuso["conversationId"])
            estado_reuso = estado_projeto(e_ref, run_reuso["projectId"])
            arquivos_reuso = estado_reuso.get("arquivos") or []
            ck(reg, "turno reuse conclui e responde na conversa nova",
               turno_reuso["ok"] and estado_reuso.get("fase") != "plano"
               and not estado_reuso.get("perguntas") and not estado_reuso.get("erro")
               and any(item.endswith(".html") for item in arquivos_reuso),
               {"turno": turno_reuso, "fase": estado_reuso.get("fase"),
                "perguntas": estado_reuso.get("perguntas"), "erro": estado_reuso.get("erro"),
                "arquivos": arquivos_reuso})
            SHOT(e_ref, f"{CARPETA_ATUAL}/o195_conversa_reuse.png")
        pg.goto(e_ref.B + "/#/automacoes")
        card_reuso = pg.locator(f'[data-rotina-id="{reuse_id}"]')
        pg.once("dialog", lambda dialog: dialog.accept())
        card_reuso.get_by_role("button", name="Excluir", exact=True).click()
        pg.wait_for_function("(id) => !document.querySelector(`[data-rotina-id=\"${id}\"]`)",
            arg=reuse_id, timeout=10000)

    pg.goto(e_ref.B + "/#/automacoes")
    secao = pg.get_by_role("region", name="Rotinas agendadas")
    card = secao.locator(f'[data-rotina-id="{rotina_id}"]')
    card.wait_for(state="visible", timeout=20000)
    dialog_state = {"type": None}
    def dismiss_dialog(dialog):
        dialog_state["type"] = dialog.type
        dialog.dismiss()
    pg.once("dialog", dismiss_dialog)
    card.get_by_role("button", name="Excluir", exact=True).click()
    pg.wait_for_timeout(300)
    persiste = card.is_visible()
    ck(reg, "cancelar a confirmação mantém a rotina após a resposta async",
       persiste and dialog_state["type"] == "confirm",
       {"dialogo_nativo": dialog_state["type"] == "confirm", "card_visivel": persiste})
    pg.once("dialog", lambda current: current.accept())
    card.get_by_role("button", name="Excluir", exact=True).click()
    pg.wait_for_function(
        "(id) => !document.querySelector(`[data-rotina-id=\"${id}\"]`)" ,
        arg=rotina_id, timeout=10000,
    )
    ck(reg, "a tela remove a rotina depois da confirmação", card.count() == 0)


CORRIDAS_LOTE = [("o195a", o195a)]

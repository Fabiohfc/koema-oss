def t091d(reg):
    """OD091 · CLI descobre sessão dono em HOME sintética pelo mesmo caminho da ponte."""
    import json
    import os
    import shlex
    import subprocess
    import tempfile
    import time
    import urllib.parse
    import urllib.request

    pid, _ = cria_projeto(e_ref, reg, "Projeto sintético OD091", "prototype")
    home_falso = e_ref.AMB["HOME"]
    ck(reg, "ponte em modo dono usa canvas-v2 da HOME sintética",
       e_ref.DADOS == os.path.join(home_falso, ".koema", "canvas-v2")
       and os.path.isfile(os.path.join(home_falso, ".koema", "koema.py"))
       and "KOEMA_UI_DADOS" not in e_ref.AMB)
    conteudo = (
        '<!doctype html><html><head><meta charset="utf-8"></head>'
        '<body><h1>Artefato sintético OD091</h1></body></html>'
    )
    manifesto = {
        "kind": "html",
        "renderer": "html",
        "exports": ["html"],
        "title": "Ensaio sintético OD091",
    }
    temporaria = tempfile.mkdtemp(prefix="koema-ensaio-t091c-", dir=e_ref.PR)
    terminal = None
    try:
        base_seed = "<!doctype html><html lang='pt-BR'><body><h1>Arquivo em foco OD091</h1></body></html>"
        status, seed = e_ref.api("estudio/artifacts", {
            "projeto": pid, "nome": "foco-sintetico.html", "conteudo": base_seed,
            "manifesto": {"kind": "html", "renderer": "html", "exports": ["html"]},
        })
        ck(reg, "arquivo sintético de foco criado no projeto", status == 200, seed)
        abre_projeto(e_ref, pid)
        e_ref.pg.get_by_role("button", name="foco-sintetico.html", exact=True).click()
        contexto = None
        def contexto_pronto():
            nonlocal contexto
            status, dado = e_ref.api("estudio/ativo")
            contexto = dado
            return status == 200 and dado.get("projeto") == pid and dado.get("arquivo") == "foco-sintetico.html"
        ck(reg, "a tela publica projeto e arquivo em foco", T.espera(contexto_pronto, 10), contexto)
        entrada = os.path.join(temporaria, "entrada.html")
        caminho_manifesto = os.path.join(temporaria, "manifesto.json")
        with open(entrada, "w", encoding="utf-8") as arquivo:
            arquivo.write(conteudo)
        with open(caminho_manifesto, "w", encoding="utf-8") as arquivo:
            json.dump(manifesto, arquivo)
        arquivo_sessao = os.path.join(e_ref.DADOS, "estudio-session-token")
        sessao_disco = json.load(open(arquivo_sessao, encoding="utf-8"))
        ck(reg, "ponte publica token e URL em arquivo 0600", set(sessao_disco) == {"token", "url"}
           and sessao_disco["url"] == T.B and os.stat(arquivo_sessao).st_mode & 0o777 == 0o600)
        resposta = e_ref.api("o2/terminal/abrir", {"lancador": "shell", "pasta": e_ref.WORK})
        if resposta[0] == 428 and resposta[1].get("pedido"):
            pedido = resposta[1]["pedido"]
            abriu = e_ref.api("o2/confirmar/abrir", {"pedido": pedido})
            sessao_tela = e_ref.pg.locator('meta[name="koema-token"]').get_attribute("content")
            corpo_liberacao = e_ref.pg.evaluate(
                "([pedido, token]) => window.koemaApp.confirmar(pedido, token)", [pedido, sessao_tela],
            )
            liberou = (200 if corpo_liberacao.get("token") else 403, corpo_liberacao)
            token_app = liberou[1].get("token")
            ck(reg, "cartão de terminal liberado por confirmar/abrir e confirmar/liberar do ensaio",
               abriu[0] == 200 and liberou[0] == 200 and bool(token_app),
               {"abrir": abriu[0], "abrir_erro": abriu[1].get("erro"), "liberar": liberou[0],
                "liberar_erro": liberou[1].get("erro"), "token_emitido": bool(token_app)})
            resposta = e_ref.api("o2/terminal/abrir", {
                "lancador": "shell", "pasta": e_ref.WORK, "confirmacao": token_app,
            })
        terminal = resposta[1].get("sessao")
        ck(reg, "terminal tmux criado pela rota do app", resposta[0] == 200 and bool(terminal),
           {"status": resposta[0], "erro": resposta[1].get("erro"), "feito": resposta[1].get("feito")})
        if not terminal:
            return
        env_tmux = T.TX.tmux("show-environment", "-t", f"={terminal}")
        lista_tmux = T.TX.tmux("list-sessions", "-F", "#{session_name}:#{session_attached}:#{pane_current_command}")
        ck(reg, "tmux do app herda URL e arquivo de sessão", "KOEMA_ESTUDIO_SESSION_FILE=" in env_tmux.stdout
           and "KOEMA_ESTUDIO_URL=" in env_tmux.stdout,
           {"show_status": env_tmux.returncode, "sessions": lista_tmux.stdout.strip()})
        script_cli = os.path.join(RAIZ, "scripts/koema-estudio.mjs")
        saida_path = os.path.join(temporaria, "stdout.json")
        erro_path = os.path.join(temporaria, "stderr.txt")
        status_path = os.path.join(temporaria, "status.txt")
        args_cli = ["node", script_cli, "artefato", "create", "--name", "od091-sintetico.html",
                    "--input", entrada, "--manifest", caminho_manifesto]
        comando = "env -i HOME=" + shlex.quote(e_ref.AMB["HOME"]) + " PATH=/usr/bin:/bin "
        comando += " ".join(shlex.quote(x) for x in args_cli)
        comando += " >" + shlex.quote(saida_path) + " 2>" + shlex.quote(erro_path)
        comando += "; echo $? >" + shlex.quote(status_path)
        alvo_tmux = f"={terminal}:"
        enviada = T.TX.tmux("send-keys", "-t", alvo_tmux, "-l", comando)
        enter = T.TX.tmux("send-keys", "-t", alvo_tmux, "Enter")
        concluido = T.espera(lambda: os.path.isfile(status_path), 30)
        pane_result = T.TX.tmux("capture-pane", "-p", "-t", alvo_tmux)
        pane = pane_result.stdout[-1200:]
        erro = open(erro_path, encoding="utf-8").read()[:300] if os.path.isfile(erro_path) else "sem stderr"
        ck(reg, "CLI com env -i chama a rota a partir do tmux do app", concluido,
           {"stderr": erro, "pane": pane, "tmux": [enviada.returncode, enter.returncode, pane_result.returncode],
            "pane_error": pane_result.stderr[-300:]})
        if not concluido:
            return
        codigo = open(status_path, encoding="utf-8").read().strip()
        saida = json.load(open(saida_path, encoding="utf-8")) if codigo == "0" else {}
        ck(reg, "CLI HTTP conclui com código zero", codigo == "0", open(erro_path, encoding="utf-8").read()[:200])
        ck(reg, "CLI cria artefato no projeto escolhido", saida.get("ok") is True, saida)
        e_ref.pg.get_by_role("button", name="od091-sintetico.html", exact=True).click()
        e_ref.pg.wait_for_selector(
            '.est-artefato iframe[title="Prévia od091-sintetico.html"]',
        )
        texto = e_ref.pg.frame_locator(
            '.est-artefato iframe[title="Prévia od091-sintetico.html"]',
        ).locator("h1").inner_text()
        ck(reg, "a tela mostra o conteúdo criado pelo CLI", texto == "Artefato sintético OD091", texto)
        SHOT(e_ref, f"{CARPETA_ATUAL}/tela_od091_artefato.png")
        estado = estado_projeto(e_ref, pid)
        def ler(caminho):
            query = urllib.parse.urlencode({
                "projeto": pid,
                "caminho": caminho,
                "k": estado["chavePrevia"],
            })
            with urllib.request.urlopen(f"{T.B}/api/k/estudio/arquivo?{query}", timeout=15) as resposta:
                return resposta.read().decode("utf-8")

        ck(reg, "a lista do projeto exibe o arquivo", "od091-sintetico.html" in estado["arquivos"])
        ck(reg, "o conteúdo gravado corresponde ao CLI", ler("od091-sintetico.html") == conteudo)
        dados_manifesto = json.loads(ler("od091-sintetico.html.manifest.json"))
        ck(reg, "o sidecar preserva o manifesto do CLI", dados_manifesto["title"] == manifesto["title"])
        with open(f"{CARPETA_ATUAL}/dump_t091d.json", "w", encoding="utf-8") as arquivo:
            json.dump({
                "rota_contexto": contexto,
                "cli": saida,
                "execucao": "terminal tmux do app; env -i HOME PATH; sem URL/caminho no harness",
                "arquivo_sessao": {"url": sessao_disco["url"], "modo": "0600"},
                "arquivo": "od091-sintetico.html",
                "conteudo_sha256": __import__("hashlib").sha256(ler("od091-sintetico.html").encode()).hexdigest(),
                "manifesto": dados_manifesto,
            }, arquivo, ensure_ascii=False, indent=2)
        captura(e_ref, reg, pid, estado["sessao"], fases=())
        estado_salvo = json.load(open(f"{CARPETA_ATUAL}/estado_projeto.json", encoding="utf-8"))
        ck(reg, "a captura não persiste chave de prévia derivada", "chavePrevia" not in estado_salvo)
        e_ref.pg.get_by_role("region", name="Criação", exact=True).get_by_role(
            "button", name="OpenDesign", exact=True,
        ).click()
        def contexto_limpo():
            status, atual = e_ref.api("estudio/ativo")
            return status == 200 and atual.get("ativo") is False
        ck(reg, "a tela limpa o contexto ao sair do Estúdio", T.espera(contexto_limpo, 10))
    finally:
        import shutil
        try:
            if terminal:
                e_ref.api("o2/terminal/encerrar", {"sessao": terminal})
        finally:
            shutil.rmtree(temporaria, ignore_errors=True)


CORRIDAS_LOTE = [("t091d", t091d)]

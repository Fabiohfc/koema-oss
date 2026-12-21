"""OD053: abertura explícita da tela consome uma única vez o prompt de marca pendente."""

# As portas padrão 3581/3582/9861 já pertencem a outro processo; o lote usa portas próprias.
T.PONTE, T.MOTOR, T.CDP = 43811, 43812, 9983
T.B = f"http://127.0.0.1:{T.PONTE}"


def b04a(reg):
    fim = time.time() + 2 * TETO_CORRIDA
    servidor = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Fixture)
    threading.Thread(target=servidor.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{servidor.server_address[1]}"
    Fixture.hits.clear()
    try:
        entrada_fresca(e_ref)
        aberturas = []

        def registra_abertura(req):
            if "/api/k/estudio/projeto" not in req.url or req.method != "POST":
                return
            corpo = req.post_data_json
            if isinstance(corpo, dict) and corpo.get("acao") == "abrir":
                aberturas.append(corpo)

        e_ref.pg.on("request", registra_abertura)
        secao = secao_marca(e_ref)
        secao.get_by_role("button", name="Extrair marca de um site", exact=True).click()
        form = secao.get_by_role("form", name="Extrair marca de um site")
        form.get_by_label("Endereço do site", exact=True).fill(url + "/")
        resposta = responde(
            e_ref,
            "POST",
            "estudio/marcas",
            lambda: form.get_by_role("button", name="Extrair", exact=True).click(),
        )
        marca_id = (resposta[1] or {}).get("id")
        projeto_id = (resposta[1] or {}).get("projectId") or ""
        navegou = espera_hash_projeto(e_ref, projeto_id) if projeto_id else False
        ck(reg, "OD053 tela cria e abre projeto brand-* ao extrair", resposta[0] == 200
           and bool(marca_id) and projeto_id.startswith("brand-") and navegou, resposta[1])
        if not marca_id or not projeto_id:
            return

        estado_final = espera_marca(
            e_ref, marca_id, lambda s: s in ("failed", "needs_input"), 150,
        )
        viu_abertura = T.espera(lambda: len(aberturas) == 1, 30)
        sessao = estado_projeto(e_ref, projeto_id).get("sessao")
        final_turno = espera_turno(e_ref, reg, sessao, fim, "OD053-abertura") if sessao else {"ok": False}
        mensagens = falas_user(sessao)
        prompt_recebido = any(
            "DESIGN SYSTEM EXTRACTION" in texto and f"Brand id: {marca_id}" in texto
            for texto in mensagens
        )
        turnos_antes = len(proj(e_ref, sessao).get("turnos") or []) if sessao else 0
        ck(reg, "OD053 primeira abertura da tela envia o prompt pendente uma vez",
           viu_abertura and aberturas[0] == {"acao": "abrir", "projeto": projeto_id}
           and prompt_recebido and turnos_antes > 0 and final_turno["ok"],
           {"post": aberturas, "prompt_recebido": prompt_recebido,
            "turnos": turnos_antes, "turno": final_turno})
        estado_lido = estado_projeto(e_ref, projeto_id)
        turnos_depois = len(proj(e_ref, sessao).get("turnos") or []) if sessao else 0
        ck(reg, "OD053 GET do projeto não consome nem envia pendingPrompt",
           estado_final and turnos_antes == turnos_depois and len(aberturas) == 1,
           {"status": (estado_final.get("meta") or {}).get("status"),
            "turnos": [turnos_antes, turnos_depois],
            "sessao": estado_lido.get("sessao")})

        entrada_fresca(e_ref)
        item = secao_marca(e_ref).locator(f"li[data-marca='{marca_id}']")
        botao = item.get_by_role("link", name=re.compile(r"^Abrir projeto de "))
        try:
            with e_ref.pg.expect_response(
                lambda r: "/api/k/estudio/projeto" in r.url and r.request.method == "POST",
                timeout=30000,
            ) as evento:
                botao.click()
            resposta_abertura = evento.value
            dados_post = resposta_abertura.request.post_data_json
            corpo = resposta_abertura.json()
        except Exception as erro:
            ck(reg, "OD053 abertura pela tela envia POST explícito", False, str(erro))
            return

        sessao_final = corpo.get("sessao") or sessao
        turno_final = len(proj(e_ref, sessao_final).get("turnos") or [])
        ck(reg, "OD053 POST de reabertura não reenvia prompt consumido",
           resposta_abertura.status == 200 and dados_post == {
               "acao": "abrir", "projeto": projeto_id,
           } and turno_final == turnos_depois
           and any("DESIGN SYSTEM EXTRACTION" in texto for texto in mensagens),
           {"post": dados_post, "turnos": [turnos_depois, turno_final],
            "projeto": corpo.get("projeto", {}).get("id")})
        estado_projeto(e_ref, projeto_id)
        turno_releitura = len(proj(e_ref, sessao_final).get("turnos") or [])
        ck(reg, "OD053 GET seguinte não duplica o envio", turno_releitura == turno_final,
           {"turnos": [turno_final, turno_releitura]})
        SHOT(e_ref, f"{CARPETA_ATUAL}/tela_od053_abertura_explicita.png")
        captura(e_ref, reg, projeto_id, sessao_final)
        if time.time() > fim:
            ck(reg, "OD053 fluxo visual termina dentro do teto", False)
    finally:
        servidor.shutdown()
        servidor.server_close()


CORRIDAS_LOTE = [("b04a", b04a)]

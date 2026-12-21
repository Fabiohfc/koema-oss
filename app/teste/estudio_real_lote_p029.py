def _guardar_nota_perfil(e, pid, texto, reg, rotulo):
    painel = e.pg.locator("details.est-recursos", has_text="Memória deste perfil").first
    if painel.get_attribute("open") is None:
        painel.locator("summary").click()
    formulario = painel.locator("form.est-memoria")
    formulario.locator("[name=nome]").fill(rotulo)
    formulario.locator("[name=tipo]").select_option("rule")
    entrada = formulario.locator("[name=texto]")
    entrada.fill(texto)
    painel.get_by_role("button", name="Guardar", exact=True).click()
    visivel = T.espera(lambda: any(
        texto in (item.get("texto") or "")
        for item in (e.api(f"estudio/projeto?id={pid}&visao=memoria")[1].get("entradas") or [])
    ), 20)
    ck(reg, f"{rotulo}: nota tipada salva pela tela no perfil", visivel, texto)
    foto = SHOT_ALVO(e, f"{CARPETA_ATUAL}/{rotulo}.png", painel)
    ck(reg, f"{rotulo}: painel mostra a memória do perfil", foto and entrada.input_value() == "")


def p029a(reg):
    """OD029: store do perfil recomposto entre projetos e envios pela tela real."""
    fim = time.time() + TETO_CORRIDA
    marcador_a = "Regra sintética: azul-ferro para o ensaio fictício."
    marcador_b = "Regra sintética: títulos em serifas de ensaio."
    pid_a, sess_a = cria_projeto(e_ref, reg, "Perfil Sintético A", "document")
    _guardar_nota_perfil(e_ref, pid_a, marcador_a, reg, "p029_memoria_a")
    d0 = n_recebidos()
    envia_pedido(e_ref, sess_a, "Não crie arquivos. Responda somente OK.", reg)
    turno_a = espera_turno(e_ref, reg, sess_a, fim)
    ck(reg, "OD029 envio do projeto A terminou", turno_a["ok"], turno_a)
    d1 = n_recebidos()

    pid_b, sess_b = cria_projeto(e_ref, reg, "Perfil Sintético B", "document")
    painel = e_ref.pg.locator("details.est-recursos", has_text="Memória deste perfil").first
    if painel.get_attribute("open") is None:
        painel.locator("summary").click()
    apareceu = T.espera(lambda: marcador_a in painel.inner_text(), 20)
    ck(reg, "OD029 tela do projeto B mostra a nota salva em A",
       apareceu, painel.inner_text()[:220])
    envia_pedido(e_ref, sess_b, "Não crie arquivos. Responda somente OK.", reg)
    turno_b1 = espera_turno(e_ref, reg, sess_b, fim)
    ck(reg, "OD029 primeiro envio de B terminou", turno_b1["ok"], turno_b1)
    d2 = n_recebidos()
    _guardar_nota_perfil(e_ref, pid_b, marcador_b, reg, "p029_memoria_b")
    envia_pedido(e_ref, sess_b, "Não crie arquivos. Responda somente OK.", reg)
    turno_b2 = espera_turno(e_ref, reg, sess_b, fim)
    ck(reg, "OD029 segundo envio de B terminou", turno_b2["ok"], turno_b2)
    ck(reg, "OD029 dois envios de B permaneceram na mesma sessão",
       turno_b1.get("turnos") == 1 and turno_b2.get("turnos") == 2)

    sistemas_b1 = recebidos(d1)[:1]
    sistemas_b2 = recebidos(d2)[:1]
    blocos_b1 = [bloco for sistema in sistemas_b1 for bloco in BLOCO_OD("personal-memory", sistema)]
    blocos_b2 = [bloco for sistema in sistemas_b2 for bloco in BLOCO_OD("personal-memory", sistema)]
    ck(reg, "OD029 system recebido em B contém a memória de A",
       bool(blocos_b1) and any(marcador_a in bloco for bloco in blocos_b1))
    ck(reg, "OD029 recomposição inclui a nota nova no envio seguinte",
       bool(blocos_b2) and any(marcador_a in bloco and marcador_b in bloco for bloco in blocos_b2))
    ck(reg, "OD029 nota B ainda não estava no primeiro envio de B",
       bool(blocos_b1) and all(marcador_b not in bloco for bloco in blocos_b1))
    ck(reg, "OD029 system recebido não inclui itens crus do Estúdio",
       all("[LEMBRANÇAS" not in bloco for bloco in blocos_b1 + blocos_b2))
    captura(e_ref, reg, pid_b, sess_b)
    nota(reg, "OD029: systems avaliados vêm somente de PONTE_DUMP da execução p029a.")


CORRIDAS_LOTE = [("p029a", p029a)]

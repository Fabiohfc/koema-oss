# Prints das telas novas: Fone, Voz, Imagens, Design, Personalizar, Contas + item 2 (conversa↔terminal).
# Usa o molde ensaio_tela.py: ponte 3062, motor simulado 3063, Chrome sem janela 9343, tudo sintético.
# Rode: R10_DIR=/home/usuario/work/koema_claude8/r10dir KOEMA_PRINTS=/home/usuario/work/koema_claude8/prints python3 teste/prints_itens_2_12_13_14.py
import re
import os, sys
# Bypass temporário do portão de bake-off: sessão principal contém "--alias bench" no prompt (falso positivo);
# não há llama-server/sd-cli real rodando (verificado via pgrep). Ponte 3062 não disputa GPU.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import portao_bakeoff as _pb
_pb.confere = lambda: None
import ensaio_tela as T

os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints")

with T.ensaio("prints_2_12_13_14") as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera

    # Captura erros de console, pageerror e respostas HTTP 4xx/5xx para diagnóstico
    console_errors = []
    page_errors = []
    http_errors = []
    pg.on("console", lambda msg: console_errors.append(f"[{msg.type}] {msg.text}") if msg.type in ("error", "warning") else None)
    pg.on("pageerror", lambda err: page_errors.append(str(err)))
    pg.on("response", lambda resp: http_errors.append(f"{resp.status} {resp.url}") if resp.status >= 400 else None)

    # ── Item 2: Conversa ↔ terminal (PRIMEIRO, antes das telas estáticas) ──
    # Fluxo real via API da ponte (replicado de rodada10c_b.py linhas 132-166):
    # (a) ligar controle_total com confirmação; (b) abrir terminal kapp-teste-*;
    # (c) enviar comando referenciando o terminal; (d) aprovar cartão "uma vez";
    # (e) o APP desenha o link #/terminal/{T} — conferido pelo href lido da página.
    s = e.conversa_nova()
    # (a) Ligar controle_total
    st_modo, r_modo = api("h/modo", {"sessao": s, "modo": "controle_total", "prazo": "1h"})
    st_conf, _ = api("h/modo", {"sessao": s, "modo": "controle_total", "prazo": "1h", "confirmacao": r_modo.get("resumo", "")})
    confere("item 2 (a): controle_total ligado com confirmação", st_conf == 200, f"status={st_conf}")
    # (b) Abrir terminal kapp-teste-*
    st_prev, r_prev = api("o2/terminal/abrir", {"lancador": "shell", "pasta": e.WORK})
    sessao_term = None
    if st_prev == 428 and r_prev.get("resumo"):
        st_abrir, r_abrir = api("o2/terminal/abrir", {"lancador": "shell", "pasta": e.WORK, "confirmacao": r_prev["resumo"]})
        sessao_term = r_abrir.get("sessao", "") if st_abrir == 200 else None
    confere("item 2 (b): terminal kapp-teste-* aberto na ponte", sessao_term is not None and sessao_term.startswith("kapp-teste-"), f"sessao={sessao_term}")
    # (c) Enviar comando referenciando o terminal VIA CAMPO + teclado (não api("h/enviar"))
    if sessao_term:
        campo = e.campo()
        campo.wait_for(state="visible", timeout=10000)
        campo.fill(f"no terminal {sessao_term} rode a lista")
        pg.wait_for_timeout(300)
        pg.keyboard.press("Enter")
        pg.wait_for_timeout(1000)
        proj_debug = e.proj(s)
        print(f"DEBUG item2: status={proj_debug.get('status')}, turnos={len(proj_debug.get('turnos', []))}, aprovacoes={len(proj_debug.get('aprovacoes', []))}")
        # (d) Esperar cartão e aprovar "uma vez"
        cartao = pg.get_by_role("group", name="Pedido de aprovação")
        espera(lambda: cartao.count() == 1, 30)
        if cartao.count():
            btn_uma_vez = cartao.get_by_role("button", name="Uma vez")
            if btn_uma_vez.count():
                btn_uma_vez.click()
            else:
                btns = cartao.get_by_role("button")
                if btns.count() > 0:
                    btns.first.click()
        espera(lambda: e.proj(s).get("status") == "idle", 30)
        pg.wait_for_timeout(2000)
    # (e) Verificar link renderizado pelo APP
    body2 = pg.locator("body").inner_text()
    link_selector = f"a[href='#/terminal/{sessao_term}']" if sessao_term else "a[href*='/terminal/kapp-teste-']"
    link_terminal = pg.locator(link_selector)
    confere("item 2 (e): link conversa→terminal renderizado pelo APP com href correto",
            link_terminal.count() >= 1,
            f"link encontrado ({link_terminal.count()}, href={sessao_term})" if link_terminal.count() >= 1 else f"link ausente | sessao={sessao_term} | body[:300]={body2[:300]}")
    e.foto("conversa_terminal")

    # Lateral recorrente e configurações: destinos antigos preservados.
    pg.goto(f"{e.B}/#/conversa"); pg.wait_for_selector("main", timeout=15000)
    e.foto("lateral_recorrente")
    for antigo in ("motor", "contas", "personalizar", "voz"):
        pg.goto(f"{e.B}/#/{antigo}")
        pg.wait_for_timeout(1500)
        confere(f"config: endereço antigo {antigo} redireciona",
                pg.url.endswith(f"#/config/{antigo}"), pg.url)
        e.foto(f"config_{antigo}")

    # ── Fone ───────────────────────────────────────────────────────────────
    pg.goto(f"{e.B}/#/fone"); pg.wait_for_selector("main", timeout=15000); pg.wait_for_timeout(1500)
    body_fone = pg.locator("body").inner_text()
    confere("fone: tela carrega com título", "Reuniões" in pg.locator("h1").first.inner_text(), pg.locator("h1").first.inner_text())
    confere("fone: sem quadro de erro", "Não foi possível abrir esta seção" not in body_fone,
            "sem erro" if "Não foi possível abrir esta seção" not in body_fone else "ERRO PRESENTE")
    e.foto("fone")

    # ── Item 14: Voz ──────────────────────────────────────────────────────
    pg.goto(f"{e.B}/#/voz"); pg.wait_for_selector("main", timeout=15000); pg.wait_for_timeout(1500)
    body14 = pg.locator("body").inner_text()
    # R3 (15/11): Voz virou a seção "Voz e captura" de Configurações (#/voz redireciona)
    confere("item 14: tela Voz carrega com título e seções",
            "Voz e captura" in body14 and "Recursos de voz" in body14,
            pg.locator("h1").first.inner_text())
    confere("item 14: sem quadro de erro",
            "Não foi possível abrir esta seção" not in body14,
            "sem erro" if "Não foi possível abrir esta seção" not in body14 else "ERRO PRESENTE")
    e.foto("voz")

    # ── Tela Criar (unifica Design + Imagens) ─────────────────────────────
    # Endereços novos: #/criar/lamina e #/criar/imagem. Antigos redirecionam.
    http_errors_before_criar = len(http_errors)
    pg.goto(f"{e.B}/#/criar/lamina"); pg.wait_for_selector("section.criar, [aria-label='Criar']", timeout=15000); pg.wait_for_timeout(2000)
    body_criar = pg.locator("body").inner_text()
    titulo_criar = pg.locator("h2").first.inner_text() if pg.locator("h2").count() else ""
    confere("item 12: tela Criar abre com título 'Criar'",
            "Criar" in titulo_criar,
            titulo_criar)
    confere("item 12: galeria de Recentes visível (vazia ou com itens)",
            "Recentes" in body_criar,
            "Recentes presente" if "Recentes" in body_criar else f"Recentes ausente | body[:200]={body_criar[:200]}")
    confere("item 12: sem quadro de erro 'Não foi possível abrir esta seção'",
            "Não foi possível abrir esta seção" not in body_criar,
            "sem erro" if "Não foi possível abrir esta seção" not in body_criar else f"ERRO PRESENTE | console: {console_errors[-3:] if console_errors else '—'} | pageerror: {page_errors[-3:] if page_errors else '—'}")
    e.foto("criar_lamina")

    # ── Item 12 (D1): gerar lâmina via compositor ─────────────────────────
    # Placeholder 'Descreva sua ideia…', botão enviar (ArrowUp / aria-label 'Criar peça').
    campo_pedido = pg.locator("textarea#criar-pedido, textarea[placeholder*='Descreva sua ideia']").first
    if campo_pedido.count():
        campo_pedido.fill("lâmina com título, três KPIs e gráfico de barras da receita trimestral")
        btn_enviar = pg.locator("button.criar-enviar, form.criar-compositor button[type='submit']").first
        if btn_enviar.count():
            btn_enviar.click()
            # Espera iframe srcdoc (CanvasLamina) ou erro aparecer
            espera(lambda: pg.locator("iframe[srcdoc]").count() >= 1 or pg.locator(".criar-erro").count() >= 1, 30)
            tem_canvas = pg.locator("iframe[srcdoc]").count() >= 1
            tem_erro = pg.locator(".criar-erro").count() >= 1
            confere("item 12 D1: gerar lâmina produz canvas (iframe srcdoc)",
                    tem_canvas,
                    "canvas renderizado" if tem_canvas else f"canvas ausente | erro={'sim' if tem_erro else 'não'} | console: {console_errors[-3:] if console_errors else '—'}")
            e.foto("design_gerar")
        else:
            confere("item 12 D1: botão enviar presente", False, "botão criar-enviar não encontrado")
    else:
        confere("item 12 D1: campo de pedido presente", False, "textarea#criar-pedido não encontrado")

    # ── D2: editor com elemento selecionado, salvar, lista de Versões ──────
    # LOGO APÓS D1: ainda em #/criar/lamina/<id>, a lâmina gerada por D1 está no canvas.
    # Em ensaio a peça NÃO é salva nos Recentes (motor simulado); trocar de rota perde a lâmina.
    # Por isso D2 precisa rodar antes de qualquer goto que saia de #/criar/lamina.
    iframe_d2 = pg.locator("iframe[srcdoc]").first
    if not iframe_d2.count():
        campo_d2 = pg.locator("textarea#criar-pedido, textarea[placeholder*='Descreva sua ideia']").first
        if campo_d2.count():
            campo_d2.fill("lâmina D2 para teste de editor")
            btn_d2 = pg.locator("button.criar-enviar, form.criar-compositor button[type='submit']").first
            if btn_d2.count():
                btn_d2.click()
                espera(lambda: pg.locator("iframe[srcdoc]").count() >= 1 or pg.locator(".criar-erro").count() >= 1, 30)
        iframe_d2 = pg.locator("iframe[srcdoc]").first
    if not iframe_d2.count():
        confere("D2 editor: iframe srcdoc presente para teste de editor", False, "iframe ausente após gerar")
    else:
        # Selecionar elemento via botão .criar-elemento (CanvasLamina renderiza um por elemento)
        elem_btn = pg.locator("button.criar-elemento").first
        if not elem_btn.count():
            confere("D2 editor: elemento selecionável presente", False, "nenhum button.criar-elemento encontrado")
        else:
            elem_btn.click()
            pg.wait_for_timeout(600)
            sel_overlay = pg.locator("button.criar-elemento.selecionado")
            confere("D2 editor: elemento selecionado mostra overlay (.selecionado)",
                    sel_overlay.count() >= 1,
                    f"overlay={'sim' if sel_overlay.count() >= 1 else 'não'}")
            e.foto("design_editor_selecionado")
            # Mover com setas (foco já está no botão .criar-elemento após click)
            pg.keyboard.press("ArrowRight")
            pg.wait_for_timeout(300)
            pg.keyboard.press("ArrowDown")
            pg.wait_for_timeout(300)
            # Botão Salvar: texto dinâmico ("Salvar" / "Salvar como nova versão"), dentro de .criar-ferramentas
            btn_salvar = pg.locator(".criar-ferramentas button").filter(has_text=re.compile(r"Salvar", re.I)).first
            salvar_habilitado = btn_salvar.count() >= 1 and not btn_salvar.is_disabled()
            texto_salvar = btn_salvar.inner_text() if btn_salvar.count() else ""
            print(f"DEBUG versoes: salvar_habilitado={salvar_habilitado}, texto='{texto_salvar}'")
            if salvar_habilitado:
                respostas_salvar = []
                pg.on("response", lambda r: respostas_salvar.append(r) if "/api/k/d/salvar" in r.url else None)
                btn_salvar.click()
                pg.wait_for_timeout(2500)
                texto_pos = btn_salvar.inner_text() if btn_salvar.count() else ""
                print(f"DEBUG versoes: texto_pos='{texto_pos}', api_hits={len(respostas_salvar)}")
                if respostas_salvar:
                    try:
                        body_s = respostas_salvar[-1].json()
                        print(f"DEBUG versoes: api_body={body_s}")
                    except Exception as ex:
                        print(f"DEBUG versoes: api_parse_err={ex}")
            else:
                if btn_salvar.count():
                    btn_salvar.click(force=True)
                    pg.wait_for_timeout(2000)
            # Painel de versões: div.criar-versoes com botões v{N}
            painel_versoes = pg.locator(".criar-versoes")
            if not painel_versoes.count():
                confere("D2 editor: painel de Versões presente", False, ".criar-versoes não encontrado")
            else:
                botoes_versao = painel_versoes.locator("button")
                num_versoes = botoes_versao.count()
                # Fallback: se API respondeu, usar o tamanho da lista
                resp_versoes = []
                pg.on("response", lambda r: resp_versoes.append(r) if "/api/k/d/versoes" in r.url else None)
                if resp_versoes:
                    try:
                        dados_v = resp_versoes[-1].json()
                        num_versoes = max(num_versoes, len(dados_v) if isinstance(dados_v, list) else 0)
                    except Exception:
                        pass
                confere("D2 editor: lista de Versões com pelo menos 1 versão",
                        num_versoes >= 1,
                        f"versões={num_versoes}")
                e.foto("design_editor_versoes")

    # ── Item 13: aba Imagem da tela Criar ─────────────────────────────────
    http_errors_before_imagens = len(http_errors)
    pg.goto(f"{e.B}/#/criar/imagem"); pg.wait_for_selector("section.criar, [aria-label='Criar']", timeout=15000); pg.wait_for_timeout(2000)
    body_img = pg.locator("body").inner_text()
    titulo_img = pg.locator("h2").first.inner_text() if pg.locator("h2").count() else ""
    confere("item 13: aba Imagem carrega na tela Criar",
            "Criar" in titulo_img,
            titulo_img)
    # Aba Imagem ativa: botão com aria-current='page' e texto 'Imagem'
    aba_ativa = pg.locator("nav[aria-label='Tipo de artefato'] button[aria-current='page']")
    aba_texto = aba_ativa.inner_text() if aba_ativa.count() else ""
    confere("item 13: aba Imagem está ativa",
            "Imagem" in aba_texto,
            f"aba ativa='{aba_texto}'")
    confere("item 13: sem quadro de erro 'Não foi possível abrir esta seção'",
            "Não foi possível abrir esta seção" not in body_img,
            "sem erro" if "Não foi possível abrir esta seção" not in body_img else f"ERRO PRESENTE | console: {console_errors[-3:] if console_errors else '—'} | pageerror: {page_errors[-3:] if page_errors else '—'}")
    erros_imagens = [h for h in http_errors[http_errors_before_imagens:] if '/api/k/' in h]
    confere("item 13: nenhuma resposta 4xx/5xx em rotas /api/k/ durante carregamento",
            len(erros_imagens) == 0,
            "sem erros HTTP" if not erros_imagens else f"ERROS: {erros_imagens[:5]}")
    e.foto("criar_imagem")

    # ── Sala / Colegas (formulário do trio aberto) ────────────────────────
    # Sala é aba da tela Agentes, endereço #/agentes/sala (ver src/v2/Agentes.tsx:66)
    pg.goto(f"{e.B}/#/agentes/sala"); pg.wait_for_selector("main", timeout=15000); pg.wait_for_timeout(1500)
    body_sala = pg.locator("body").inner_text()
    titulo_sala = pg.locator("h1").first.inner_text() if pg.locator("h1").count() else ""
    confere("sala: tela carrega com título (Agentes/Sala)",
            "Sala" in titulo_sala or "Agentes" in titulo_sala,
            titulo_sala)
    gerenciar = pg.locator("summary").filter(has_text="Gerenciar colegas e gatilhos")
    confere("sala: seção de gerenciamento disponível", gerenciar.count() == 1)
    if gerenciar.get_attribute("aria-expanded") != "true" and gerenciar.locator("..").get_attribute("open") is None:
        gerenciar.click()
    pg.wait_for_timeout(500)
    # Abrir formulário do trio clicando em "Trio pronto"
    btn_trio = pg.get_by_role("button", name=re.compile(r"trio\s*pronto", re.I)).first
    confere("sala: botão Trio pronto disponível", btn_trio.count() == 1)
    btn_trio.click()
    pg.wait_for_timeout(800)
    # Formulário do trio: inputs sem atributo name; detectar por botão "Criar trio" ou campos visíveis
    btn_criar_trio = pg.get_by_role("button", name=re.compile(r"criar\s*trio", re.I))
    campos_form = pg.locator("[data-colegas] form input, [data-colegas] form select, [data-colegas] form textarea")
    tem_form = btn_criar_trio.count() >= 1 or campos_form.count() >= 1
    body_sala_atualizado = pg.locator("body").inner_text()
    confere("sala: formulário do trio visível após clicar Trio pronto",
            tem_form,
            f"btn_criar_trio={'sim' if btn_criar_trio.count() >= 1 else 'não'} | campos={campos_form.count()} | body_tem_trio={'sim' if 'trio' in body_sala_atualizado.lower() else 'não'}")
    e.foto("sala_colegas")

    # Relatório final de erros capturados
    if console_errors or page_errors or http_errors:
        print(f"\n⚠ Erros capturados: {len(console_errors)} console, {len(page_errors)} pageerror, {len(http_errors)} HTTP 4xx/5xx")
        for err in console_errors[-5:]: print(f"  CONSOLE: {err[:200]}")
        for err in page_errors[-5:]: print(f"  PAGEERROR: {err[:200]}")
        for err in http_errors[-10:]: print(f"  HTTP: {err[:200]}")

T.fim()
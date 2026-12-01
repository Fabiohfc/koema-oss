"""Onda18: Configurações (rodada M) e telas novas dos clones, no ensaio padrão.
Onda 18b: cada endereço direto é conferido (seção, aba e sub-aba certas); endereço desconhecido cai em Geral.
`config/conectores` e `config/pareamento` saíram: não existe seção nem tela para eles (C4/C5 sem tela, ver INTEGRACAO.md)."""
import ensaio_tela as T, json, os
# Onda 18c: Descobrir com dado SINTÉTICO no ensaio: cópia guardada do registro MCP (sem rede: prova o "funciona sem internet"),
# uma loja de plugins do Claude Code na casa do ensaio e um índice com uma habilidade de verdade em disco.
def antes(e):
    os.makedirs(f"{e.DADOS}/catalogo", exist_ok=True)
    itens = [{"id": "io.github.exemplo/clima", "nome": "Clima", "descricao": "Previsão do tempo (sintético)", "autor": "io.github.exemplo", "versao": "1.2.0", "fonte": "registry", "categoria": "neste computador", "instalavel": True, "motivo": None, "chave": "clima",
              "bloco": {"mcpServers": {"clima": {"command": "npx", "args": ["-y", "@exemplo/clima@1.2.0"], "env": {"CLIMA_CHAVE": "${CLIMA_CHAVE}"}}}}},
             {"id": "com.exemplo/sem-jeito", "nome": "Sem jeito", "descricao": "Não instalável daqui (sintético)", "autor": "com.exemplo", "versao": "1", "fonte": "registry", "categoria": "sem instalação automática", "instalavel": False, "motivo": "o registro não traz um jeito de instalar que o app saiba montar", "chave": "sem-jeito", "bloco": None}]
    json.dump({"em": "2026-11-10T09:00:00.000Z", "de": "https://registry.modelcontextprotocol.io", "itens": itens}, open(f"{e.DADOS}/catalogo/mcp_registro.json", "w"))
    mk = f"{e.PR}/loja"; os.makedirs(f"{mk}/.claude-plugin", exist_ok=True); os.makedirs(f"{e.PR}/casa/.claude/plugins", exist_ok=True)
    json.dump({"name": "loja", "plugins": [{"name": "revisor", "description": "Revisa código (sintético)", "author": {"name": "Fulano"}, "category": "dev"}]}, open(f"{mk}/.claude-plugin/marketplace.json", "w"))
    json.dump({"loja": {"installLocation": mk}}, open(f"{e.PR}/casa/.claude/plugins/known_marketplaces.json", "w"))
    open(f"{e.PR}/casa/.claude/settings.json", "w").write('{\n  "model": "x"\n}\n')
    # P1-4: uma conversa de mentira do Claude Code na casa do ensaio (hoje), para Estatísticas ler do disco
    import datetime; cc = f"{e.PR}/casa/.claude/projects/-ensaio"; os.makedirs(cc, exist_ok=True); agora = datetime.datetime.now(datetime.timezone.utc).isoformat()
    open(f"{cc}/s.jsonl", "w").write(json.dumps({"type": "assistant", "timestamp": agora, "requestId": "r1", "message": {"id": "m1", "model": "modelo-sintetico", "usage": {"input_tokens": 1200, "output_tokens": 3400}}}) + "\n")
    sk = f"{e.PR}/arsenal/resumir"; os.makedirs(sk, exist_ok=True)
    open(f"{sk}/SKILL.md", "w").write("---\nname: resumir\ndescription: Resume textos longos (sintético)\n---\n\n# Resumir\nFaça um resumo.\n")
    open(f"{e.DADOS}/indice_ensaio.tsv", "w").write(f"#TYPE\tNAME\tSCOPE\tCATEGORY\tDESC\tPATH\nskill\tresumir\tarsenal-koema\ttexto\tResume textos longos (sintético)\t{sk}/SKILL.md\n")
ABA = {"habilidades": "Habilidades", "conexoes": "Conexões", "plugins": "Plugins"}
SUB = {"seus": "Seus", "descobrir": "Descobrir"}
MODO = {"exportar": "Exportar pacote", "importar": "Importar pacote", "assistente": "Primeira vez"}  # onda 18g (P3-12): mesmo rótulo em 1280 e 390
TELAS = [
    # (endereço, nome da foto, título da seção, aba esperada, sub-aba esperada)
    ("config/contas", "modelos_e_contas", "Modelos e contas", None, None),
    ("config/personalizar", "personalizar_habilidades_seus", "Personalizar", "habilidades", "seus"),
    ("config/personalizar?aba=conexoes&sub=seus", "personalizar_conexoes_seus", "Personalizar", "conexoes", "seus"),
    ("config/personalizar?aba=plugins&sub=seus", "personalizar_plugins_seus", "Personalizar", "plugins", "seus"),
    ("config/personalizar?aba=habilidades&sub=descobrir", "personalizar_habilidades_descobrir", "Personalizar", "habilidades", "descobrir"),
    ("config/personalizar?aba=conexoes&sub=descobrir", "personalizar_conexoes_descobrir", "Personalizar", "conexoes", "descobrir"),
    ("config/personalizar?aba=plugins&sub=descobrir", "personalizar_plugins_descobrir", "Personalizar", "plugins", "descobrir"),
    ("config/repos", "repositorios", "Código da Koema", None, None),
    ("config/perfil", "estatisticas_consumo", "Estatísticas de atividade", None, None),
    ("config/sincronizar", "sincronizar_exportar", "Sincronizar e importar", "exportar", None),
    ("config/sincronizar?modo=importar", "sincronizar_importar", "Sincronizar e importar", "importar", None),
    ("config/sincronizar?modo=assistente", "sincronizar_assistente", "Sincronizar e importar", "assistente", None),
    ("config/geral", "config_geral", "Geral", None, None),
    ("config/notificacoes", "config_notificacoes", "Notificações", None, None),
    ("config/comportamento", "config_comportamento", "Comportamento do app", None, None),
    # onda 18d: "Uso do computador" saiu (não tinha efeito); o endereço antigo cai em Comportamento do app
    ("config/uso_computador", "redireciona_uso_computador", "Comportamento do app", None, None),
    ("config/filas", "filas_canal", "Filas de canal", None, None),
    # onda 18c: as antigas seções viraram abas de Personalizar; Motor local virou a seção LOCAL de Modelos e contas
    ("config/mcp", "redireciona_mcp", "Personalizar", "conexoes", "seus"),
    ("config/skills", "redireciona_skills", "Personalizar", "habilidades", "seus"),
    ("config/plugins", "redireciona_plugins", "Personalizar", "plugins", "seus"),
    ("config/motor", "redireciona_motor", "Modelos e contas", None, None),
    ("config/nao-existe", "rota_desconhecida", "Geral", None, None),
]
with T.ensaio("onda18_cfg", antes=antes) as e:
    pg = e.pg
    for slug, nome, titulo, aba, sub in TELAS:
        pg.goto(e.B + "/#/" + slug); pg.wait_for_timeout(2200)
        h2 = pg.locator("[data-secao-titulo]")
        T.confere(f"{slug}: abre em '{titulo}'", h2.count() == 1 and h2.inner_text().strip() == titulo, h2.inner_text() if h2.count() else "sem h2")
        if aba in ABA:
            T.confere(f"{slug}: aba {ABA[aba]} marcada", pg.get_by_role("tab", name=ABA[aba]).get_attribute("aria-selected") == "true")
            T.confere(f"{slug}: sub-aba {SUB[sub]} marcada", pg.get_by_role("button", name=SUB[sub], exact=True).get_attribute("aria-pressed") == "true")
        if aba in MODO:
            T.confere(f"{slug}: aba {MODO[aba]} marcada", pg.get_by_role("tab", name=MODO[aba]).get_attribute("aria-selected") == "true")
        e.foto(nome)
    # clicar na aba grava o endereço: recarregar volta no mesmo lugar
    pg.goto(e.B + "/#/config/personalizar"); pg.wait_for_timeout(1500)
    pg.get_by_role("tab", name="Plugins").click(); pg.get_by_role("button", name="Descobrir", exact=True).click(); pg.wait_for_timeout(300)
    T.confere("clicar em Plugins › Descobrir grava ?aba=plugins&sub=descobrir no endereço", pg.evaluate("location.hash") == "#/config/personalizar?aba=plugins&sub=descobrir", pg.evaluate("location.hash"))
    pg.reload(); pg.wait_for_timeout(2200)
    T.confere("recarregar volta em Plugins › Descobrir", pg.get_by_role("tab", name="Plugins").get_attribute("aria-selected") == "true" and pg.get_by_role("button", name="Descobrir", exact=True).get_attribute("aria-pressed") == "true")
    # Falta isto: frase simples, caminho só atrás de "Ver detalhe"
    pg.goto(e.B + "/#/config/contas"); pg.wait_for_timeout(2200)
    falta = pg.locator("[data-falta]")
    if falta.count():
        visivel = pg.evaluate("""() => { const f = document.querySelector('[data-falta]'); const c = f.cloneNode(true); c.querySelectorAll('details').forEach(d => d.remove()); return c.innerText; }""")
        T.confere("Falta isto: nenhum caminho cru à vista (só atrás de 'Ver detalhe')", "/home/" not in visivel and "~/" not in visivel, visivel.replace("\n", " | ")[:300])
        e.foto("falta_isto")
    else:
        # 18h: com a casa isolada (sem assinatura cadastrada), motor simulado pronto e escrita liberada, NADA falta: o cartão some com razão.
        cat, est, mot = e.api("a/catalogo")[1] or {}, e.api("h/estado")[1] or {}, e.api("motor")[1] or {}
        nada_falta = not any(a.get("estado") != "conectado" for a in cat.get("assinaturas", [])) and est.get("escrita") is True and any(a.get("estado") == "ready" for a in mot.get("ativos", []))
        T.confere("Falta isto: sem cartão só quando nada falta (sem assinatura desconectada, escrita liberada, motor pronto)", nada_falta, {"assinaturas": len(cat.get("assinaturas", [])), "escrita": est.get("escrita"), "motor": [a.get("estado") for a in mot.get("ativos", [])]})
    # ── onda 18c ─────────────────────────────────────────────────────────────────────────────────────────────────────────
    nav = pg.locator("nav[aria-label='Seções das configurações']")
    nomes = nav.locator("a").all_inner_texts()
    T.confere("P0-2/P1-7: Plugins, Conexões (MCP), Habilidades e Motor local saíram do menu de Configurações", not any(n.strip() in ("Plugins", "Conexões (MCP)", "Habilidades", "Motor local") for n in nomes), nomes)
    T.confere("P0-2: endereço antigo #/config/mcp vira #/config/personalizar?aba=conexoes&sub=seus", (pg.goto(e.B + "/#/config/mcp"), pg.wait_for_timeout(1500), pg.evaluate("location.hash"))[2] == "#/config/personalizar?aba=conexoes&sub=seus", pg.evaluate("location.hash"))
    T.confere("P0-2: as funções da antiga Conexões (MCP) estão dentro de Personalizar", pg.locator("[data-pz-completo='conexoes']").count() == 1)
    pg.goto(e.B + "/#/config/personalizar?aba=habilidades&sub=seus"); pg.wait_for_timeout(1800)
    T.confere("P0-2: a oficina e o pedido por link da antiga Habilidades estão dentro de Personalizar", pg.locator("[data-pz-completo='habilidades'] [data-habilidade-nova]").count() == 1)
    # Descobrir: habilidades (índice local)
    pg.goto(e.B + "/#/config/personalizar?aba=habilidades&sub=descobrir"); pg.wait_for_timeout(2000)
    T.confere("P0-1: Descobrir › Habilidades lista o índice local (a habilidade sintética aparece)", pg.locator("[data-card='arsenal-koema|resumir']").count() == 1, pg.locator("[data-card]").count())
    pg.locator("[data-card='arsenal-koema|resumir'] button", has_text="Instalar").click(); dlg = e.dlg(); dlg.wait_for(timeout=8000)
    # 18d (P2-7): à vista, o resumo legível do cabeçalho; o texto exato atrás de "Ver texto exato"; um tamanho só (sem bytes E caracteres)
    T.confere("18d P2-7: diálogo de instalar mostra nome e o que faz, sem o YAML cru à vista", "Nome: resumir" in dlg.inner_text() and "O que faz: Resume textos longos" in dlg.inner_text() and "description:" not in dlg.inner_text(), dlg.inner_text()[:300])
    T.confere("18d P2-13: um tamanho só no diálogo (bytes), nunca bytes e caracteres juntos", "caracteres" not in dlg.inner_text() and "arquivo(s)" not in dlg.inner_text() and "habilidade(s)" not in dlg.inner_text(), dlg.inner_text()[:300])
    dlg.locator("[data-texto-exato] summary").click(); pg.wait_for_timeout(200)
    T.confere("P0-1: instalar habilidade mostra o SKILL.md exato antes de gravar (atrás de 'Ver texto exato')", "Texto exato do SKILL.md" in dlg.inner_text() and "Faça um resumo." in dlg.inner_text(), dlg.inner_text()[:200])
    e.foto("instalar_habilidade_dialogo"); dlg.get_by_role("button", name="Instalar").click(); pg.wait_for_timeout(1500)
    T.confere("P0-1: depois de instalar, a habilidade aparece em Seus, desligada, com Desfazer", pg.locator("[data-instalado='habilidade:resumir']").count() == 1 and pg.locator("[data-instalado='habilidade:resumir'] button", has_text="Desfazer").count() == 1)
    # Descobrir: conexões do registro, sem rede (cópia guardada)
    pg.goto(e.B + "/#/config/personalizar?aba=conexoes&sub=descobrir"); pg.wait_for_timeout(2000)
    origem = pg.locator("[data-catalogo-origem]").inner_text()
    T.confere("P0-1: Descobrir › Conexões mostra o registro pela cópia guardada e diz de quando é (sem rede no ensaio)", pg.locator("[data-card='io.github.exemplo/clima']").count() == 1 and "cache de 10/11/2026" in origem, origem[:200])
    T.confere("P0-1: item sem instalação automática diz por quê, sem botão Instalar", pg.locator("[data-card='com.exemplo/sem-jeito'] button", has_text="Instalar").count() == 0)
    pg.locator("[data-card='io.github.exemplo/clima'] button", has_text="Instalar").click(); dlg = e.dlg(); dlg.wait_for(timeout=8000)
    dlg.locator("[data-texto-exato] summary").first.click(); pg.wait_for_timeout(200)
    T.confere("P0-1: instalar conexão mostra o bloco exato (variável por referência)", '"command": "npx"' in dlg.inner_text() and "${CLIMA_CHAVE}" in dlg.inner_text(), dlg.inner_text()[:300])
    e.foto("instalar_conexao_dialogo"); dlg.get_by_role("button", name="Cancelar").click(); pg.wait_for_timeout(400)
    # Descobrir: plugins do marketplace local → instalar grava enabledPlugins, Desfazer devolve byte a byte
    arq = f"{e.PR}/casa/.claude/settings.json"; antes_txt = open(arq).read()
    pg.goto(e.B + "/#/config/personalizar?aba=plugins&sub=descobrir"); pg.wait_for_timeout(2000)
    pg.locator("[data-card='revisor@loja'] button", has_text="Instalar").click(); dlg = e.dlg(); dlg.wait_for(timeout=8000)
    T.confere("18d P2-17: o diálogo do plugin diz que liga no Claude Code inteiro deste computador", "Claude Code inteiro deste computador" in dlg.inner_text(), dlg.inner_text()[:300])
    e.foto("instalar_plugin_dialogo")
    # onda 18e (P2-9/10): à vista só linguagem simples; arquivo, chave e linha exata ficam em "Detalhe técnico"
    vis = dlg.inner_text()
    T.confere("18e P2-10: diálogo do plugin sem '(loja loja)', sem caminho absoluto e sem 'enabledPlugins' à vista", "loja loja" not in vis and "/home/" not in vis and "settings.json" not in vis and "enabledPlugins" not in vis, vis[:300])
    T.confere("18e P2-10: o cartão atrás NÃO diz 'Instalando' com o diálogo aberto", pg.locator("[data-card='revisor@loja']", has_text="Instalando").count() == 0)
    dlg.locator("[data-tecnico] summary").first.click(); pg.wait_for_timeout(200)
    T.confere("P0-1: instalar plugin mostra a linha exata que entra no arquivo (no detalhe técnico)", '"revisor@loja": true' in dlg.inner_text(), dlg.inner_text()[:300])
    dlg.get_by_role("button", name="Instalar").click(); pg.wait_for_timeout(1500)
    T.confere("P0-1: o arquivo do Claude Code (casa do ensaio) ganhou o plugin ligado", json.load(open(arq)).get("enabledPlugins", {}).get("revisor@loja") is True)
    card = pg.locator("[data-instalado='plugin:revisor@loja']"); e.foto("plugin_instalado_seus")
    txt_card = card.inner_text()
    T.confere("18d P2-7/P3-21: cartão do plugin com nome amigável ('revisor', sem '@loja' no título), 'ligado' no masculino, Desfazer sem lixeira", "revisor@loja" not in txt_card.split("\n")[0] and "ligado" in txt_card and "ligada" not in txt_card and card.locator("svg.lucide-trash2, svg.lucide-trash-2").count() == 0 and card.locator("svg.lucide-undo2, svg.lucide-undo-2").count() == 1, txt_card[:200])
    card.get_by_role("button", name="Desfazer").click(); dlg = e.dlg(); dlg.wait_for(timeout=8000); dlg.get_by_role("button", name="Desfazer").click(); pg.wait_for_timeout(1500)
    T.confere("P0-1: Desfazer devolve o arquivo byte a byte", open(arq).read() == antes_txt)
    pg.goto(e.B + "/#/config/perfil"); pg.wait_for_timeout(3000)
    cc = pg.locator("[data-conta-consumo='~/.claude']")
    import re as _re
    vis = pg.evaluate("""() => { const m = document.querySelector('main').cloneNode(true); m.querySelectorAll('details:not([open]) > :not(summary)').forEach(d => d.remove()); return m.innerText; }""")
    T.confere("18d P2-7: Estatísticas sem termo técnico à vista (~/.claude, 127.0.0.1, llama-server, /home/)", not _re.search(r"~/\.claude|127\.0\.0\.1|llama-server|/home/", vis), [x for x in ("~/.claude", "127.0.0.1", "llama-server", "/home/") if x in vis])
    T.confere("18d P1-4: a régua do Codex/Claude declarada (dia do evento)", "por dia" in pg.locator("main").inner_text() or pg.locator("[data-consumo='codex']").count() == 1)
    dc = pg.locator(".k-card", has=pg.locator("p.k-label", has_text="Disco")).first.bounding_box(); cl = pg.locator("[data-consumo='claude']").bounding_box()
    T.confere("18d P2-9: cartão Disco na largura inteira (não sozinho em meia largura)", dc and cl and abs(dc["width"] - cl["width"]) < 2, [dc, cl])
    T.confere("P1-4: Estatísticas lê do disco o consumo do Claude Code por conta (3.400 escritos, com fonte atrás de 'Ver detalhe')", cc.count() == 1 and "3.400" in cc.inner_text(), cc.inner_text()[:200] if cc.count() else pg.locator("main").inner_text()[:300])
    e.foto("estatisticas_consumo_disco")
    # Repositórios: pastas que não existem no ensaio → amarelo com a contagem
    pg.goto(e.B + "/#/config/repos"); pg.wait_for_timeout(2500)
    txt = pg.locator("main").inner_text()
    visr = pg.evaluate("""() => { const m = document.querySelector('main').cloneNode(true); m.querySelectorAll('details:not([open]) > :not(summary)').forEach(d => d.remove()); return m.innerText; }""")
    T.confere("18d P2-7: Repositórios sem caminho cru à vista (só atrás de 'Ver detalhe')", "/home/" not in visr and "~/" not in visr, visr[:300])
    T.confere("P1-5: Repositórios com pasta não encontrada: frase com a contagem (nunca 'nenhuma mudança' em verde)", "não encontrada" in txt and "nenhuma mudança recente de fora" not in txt, txt[:200])
    # Modelos e contas: LOCAL tem o Motor inteiro, sem 'Abrir Motor local'; fontes cadastradas à vista
    pg.goto(e.B + "/#/config/contas"); pg.wait_for_timeout(2500)
    T.confere("P1-7: LOCAL traz o Motor local dentro (sem link para outra tela)", pg.locator("[data-secao='local']").count() == 1 and pg.get_by_text("Abrir Motor local").count() == 0)
    T.confere("P1-7: a lista de fontes cadastradas fica à vista, sem clicar em Adicionar", pg.locator("[data-chaves]").count() == 1 and pg.locator("[data-nova-fonte]").count() == 0)
    # Falta isto: o mesmo componente em outra seção (fechado), nunca a linha antiga
    pg.goto(e.B + "/#/config/aparencia"); pg.wait_for_timeout(1500)
    T.confere("P2-11: Falta isto é o mesmo cartão em toda seção (sem a linha resumida antiga)", pg.locator("[data-falta-resumo]").count() == 0 and pg.locator("[data-falta]").count() <= 1)
    # ── onda 18d ─────────────────────────────────────────────────────────────────────────────────────────────────────────
    nomes = pg.locator("nav[aria-label='Seções das configurações'] a").all_inner_texts()
    T.confere("18d P0-1: 'Uso do computador' saiu do menu", not any("Uso do computador" in n for n in nomes), nomes)
    grupos = pg.locator("nav[aria-label='Seções das configurações'] p.k-xs, nav[aria-label='Seções das configurações'] p.text-k-xs").all_inner_texts()
    T.confere("18d P3-20: grupos do menu com sentido, nenhum de um item só; Estatísticas fora de 'Geral'", grupos == ["Geral", "Agentes e modelos", "Conexões", "Dados e sistema"], grupos)
    pg.goto(e.B + "/#/config/geral"); pg.wait_for_timeout(1200)
    T.confere("18d P2-14: 'Tecla Enter' só em Conversa (não em Geral)", pg.get_by_role("radiogroup", name="Tecla Enter").count() == 0)
    pg.goto(e.B + "/#/config/conversa"); pg.wait_for_timeout(1200)
    T.confere("18d P2-14: 'Tecla Enter' continua em Conversa", pg.get_by_role("radiogroup", name="Tecla Enter").count() == 1)
    # P0-1: Ordenar conversas muda a lista da lateral (duas conversas sintéticas)
    for tit in ("zebra do ensaio", "abacaxi do ensaio"):
        sid = e.api("h/sessao/nova", {})[1]["sessao"]; e.api("h/enviar", {"sessao": sid, "texto": tit})
        e.espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) >= 1)(e.proj(sid)), 25)
    pg.goto(e.B + "/#/config/geral"); pg.wait_for_timeout(800)
    pg.get_by_role("radio", name="Alfabética").click(); pg.goto(e.B + "/#/hoje"); pg.reload(); pg.wait_for_timeout(2500)  # a lista da lateral é lida ao carregar
    lst = pg.locator("[data-lista-conversas]")
    tits = [t.strip() for t in lst.locator("button.k-item").all_inner_texts()] if lst.count() else []
    T.confere("18d P0-1: 'Ordenar conversas: Alfabética' ordena a lista da lateral de A a Z", lst.get_attribute("data-lista-conversas") == "alfabetica" and len(tits) >= 2 and tits == sorted(tits, key=lambda x: x.lower()), tits)
    e.foto("lateral_ordem_alfabetica", larguras=((1280, 820),))
    pg.goto(e.B + "/#/config/geral"); pg.wait_for_timeout(800); pg.get_by_role("radio", name="Mais recentes").click(); pg.wait_for_timeout(300)
    pg.goto(e.B + "/#/hoje"); pg.wait_for_timeout(1000)
    T.confere("18d P0-1: de volta a 'Mais recentes', a lateral volta à ordem por data", pg.locator("[data-lista-conversas]").get_attribute("data-lista-conversas") == "recentes")
    # P0-1: Notificações › Testar agora usa a notificação do sistema e o som conforme as chaves
    pg.goto(e.B + "/#/config/notificacoes"); pg.wait_for_timeout(1000)
    pg.evaluate("""() => { window.__avisos = []; window.Notification = class { static permission = 'granted'; constructor(t, o) { window.__avisos.push(t + ' | ' + (o && o.body)); } };
        window.AudioContext = class { constructor() { window.__avisos.push('som'); this.currentTime = 0; this.destination = {}; } createOscillator() { return { frequency: {}, connect() {}, start() {}, stop() {}, set onended(f) {} }; } createGain() { return { gain: {}, connect() {} }; } close() {} }; }""")
    if pg.get_by_role("switch", name="Som de notificação").get_attribute("aria-checked") != "true": pg.get_by_role("switch", name="Som de notificação").click()
    pg.locator("[data-testar-aviso]").click(); pg.wait_for_timeout(300)
    av = pg.evaluate("window.__avisos")
    T.confere("18d P0-1: 'Testar agora' mostra a notificação do sistema e toca o som (chaves ligadas)", any(a.startswith("Koema: resposta pronta") for a in av) and "som" in av, av)
    pg.get_by_role("switch", name="Notificações na área de trabalho").click(); pg.get_by_role("switch", name="Som de notificação").click(); pg.evaluate("window.__avisos = []")
    pg.locator("[data-testar-aviso]").click(); pg.wait_for_timeout(300)
    T.confere("18d P0-1: com as duas chaves desligadas, nada aparece nem toca", pg.evaluate("window.__avisos") == [], pg.evaluate("window.__avisos"))
    pg.get_by_role("switch", name="Notificações na área de trabalho").click()
    # P0-1: Comportamento no navegador diz que é só do app instalado (as chaves travadas, nunca fingindo efeito)
    pg.goto(e.B + "/#/config/comportamento"); pg.wait_for_timeout(1000)
    T.confere("18d P0-1: Comportamento no navegador: chaves travadas com o motivo", pg.locator("[data-comportamento='navegador']").count() == 1 and pg.get_by_role("switch", name="Fechar minimiza").is_disabled() and "Só no aplicativo instalado" in pg.locator("main").inner_text())
    # P1-2: a chave de confiar pastas lê e grava a preferência do SERVIDOR
    pg.goto(e.B + "/#/config/seguranca"); pg.wait_for_timeout(1500)  # onda 18g (P2-4): saiu de Conversa
    ch = pg.get_by_role("switch", name="Confiar automaticamente nas pastas")
    antes_pref = e.api("o2/prefs/confiar-pastas")[1].get("ligada")
    if antes_pref: ch.click(); pg.wait_for_timeout(800)  # desligar: direto, sem diálogo
    T.confere("18d P1-2: desligar 'Confiar nas pastas' grava no servidor, sem diálogo", e.api("o2/prefs/confiar-pastas")[1].get("ligada") is False and pg.locator("[role=alertdialog]").count() == 0, e.api("o2/prefs/confiar-pastas")[1])
    ch.click(); e.dlg().wait_for(timeout=8000)
    T.confere("18g P2-4: LIGAR pede confirmação e só grava depois do clique", "confiável sem perguntar" in e.dlg().inner_text() and e.api("o2/prefs/confiar-pastas")[1].get("ligada") is False, e.dlg().inner_text()[:200])
    e.foto("seguranca_ligar_confianca_dialogo")
    e.dlg().get_by_role("button").last.click(); pg.wait_for_timeout(1200)
    T.confere("18g P2-4: confirmado, a chave fica ligada", e.api("o2/prefs/confiar-pastas")[1].get("ligada") is True)
    # P2-16: "Ver como liberar" leva a uma seção que explica
    href = pg.locator("[data-falta-item='escrita'] a").get_attribute("href") if pg.locator("[data-falta-item='escrita'] a").count() else None
    if href:
        pg.goto(e.B + "/" + href); pg.wait_for_timeout(1500)
        T.confere("18d P2-16: 'Ver como liberar' abre a seção que explica a gravação de arquivos", pg.locator("[data-secao-escrita]").count() == 1, href)
    # P2-11: cada tipo de Descobrir com o seu ícone
    icones = []
    for aba in ("habilidades", "conexoes", "plugins"):
        pg.goto(e.B + f"/#/config/personalizar?aba={aba}&sub=descobrir"); pg.wait_for_timeout(1500)
        c = pg.locator("[data-card][data-tipo] svg").first; icones.append(c.get_attribute("class") if c.count() else None)
    T.confere("18d P2-11: Habilidade, Conexão e Plugin com ícones diferentes em Descobrir", None not in icones and len(set(icones)) == 3, icones)
    txtpl = pg.locator("[data-catalogo-origem]").inner_text()
    T.confere("18d P2-13: plural certo no catálogo ('1 plugin', nunca '1 plugins')", "1 plugins" not in txtpl and "1 plugin " in txtpl, txtpl[:120])
    pg.goto(e.B + "/#/config/personalizar?aba=habilidades&sub=descobrir"); pg.wait_for_timeout(1500)
    txth = pg.locator("[data-catalogo-origem]").inner_text()
    T.confere("18d P2-13: '0 de 0 habilidades' / '1 de 1 habilidade' no plural certo", "1 de 1 habilidades" not in txth, txth[:120])
    # P2-8: a faixa de seções em 390 px mostra a seção aberta depois de a janela ESTREITAR (foi assim que todos os prints saíam em "Geral")
    for sec, nome in (("notificacoes", "Notificações"), ("sobre", "Sobre e versão"), ("repos", "Código da Koema")):
        pg.set_viewport_size({"width": 1280, "height": 820}); pg.goto(e.B + f"/#/config/{sec}"); pg.wait_for_timeout(1000)
        pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(500)
        cx = pg.locator("nav[aria-label='Seções das configurações'] [aria-current=page]").bounding_box()
        T.confere(f"18d P2-8: abrir em 1280 e estreitar para 390: '{nome}' inteira à vista na faixa", cx is not None and cx["x"] >= 0 and cx["x"] + cx["width"] <= 390, cx)
    pg.set_viewport_size({"width": 1280, "height": 820})
    # 390 px: a seção aberta fica inteira à vista na faixa de seções
    pg.set_viewport_size({"width": 390, "height": 844}); pg.goto(e.B + "/#/config/notificacoes"); pg.wait_for_timeout(1500)
    caixa = pg.locator("nav[aria-label='Seções das configurações'] [aria-current=page]").bounding_box()
    T.confere("P2-10: em 390 px 'Notificações' aparece inteira na faixa de seções", caixa is not None and caixa["x"] >= 0 and caixa["x"] + caixa["width"] <= 390, caixa)
    pg.set_viewport_size({"width": 1280, "height": 820})
    # repositório (tela própria, fora de Configurações)
    pg.goto(e.B + "/#/repositorio"); pg.wait_for_timeout(2200); e.foto("repositorio_git")
    # onda 18e (P2-11): campo no tema do app (nada de fundo branco no escuro) e com respiro dentro do cartão
    pg.evaluate("() => document.documentElement.classList.add('dark')"); pg.wait_for_timeout(600)  # o campo tem transição de cor: lê depois dela
    est = pg.evaluate("""() => { const i = document.querySelector('input[placeholder="Pasta do projeto"]'), c = i.closest('.k-card'); const ci = getComputedStyle(i), cc = getComputedStyle(c);
        return [ci.backgroundColor, cc.paddingLeft, i.getBoundingClientRect().left - c.getBoundingClientRect().left]; }""")
    pg.evaluate("() => document.documentElement.classList.remove('dark')")
    T.confere("18e P2-11: Repositório no escuro: campo sem fundo branco e afastado da borda do cartão", not est[0].startswith(("rgb(255, 255, 255", "rgba(255, 255, 255")) and est[2] >= 12, est)
    # onda 18e (P2-20): prints que faltavam: seção Conversa das Configurações (Tecla Enter) e conversa com ferramenta mostrando as etapas
    pg.goto(e.B + "/#/config/conversa"); pg.wait_for_timeout(1500)
    T.confere("18e P2-20: seção Conversa com 'Tecla Enter'", "Tecla Enter" in pg.locator("body").inner_text())
    e.foto("config_conversa_tecla_enter")
    s_et = e.conversa_nova(); e.campo().fill("olhe o quadro"); pg.keyboard.press("Enter")
    T.confere("18e P2-20: a conversa usou ferramenta e mostra as etapas", T.espera(lambda: e.proj(s_et)["status"] == "idle" and pg.locator("[data-etapas]").count() > 0, 30))
    if not pg.locator("[data-etapas]").first.evaluate("d => d.open"): pg.locator("[data-etapas] summary").first.click()
    pg.wait_for_timeout(400); T.confere("18e P2-20: lista de etapas aberta na foto", pg.locator("[data-etapas]").first.evaluate("d => d.open"))
    e.foto("conversa_com_etapas")
T.fim()

"""Onda 18f · as telas novas no ensaio padrão (dados sintéticos): Sincronizar (exportar, validar, importar, desfazer), conversas de outros
programas (prévia, importar, buscar), navegador do agente, permissões da caixa, isolamento por tarefa, webhook + fila + "esperar até",
raízes de projeto, e o nome do motor de demonstração. Cada tela em 1280 e 390, claro e escuro."""
import json, os, time, urllib.request
import ensaio_tela as T
# a pasta de trabalho do harness fica FORA da árvore do app (dentro dela o harness não grava: é caminho de controle), na pasta temporária do teste
AREA_H = os.path.join(os.environ.get("TMPDIR") or "/tmp", f"onda18f_area_{time.strftime('%H%M%S')}"); os.makedirs(AREA_H, exist_ok=True)
# onda 18g (P2-6): a pasta de trabalho do ensaio tem arquivos (antes vazia: o isolamento copiava 0 arquivos, e o número estava certo)
for n, t in (("leia-me.md", "# Projeto de ensaio\n"), ("notas/plano.txt", "plantio\n"), ("dados.csv", "a,b\n1,2\n")):
    os.makedirs(os.path.dirname(os.path.join(AREA_H, n)), exist_ok=True); open(os.path.join(AREA_H, n), "w").write(t)
import datetime, re, subprocess

def antes(e):
    open(f"{e.DADOS}/voz.json", "w").write('{"voz":"ana"}')
    os.makedirs(f"{e.DADOS}/mods/tema", exist_ok=True); open(f"{e.DADOS}/mods/tema/mod.json", "w").write('{"nome":"tema"}')
    open(f"{e.DADOS}/memoria_continua.json", "w").write('{"token":"abc123456789xyz"}')  # segredo: fica de fora do pacote
    cc = f"{e.PR}/casa/.claude/projects/-ensaio"; os.makedirs(cc, exist_ok=True)
    open(f"{cc}/conv1.jsonl", "w").write("\n".join(json.dumps(o) for o in [
        {"type": "user", "sessionId": "conv1", "timestamp": "2026-11-12T10:00:00Z", "message": {"role": "user", "content": "Planejar a colheita de soja da semana"}},
        {"type": "assistant", "sessionId": "conv1", "timestamp": "2026-11-12T10:00:05Z", "message": {"role": "assistant", "content": [{"type": "text", "text": "A colheita começa na terça."}]}}]) + "\n")
    os.makedirs(f"{e.PR}/inbox", exist_ok=True)
    json.dump({"padrao": "falar", "contatos": {"whatsapp:5511999990000@s.whatsapp.net": "falar"}, "canais": {},
               "acessos": [{"id": "ac_1", "chave": "whatsapp:5511888880000@s.whatsapp.net", "chat": "5511888880000@s.whatsapp.net", "canal": "whatsapp", "nome": "Contato de exemplo", "motivo": "quer falar com a Koema", "situacao": "pendente", "criado_em": 1}]},
              open(f"{e.PR}/inbox/politica.json", "w"))

def visivel(pg, sel):  # texto à vista (sem o que está dentro de <details> fechado)
    return pg.evaluate("(s) => { const c = document.querySelector(s)?.cloneNode(true); if (!c) return ''; c.querySelectorAll('details:not([open])').forEach(d => d.remove()); return c.innerText; }", sel)

CAPTURA = """() => { window.__baixado = null; const o = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (b) => { if (b && b.text) b.text().then((t) => { window.__baixado = { texto: t }; }); return o(b); };
  const c = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) { window.__nomeBaixado = this.download; return; } return c.call(this); }; }"""

with T.ensaio("onda18f", antes=antes, amb={"KOEMA_HARNESS_RAIZ": AREA_H}) as e:
    pg = e.pg
    ok = lambda: e.dlg().get_by_role("button").last.click()  # o botão principal do diálogo é o último
    # ── Sincronizar: exportar
    pg.goto(e.B + "/#/config/sincronizar"); pg.wait_for_timeout(1800); pg.evaluate(CAPTURA)
    pg.get_by_role("button", name="Exportar pacote", exact=True).click()
    # onda 18h (P1-2): exportar mostra a prévia antes (o que vai, o que fica de fora, texto livre não incluído); baixar é o segundo clique
    T.confere("18h: a prévia do pacote aparece antes de baixar", e.espera(lambda: pg.locator("[data-sync-previa-exportar]").count() > 0, 10))
    T.confere("18h: a tela não promete mais 'NÃO leva segredos' e diz o que leva", "NÃO leva" not in pg.locator("[data-sync-regra]").inner_text() and "a menos que você marque" in pg.locator("[data-sync-regra]").inner_text())
    e.foto("sincronizar_previa_exportar")
    pg.get_by_role("button", name="Baixar pacote", exact=True).click()
    T.confere("Sincronizar: exportar baixa um pacote .json", e.espera(lambda: pg.evaluate("window.__baixado") is not None, 10))
    b = pg.evaluate("window.__baixado") or {}; pacote = json.loads(b.get("texto") or "{}")
    cats = sorted({i["categoria"] + ":" + i["caminho"] for i in pacote.get("itens", [])})
    T.confere("Sincronizar: o pacote leva configurações e mods; o arquivo com token fica de fora", "configuracoes:voz.json" in cats and "mods:tema/mod.json" in cats and "abc123456789" not in (b.get("texto") or ""), cats)
    T.confere("Sincronizar: a tela diz o que ficou de fora", "ficou de fora" in pg.locator("[data-sync-exportado]").inner_text(), pg.locator("[data-sync-exportado]").inner_text()[:200])
    e.foto("sincronizar_exportado")
    # ── validar e importar (o pacote muda a voz) com prévia, confirmação e desfazer
    for it in pacote["itens"]:
        if it["caminho"] == "voz.json": it["texto"] = '{"voz":"bia"}'
    pg.goto(e.B + "/#/config/sincronizar?modo=importar"); pg.wait_for_timeout(1500)
    pg.locator("[data-sync-arquivo]").set_input_files({"name": "pacote.json", "mimeType": "application/json", "buffer": json.dumps(pacote).encode()})
    T.confere("Sincronizar: validar mostra a prévia (1 muda)", e.espera(lambda: "1 muda" in pg.locator("[data-sync-previa]").inner_text(), 10), pg.locator("[data-sync-previa]").inner_text()[:200] if pg.locator("[data-sync-previa]").count() else "sem prévia")
    e.foto("sincronizar_validado")
    pg.get_by_role("button", name="Importar pacote", exact=True).click(); e.dlg().wait_for(timeout=8000)
    T.confere("Sincronizar: importar pede confirmação com a lista do que muda", "Muda: Configurações › voz.json" in e.dlg().inner_text(), e.dlg().inner_text()[:300])
    e.foto("sincronizar_importar_dialogo"); ok(); pg.wait_for_timeout(1500)
    T.confere("Sincronizar: depois de importar, o arquivo mudou de verdade", '"bia"' in open(f"{e.DADOS}/voz.json").read())
    T.confere("Sincronizar: a importação aparece com Desfazer", pg.locator("[data-sync-historico] button", has_text="Desfazer").count() == 1)
    e.foto("sincronizar_importado")
    pg.locator("[data-sync-historico] button", has_text="Desfazer").click(); e.dlg().wait_for(timeout=8000); ok(); pg.wait_for_timeout(1500)
    T.confere("Sincronizar: desfazer devolve o que era", '"ana"' in open(f"{e.DADOS}/voz.json").read())
    # pacote com segredo: recusado na validação
    ruim = {"tipo": "koema-pacote", "versao": "1", "gerado_em": "2026-11-16T00:00:00Z", "itens": [{"categoria": "mods", "caminho": "x/y.txt", "texto": "api_key=sk-" + "a" * 30}]}
    pg.locator("[data-sync-arquivo]").set_input_files({"name": "ruim.json", "mimeType": "application/json", "buffer": json.dumps(ruim).encode()})
    T.confere("Sincronizar: pacote com segredo é recusado na validação", e.espera(lambda: "recusado" in pg.locator("[data-sync-previa]").inner_text(), 8))
    e.foto("sincronizar_recusado")
    T.confere("P1-4: o assistente não mostra caminho (~/work/koema) nem comando", (pg.goto(e.B + "/#/config/sincronizar?modo=assistente"), pg.wait_for_timeout(1200), [pg.get_by_role("button", name="Próximo").click() for _ in range(3)], pg.wait_for_timeout(300), "~/" not in pg.locator("main").inner_text() and "--version" not in pg.locator("main").inner_text())[-1])
    e.foto("sincronizar_assistente_pasta")
    # ── C9: conversas de outros programas
    pg.goto(e.B + "/#/config/sincronizar?modo=historico"); pg.wait_for_timeout(1500)
    pg.get_by_role("button", name="Ver o que dá para importar").click()
    T.confere("C9: a prévia lista a conversa do Claude Code (antes de importar)", e.espera(lambda: "Planejar a colheita" in pg.locator("[data-importar-historico]").inner_text(), 8), visivel(pg, "[data-importar-historico]")[:200])
    e.foto("historico_previa")
    pg.get_by_role("button", name="Importar 1 conversa…").click(); e.dlg().wait_for(timeout=8000)
    T.confere("C9: importar pede confirmação", "Importar 1 conversa" in e.dlg().inner_text()); ok(); pg.wait_for_timeout(1500)
    T.confere("C9: depois de importar, a conversa aparece como já importada", e.espera(lambda: "já importada" in pg.locator("[data-importar-historico]").inner_text(), 8))
    T.confere("18i P3-6: sem conversa marcada, o botão de importar fica desabilitado e diz por quê", pg.locator("[data-importar-conversas]").is_disabled() and "Importar 0" not in pg.locator("[data-importar-conversas]").inner_text(), pg.locator("[data-importar-conversas]").inner_text())
    e.foto("historico_nada_novo", alvo="[data-importar-conversas]")
    pg.get_by_label("Buscar no histórico").fill("colheita"); pg.get_by_role("button", name="Buscar", exact=True).click()
    T.confere("C9: a busca no histórico acha a conversa importada", e.espera(lambda: pg.locator("[data-achados-historico] li").count() >= 1, 8))
    e.foto("historico_busca")
    # ── C1: navegador do agente
    pg.goto(e.B + "/#/config/navegador"); pg.wait_for_timeout(1500)
    T.confere("C1: a seção existe com a política (cada ação pede cartão)", "cartão de aprovação" in pg.locator("[data-navegador-politica]").inner_text())
    pg.get_by_role("button", name="Ligar…").click(); e.dlg().wait_for(timeout=8000); ok(); pg.wait_for_timeout(1200)
    T.confere("C1: ligar grava a chave e diz que vale depois de reiniciar", json.load(open(f"{e.DADOS}/navegador.json")).get("ligada") is True and "reiniciar" in pg.locator("[data-navegador]").inner_text())
    e.foto("navegador_agente")
    pg.get_by_role("button", name="Desligar").click(); pg.wait_for_timeout(1000)
    T.confere("C1: desligar grava na hora", json.load(open(f"{e.DADOS}/navegador.json")).get("ligada") is False)
    # ── C11: permissões da caixa
    pg.goto(e.B + "/#/config/permissoes"); pg.wait_for_timeout(1800)
    T.confere("C11: a tela mostra o pedido de acesso pendente e o nível por contato", "Contato de exemplo" in pg.locator("[data-acessos]").inner_text() and pg.locator("[data-niveis-contato] select").count() == 1)
    e.foto("permissoes_caixa")
    pg.locator("[data-acessos] button", has_text="Aprovar").click(); e.dlg().wait_for(timeout=8000); ok(); pg.wait_for_timeout(1200)
    pol = json.load(open(f"{e.PR}/inbox/politica.json"))
    T.confere("C11: aprovar grava o contato como 'falar' e tira da fila", pol["contatos"].get("whatsapp:5511888880000@s.whatsapp.net") == "falar" and pol["acessos"][0]["situacao"] == "aprovado", pol["contatos"])
    # ── P1-2: raízes de projeto (onda 18g: Configurações › Segurança e pastas)
    pg.goto(e.B + "/#/config/seguranca"); pg.wait_for_timeout(1500)
    T.confere("18g P2-4: a seção Conversa não tem mais as pastas", (pg.goto(e.B + "/#/config/conversa"), pg.wait_for_timeout(900), "Pastas de projeto" not in pg.locator("main").inner_text())[-1])
    pg.goto(e.B + "/#/config/seguranca"); pg.wait_for_timeout(1200)
    T.confere("18g P3-10: o exemplo da pasta não mostra caminho técnico (~/)", "~/" not in (pg.get_by_label("Nova pasta de projeto").get_attribute("placeholder") or ""))
    T.confere("18g P3-10: o nome da pasta de trabalho do ensaio não aparece à vista", "onda18f_area" not in visivel(pg, "main"), visivel(pg, "main")[-300:])
    T.confere("P1-2: as pastas de projeto aparecem (padrão work e Documents/Antigravity)", "work" in pg.locator("[data-raizes-projeto]").inner_text() and "Antigravity" in pg.locator("[data-raizes-projeto]").inner_text(), pg.locator("[data-raizes-projeto]").inner_text()[:200] if pg.locator("[data-raizes-projeto]").count() else "sem seção")
    e.foto("raizes_projeto")
    # ── C6: isolamento por tarefa
    s = e.api("h/sessao/nova", {})[1]["sessao"]
    pg.goto(e.B + "/#/repositorio"); pg.wait_for_timeout(1800)
    pg.get_by_label("Nome da tarefa").fill("Refazer a tela inicial"); pg.get_by_label("Conversa isolada").select_option(s)
    pg.get_by_role("button", name="Isolar…").click(); e.dlg().wait_for(timeout=8000)
    T.confere("C6: criar o isolamento pede confirmação", "cópia separada" in e.dlg().inner_text()); ok(); pg.wait_for_timeout(1500)
    T.confere("C6: a tarefa aparece como isolada", e.espera(lambda: "isolada" in pg.locator("[data-isolamento]").inner_text(), 8))
    T.confere("18g P2-6: a cópia leva os 3 arquivos da pasta de trabalho", "3 arquivos copiados" in pg.locator("[data-isolamento]").inner_text(), pg.locator("[data-isolamento]").inner_text()[-200:])
    T.confere("18g P3-13: 'Isolar…' desabilitado legível (sem opacidade)", pg.get_by_role("button", name="Isolar…").evaluate("b => b.disabled && getComputedStyle(b).opacity === '1'"))
    e.foto("isolamento_tarefa")
    pg.locator("[data-isolamento] button", has_text="Descartar").click(); e.dlg().wait_for(timeout=8000)
    T.confere("C6: descartar fala em linguagem simples (sem 'worktree' à vista)", "worktree" not in e.dlg().locator("p").first.inner_text().lower()); ok(); pg.wait_for_timeout(1500)
    T.confere("C6: descartado", e.espera(lambda: "descartada" in pg.locator("[data-isolamento]").inner_text(), 8))
    # ── C7: webhook, fila e "esperar até"
    pg.goto(e.B + "/#/automacoes"); pg.wait_for_timeout(2000)
    pg.locator("[data-dobra-webhook] > summary").click(); pg.wait_for_timeout(600)
    pg.get_by_role("button", name="Ligar e gerar segredo…").click(); e.dlg().wait_for(timeout=8000); ok(); pg.wait_for_timeout(1200)
    seg = pg.locator("[data-segredo-novo] .font-mono").inner_text().strip()
    T.confere("C7: o segredo aparece uma vez, com o endereço", len(seg) == 48 and "/api/k/webhook" in pg.locator("[data-webhook]").text_content())
    r = urllib.request.urlopen(urllib.request.Request(e.B + "/api/k/webhook", data=b'{"tipo":"backup_pronto"}', method="POST", headers={"content-type": "application/json", "x-koema-token": seg}), timeout=5)
    T.confere("C7: um POST com o segredo é aceito", r.status == 200)
    try: urllib.request.urlopen(urllib.request.Request(e.B + "/api/k/webhook", data=b'{"tipo":"x"}', method="POST", headers={"content-type": "application/json", "x-koema-token": "f" * 48}), timeout=5); errado = 200
    except urllib.error.HTTPError as x: errado = x.code
    T.confere("C7: segredo errado é recusado (401)", errado == 401, errado)
    T.confere("C7: a fila de contas aparece (sem fila configurada no ensaio)", "Nenhuma fila configurada" in pg.locator("[data-fila-contas]").inner_text())
    T.confere("18h P2-6: endereço técnico do webhook (caminho e URL) só no detalhe técnico", "/api/k/webhook" not in visivel(pg, "[data-webhook]") and "127.0.0.1" not in visivel(pg, "[data-webhook]") and "Copiar endereço" in visivel(pg, "[data-webhook]"), visivel(pg, "[data-webhook]")[:300])
    e.foto("automacoes_webhook", alvo="[data-webhook]")
    pg.get_by_role("button", name="Modo avançado").click(); pg.wait_for_timeout(800)
    pg.get_by_label("Acrescentar um passo").first.select_option("esperar_ate"); pg.wait_for_timeout(600)
    T.confere("C7: o passo 'Esperar até' entra no editor com campo de data e hora", pg.locator("[data-esperar-ate]").count() == 1)
    hoje = datetime.date.today(); d = hoje + datetime.timedelta(days=1)
    while d.weekday() >= 5: d += datetime.timedelta(days=1)
    T.confere("18g P3-9: o padrão é o próximo dia útil às 09:00, em dd/mm/aaaa e 24 h", pg.get_by_label("Data (dd/mm/aaaa)").input_value() == d.strftime("%d/%m/%Y") and pg.get_by_label("Hora (hh:mm, 24 h)").input_value() == "09:00", [pg.get_by_label("Data (dd/mm/aaaa)").input_value(), pg.get_by_label("Hora (hh:mm, 24 h)").input_value()])
    T.confere("18g P3-10: nada de 'ISO 8601', 'ms epoch' nem 'esperou_ms' à vista", not re.search(r"ISO 8601|epoch|esperou_ms", visivel(pg, "main")), re.findall(r".{30}(?:ISO 8601|epoch|esperou_ms).{10}", visivel(pg, "main")))
    pg.get_by_label("Data (dd/mm/aaaa)").fill("01/01/2020"); pg.wait_for_timeout(200)
    T.confere("18g P3-9: data passada é apontada", "já passaram" in pg.locator("[data-esperar-ate]").inner_text())
    pg.get_by_label("Data (dd/mm/aaaa)").fill(d.strftime("%d/%m/%Y")); pg.get_by_label("Hora (hh:mm, 24 h)").fill("17:30"); pg.wait_for_timeout(300)
    T.confere("18g P3-9: sem AM/PM no campo", not re.search(r"\b(AM|PM)\b", pg.locator("[data-esperar-ate]").inner_text()))
    e.foto("automacoes_esperar_ate", alvo="[data-esperar-ate]")
    # ── P1-3: painel git do Repositório de ponta a ponta (repositório de ensaio; 18i: push para remoto local file:// é recusado)
    repo, remoto = f"{e.PR}/casa/work/repo_git", f"{e.PR}/remoto_git.git"; os.makedirs(repo, exist_ok=True)  # 18h: a raiz do git tem de estar numa pasta de projeto (~/work da casa do ensaio)
    G = lambda *a, cwd=repo: subprocess.run(["git", *a], cwd=cwd, check=True, capture_output=True, text=True, env={**os.environ, "HOME": f"{e.PR}/casa"}).stdout
    G("init", "-q", "--bare", remoto, cwd=e.PR); G("init", "-q", "-b", "principal"); G("config", "user.email", "ensaio@local"); G("config", "user.name", "Ensaio")
    open(f"{repo}/colheita.md", "w").write("soja\n"); G("add", "-A"); G("commit", "-qm", "primeiro registro"); G("remote", "add", "origin", f"file://{remoto}")
    open(f"{repo}/colheita.md", "a").write("milho\n")
    pg.goto(e.B + "/#/repositorio"); pg.wait_for_timeout(1500)
    if pg.locator("[role=alertdialog]").count(): pg.get_by_role("button", name="Descartar").click(); pg.wait_for_timeout(500)
    pg.get_by_placeholder("Pasta do projeto").fill(repo); pg.get_by_role("button", name="Carregar").click() if pg.get_by_role("button", name="Carregar").count() else None; pg.wait_for_timeout(2000)
    T.confere("P1-3: o status do repositório aparece (antes: 404)", e.espera(lambda: "colheita.md" in pg.locator("main").inner_text() and "principal" in pg.locator("main").inner_text(), 10), pg.locator("main").inner_text()[:300])
    pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(400)
    T.confere("18i P3-4: em 390 o caminho do repositório não estoura (cortado no começo, mostra o fim)", pg.locator("[data-repo-caminho]").evaluate("c => { const r = c.closest('.k-badge').getBoundingClientRect(); return r.right <= window.innerWidth && c.textContent.endsWith('repo_git'); }"), pg.locator("[data-repo-caminho]").inner_text())
    pg.set_viewport_size({"width": 1280, "height": 820})
    e.foto("repositorio_git_status")
    pg.get_by_role("tab", name="Diff").click(); pg.wait_for_timeout(1200)
    e.espera(lambda: pg.get_by_text("Ver as mudanças linha a linha").count() > 0, 8); pg.get_by_text("Ver as mudanças linha a linha").first.click(); pg.wait_for_timeout(500)
    T.confere("P1-3: o diff mostra a linha nova", e.espera(lambda: "+milho" in pg.locator("main").inner_text(), 8), pg.locator("main").inner_text()[-300:])
    e.foto("repositorio_git_diff")
    pg.get_by_role("tab", name="Ramos").click(); pg.wait_for_timeout(1000)
    T.confere("P1-3: os ramos aparecem", "principal" in pg.locator("main").inner_text())
    pg.get_by_role("tab", name="Status").click(); pg.wait_for_timeout(800)
    pg.get_by_placeholder("Resumo curto do que mudou").fill("acrescenta milho"); pg.get_by_role("button", name="Commit").click(); e.dlg().wait_for(timeout=8000)
    T.confere("P1-3: o commit pede confirmação com a mensagem", "acrescenta milho" in e.dlg().inner_text())
    T.confere("18i P3-11: o diálogo de commit avisa que entra TUDO e lista os arquivos", "Entra TUDO" in e.dlg().inner_text() and "colheita.md" in e.dlg().inner_text(), e.dlg().inner_text()[:300])
    e.foto("repositorio_git_commit_dialogo"); ok(); pg.wait_for_timeout(1800)
    T.confere("P1-3: o commit foi gravado no repositório", "acrescenta milho" in G("log", "-1", "--pretty=%s"))
    pg.get_by_role("tab", name="Histórico").click(); pg.wait_for_timeout(1200)
    T.confere("P1-3: o histórico mostra os dois commits", e.espera(lambda: "acrescenta milho" in pg.locator("main").inner_text() and "primeiro registro" in pg.locator("main").inner_text(), 8))
    e.foto("repositorio_git_historico")
    pg.get_by_role("tab", name="Status").click(); pg.wait_for_timeout(800)
    # onda 18i (P1-1b): push para remoto LOCAL (file://) é recusado antes do diálogo, com o motivo; nada chega ao remoto
    pg.get_by_role("button", name="Push").click(); pg.wait_for_timeout(1500)
    T.confere("18i P1-1b: push para remoto local é recusado com o motivo, sem diálogo", pg.locator("[role=alertdialog]").count() == 0 and e.espera(lambda: "remoto de rede" in pg.locator("body").inner_text(), 6), pg.locator("body").inner_text()[-300:])
    T.confere("18i P1-1b: nada chegou ao remoto local", subprocess.run(["git", "--git-dir", remoto, "log", "-1", "principal"], capture_output=True).returncode != 0)
    e.foto("repositorio_git_push_local_recusado")
    G("remote", "set-url", "origin", "git@exemplo.invalid:ensaio/repo.git")  # remoto de rede: o diálogo abre e mostra o endereço (cancelado aqui)
    pg.get_by_role("button", name="Push").click(); e.dlg().wait_for(timeout=8000)
    T.confere("18i P1-1b: o diálogo de push mostra o endereço do remoto", "git@exemplo.invalid:ensaio/repo.git" in e.dlg().inner_text(), e.dlg().inner_text()[:200])
    e.foto("repositorio_git_push_dialogo"); e.dlg().locator("[data-cancelar]").click(); pg.wait_for_timeout(500)
    # ── P2-12: nome do motor no ensaio
    pg.goto(e.B + "/#/hoje"); pg.wait_for_timeout(1500)
    if pg.locator("[role=alertdialog]").count(): pg.get_by_role("button", name="Descartar").click(); pg.wait_for_timeout(800)  # onda 18g (P3-14): o print era o diálogo "Sair sem salvar"
    T.confere("18g P3-14: a foto da lateral é a tela Hoje, sem diálogo por cima", pg.locator("[role=alertdialog]").count() == 0 and "#/hoje" in pg.url, pg.url)
    T.confere("18g P3-13: a lateral não diz 'faltou ler' quando as fontes respondem", "faltou ler" not in pg.locator("aside").inner_text(), pg.locator("aside").inner_text()[:200])
    T.confere("18g P3-13: o rodapé não corta o nome do motor", pg.locator("aside").evaluate("a => [...a.querySelectorAll('.k-meta')].every(x => x.scrollWidth <= x.clientWidth + 1)"))
    T.confere("P2-12: o rodapé da lateral diz 'Motor de demonstração' (nunca 'simulado-teste')", "Motor de demonstração" in pg.locator("aside").inner_text() and "simulado-teste" not in pg.locator("aside").inner_text())
    T.confere("P1-4: 'conta sem decisões' saiu da lateral", "conta sem" not in pg.locator("aside").inner_text())
    e.foto("lateral_motor_demonstracao")
T.fim()

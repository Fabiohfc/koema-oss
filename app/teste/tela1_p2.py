# Onda de tela 1 · parte 2: um seletor só no compositor (modelos desta máquina · assinaturas · fontes por chave · servidores locais ·
# "Conectar outra fonte") e a seção de fontes em Configurações › Contas e chaves. Só consome /api/k/fontes e /api/k/a.
#   F1 o seletor mostra os grupos com rótulo; a fonte de fora diz "fora desta máquina · só texto"
#   F2 escolher um modelo de uma fonte de fora: o compositor diz a fonte, "Fora desta máquina" e "só texto"; a escolha fica no servidor
#   F3 "Ligar ferramentas…" mostra o texto exato do servidor; cancelar não liga; confirmar liga; desligar não pergunta
#   F4 erro da fonte vira o erro do turno, em uma linha (aqui: a chave não está no cofre simulado)
#   F5 voltar ao modelo local tira a fonte da conversa
#   F6 Contas e chaves: cadastro por chave (a chave não fica na tela nem no navegador), recusa mantém o formulário, servidor local, buscar modelos, ligar, remover com o texto do servidor
#   F7 conversar por um servidor local: a resposta diz "respondido por <fonte> · <modelo>"
#   F8 conversa confidencial: as fontes de fora ficam à vista, desligadas, com o motivo
# Tudo simulado: a fonte "de fora" é semeada no cadastro do ensaio (endereço reservado, nunca consultado); o servidor local é o motor de
# mentira (3063); as contas são programas falsos; o cofre é o SIMULADO da ponte de ensaio. Uso: R10_DIR=<rascunho> python3 teste/tela1_p2.py
import json, os, subprocess
import ensaio_tela as T
CHAVE = "chave-de-mentira-0123456789"  # texto sintético: só para provar que não fica na tela
FALSO = """#!%s
const args = process.argv.slice(2).join(' ');
if (args === 'auth status') { process.stdout.write(JSON.stringify({ loggedIn: true })); process.exit(0); }
if (args === 'login status') { process.stdout.write('Not logged in\\n'); process.exit(1); }
const delta = (text) => JSON.stringify({ type: 'stream_event', event: { delta: { type: 'text_delta', text } } }) + '\\n';
let entrada = ''; process.stdin.on('data', (d) => { entrada += d; });
process.stdin.on('end', () => { process.stdout.write(delta('Resposta da assinatura falsa.')); });
""" % subprocess.run(["which", "node"], capture_output=True, text=True).stdout.strip()
FORA = {"id": "fonte-de-fora-a1b2c3", "nome": "Fonte de fora", "tipo": "api", "protocolo": "openai", "base": "https://api.exemplo.invalid/v1", "local": False, "ligada": True,
        "criada": "2026-11-13T09:00:00.000Z", "modelos": ["modelo-grande", "modelo-rapido"], "modelos_em": "2026-11-13T09:00:00.000Z", "ultimo_teste": None}
def antes(e):
    os.makedirs(f"{e.PR}/falsos", exist_ok=True)
    for nome in ("claude", "codex"):
        open(f"{e.PR}/falsos/{nome}", "w").write(FALSO); os.chmod(f"{e.PR}/falsos/{nome}", 0o755)
    json.dump({"fontes": {FORA["id"]: FORA}, "favoritos": []}, open(f"{e.DADOS}/fontes.json", "w"))


with T.ensaio("p2", antes=antes, amb={"KOEMA_ASSINATURAS_BIN": "{PR}/falsos", "KOEMA_ASSINATURAS_BASE": "{PR}/assin-base"}) as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    seletor = pg.locator("button[title^='Modelo desta conversa']"); dialogo = pg.get_by_role("dialog", name="Escolher o modelo")
    fonte = lambda nome: dialogo.get_by_role("radiogroup", name=nome)
    def abre():
        if not dialogo.count(): seletor.click()
        dialogo.locator("[data-conectar-fonte]").wait_for(timeout=10000)
    def manda(t): e.campo().fill(t); pg.keyboard.press("Enter")
    S = e.conversa_nova()
    # ---------- F1: grupos ----------
    abre(); dialogo.get_by_role("radiogroup", name="Assinaturas").wait_for(timeout=10000)
    rotulos = dialogo.locator(".k-label").all_inner_texts()
    confere("F1: um seletor só, agrupado: Neste computador · Assinaturas · Fontes por chave", [r.strip().upper() for r in rotulos][:3] == ["NESTE COMPUTADOR", "ASSINATURAS", "FONTES POR CHAVE"], rotulos)
    confere("F1: Automático e o modelo local continuam na lista; a assinatura aparece com o nome dela", dialogo.get_by_role("radio", name="Automático").count() == 1 and dialogo.get_by_role("radio", name="Motor simulado").count() == 1 and dialogo.get_by_role("radio", name="Claude Code conectado").count() == 1)
    onde = fonte("Fonte de fora").locator("[data-onde]").inner_text()
    confere("F1: a fonte de fora diz 'fora desta máquina · só texto' e lista os modelos dela", onde == "fora desta máquina · só texto" and fonte("Fonte de fora").get_by_role("radio").all_inner_texts() == ["modelo-grande", "modelo-rapido"], onde)
    confere("F1: 'Gerenciar contas…' continua lá e há 'Conectar outra fonte…'", dialogo.get_by_role("link", name="Gerenciar contas…").count() == 1 and dialogo.get_by_role("link", name="Conectar outra fonte…").get_attribute("href") == "#/config/contas")
    cx = dialogo.bounding_box(); confere("F1: a lista cabe na janela (rola por dentro)", cx["y"] >= 44 and cx["y"] + cx["height"] <= 820, cx)
    dialogo.evaluate("d => { d.scrollTop = d.scrollHeight }"); e.foto("seletor_grupos")
    # ---------- F2: escolher a fonte de fora ----------
    abre(); fonte("Fonte de fora").get_by_role("radio", name="modelo-rapido").click()
    confere("F2: a escolha fica no servidor, por conversa", espera(lambda: api(f"fontes/conversa?sessao={S}")[1].get("modelo") == "modelo-rapido", 10), api(f"fontes/conversa?sessao={S}")[1])
    confere("F2: o compositor diz a fonte e o modelo, 'Fora desta máquina' e 'só texto'", espera(lambda: "Fonte de fora · modelo-rapido" in seletor.inner_text() and pg.locator("[data-fora]").inner_text() == "Fora desta máquina" and pg.locator("[data-so-texto]").inner_text().startswith("só texto"), 10), seletor.inner_text())
    pg.get_by_text("as próximas mensagens desta conversa vão para esta fonte").wait_for(state="detached", timeout=15000)
    e.foto("compositor_fonte_de_fora")
    abre(); confere("F2: no seletor, o modelo escolhido fica marcado e nenhum local fica", fonte("Fonte de fora").get_by_role("radio", name="modelo-rapido").get_attribute("aria-checked") == "true" and dialogo.get_by_role("radio", name="Automático").get_attribute("aria-checked") == "false")
    # ---------- F3: ferramentas ----------
    fonte("Fonte de fora").get_by_role("button", name="Ligar ferramentas…").click(); e.dlg().wait_for(timeout=8000); txt = e.dlg().inner_text()
    confere("F3: ligar ferramentas mostra o texto do servidor (o que a Koema ler passa a ser ENVIADO ao endereço)", "ENVIADO" in txt and "api.exemplo.invalid" in txt and "fora desta máquina" in txt, txt[:140].replace("\n", " | "))
    e.foto("ferramentas_confirmar")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    confere("F3: cancelar não liga", api("fontes/lista")[1]["fontes"][0]["ferramentas"] is False and pg.locator("[data-so-texto]").inner_text().startswith("só texto"))
    abre(); fonte("Fonte de fora").get_by_role("button", name="Ligar ferramentas…").click(); e.dlg().get_by_role("button", name="Ligar as ferramentas").click()
    confere("F3: confirmado, o servidor liga e o compositor passa a dizer 'com ferramentas'", espera(lambda: api("fontes/lista")[1]["fontes"][0]["ferramentas"] is True and pg.locator("[data-so-texto]").inner_text() == "com ferramentas", 10))
    abre(); espera(lambda: fonte("Fonte de fora").get_by_role("button", name="Desligar ferramentas").count() == 1, 8); fonte("Fonte de fora").get_by_role("button", name="Desligar ferramentas").click()
    confere("F3: desligar não pergunta e volta a 'só texto'", espera(lambda: api("fontes/lista")[1]["fontes"][0]["ferramentas"] is False and pg.locator("[data-so-texto]").inner_text().startswith("só texto"), 10) and e.dlg().count() == 0)
    pg.keyboard.press("Escape")
    # ---------- F4: erro da fonte ----------
    manda("oi"); erro = pg.locator("article [role=alert]")
    confere("F4: a falha da fonte vira o erro do turno, em uma linha (cofre sem a chave); nada foi ao endereço de fora", espera(lambda: erro.count() > 0 and "cofre" in erro.last.inner_text(), 20) and erro.last.evaluate("x => x.getBoundingClientRect().height") < 80, erro.last.inner_text() if erro.count() else None)
    e.foto("erro_da_fonte")
    # ---------- F5: volta ao local ----------
    abre(); dialogo.get_by_role("radio", name="Automático").click()
    confere("F5: escolher Automático devolve a conversa ao modelo local (servidor sem fonte; some o 'só texto')", espera(lambda: api(f"fontes/conversa?sessao={S}")[1].get("fonte") is None and pg.locator("[data-so-texto]").count() == 0 and "Automático" in seletor.inner_text(), 10), seletor.inner_text())
    # ---------- F6: Contas e chaves ----------
    abre(); dialogo.get_by_role("link", name="Conectar outra fonte…").click(); form = pg.locator("form[data-nova-fonte]"); form.wait_for(timeout=15000)
    bloco = pg.locator("[data-chaves]")
    confere("F6: a seção lista a fonte cadastrada, com o endereço e onde ela fica", "Fonte de fora" in bloco.inner_text() and "https://api.exemplo.invalid/v1" in bloco.inner_text() and bloco.locator(f"li[data-fonte='{FORA['id']}'] [data-onde]").inner_text() == "fora desta máquina · só texto")
    confere("F6: o campo da chave é do tipo senha, sem preenchimento automático, e a dica diz que o cofre é SIMULADO aqui", form.get_by_label("Chave", exact=True).get_attribute("type") == "password" and form.get_by_label("Chave", exact=True).get_attribute("autocomplete") == "off" and "SIMULADO" in form.inner_text())
    form.get_by_label("Nome da fonte").fill("Serviço com chave"); form.get_by_label("Endereço-base").fill("ftp://errado"); form.get_by_label("Chave", exact=True).fill(CHAVE); form.get_by_role("button", name="Cadastrar fonte").click()
    confere("F6: endereço recusado: o motivo do servidor aparece e o formulário fica como estava", espera(lambda: form.get_by_role("alert").count() == 1 and "endereço-base inválido" in form.get_by_role("alert").inner_text(), 8) and form.get_by_label("Nome da fonte").input_value() == "Serviço com chave")
    form.get_by_label("Endereço-base").fill("https://chave.exemplo.invalid/v1"); form.get_by_role("button", name="Cadastrar fonte").click()
    nova = bloco.locator("li", has_text="Serviço com chave")
    confere("F6: cadastrada, entra DESLIGADA; o campo da chave esvazia", espera(lambda: nova.count() == 1 and "desligada" in nova.inner_text(), 10) and form.get_by_label("Chave", exact=True).input_value() == "")
    guardado = pg.evaluate("JSON.stringify(Object.entries(localStorage)) + JSON.stringify(Object.entries(sessionStorage)) + document.documentElement.outerHTML")
    confere("F6: a chave não está na página, no armazenamento do navegador nem no cadastro em disco", CHAVE not in guardado and CHAVE not in (e.le(f"{e.DADOS}/fontes.json") or "") and CHAVE not in json.dumps(api("fontes/lista")[1]))
    e.foto("contas_e_chaves_fontes")
    nova.get_by_role("button", name="Remover").click(); e.dlg().wait_for(timeout=8000); tr = e.dlg().inner_text()
    confere("F6: remover mostra o texto do servidor (a chave sai do cofre)", "A chave também é apagada do cofre" in tr, tr[:120].replace("\n", " | "))
    e.dlg().get_by_role("button", name="Remover").click()
    confere("F6: removida", espera(lambda: bloco.locator("li", has_text="Serviço com chave").count() == 0, 10))
    form.get_by_label("Servidor local (sem chave)").check()
    confere("F6: servidor local não pede chave nem protocolo", form.get_by_label("Chave", exact=True).count() == 0 and form.get_by_label("Protocolo").count() == 0)
    form.get_by_label("Nome da fonte").fill("Servidor de ensaio"); form.get_by_label("Endereço-base").fill(f"http://127.0.0.1:{T.MOTOR}/v1"); form.get_by_role("button", name="Cadastrar fonte").click()
    serv = bloco.locator("li", has_text="Servidor de ensaio"); serv.wait_for(timeout=10000)
    serv.get_by_role("button", name="Buscar modelos").click()
    confere("F6: 'Buscar modelos' consulta o endereço (o motor de mentira) e a linha passa a dizer quantos leu", espera(lambda: "1 modelo" in serv.inner_text() and "nesta máquina" in serv.inner_text(), 12), serv.inner_text()[:160].replace("\n", " | "))
    serv.get_by_role("button", name="Testar conexão").click()
    confere("F6: 'Testar conexão' deixa o resultado na linha", espera(lambda: "último teste" in serv.inner_text() and "respondeu" in serv.inner_text(), 12))
    serv.get_by_role("button", name="Ligar", exact=True).click()
    confere("F6: ligada", espera(lambda: serv.get_by_role("button", name="Desligar", exact=True).count() == 1, 10) and serv.get_by_role("button", name="Ligar ferramentas…").count() == 0)
    pg.get_by_role("status").filter(has_text="Fontes:").first.wait_for(state="detached", timeout=15000)
    e.foto("contas_e_chaves_servidor_local")
    # ---------- F7: conversar pelo servidor local ----------
    pg.goto(f"{e.B}/#/conversa/{S}"); pg.wait_for_selector("textarea[aria-label='Mensagem']:not([disabled])", timeout=15000)
    abre(); confere("F7: o servidor local aparece no grupo 'Servidores locais', marcado 'nesta máquina'", fonte("Servidor de ensaio").locator("[data-onde]").inner_text() == "nesta máquina" and "SERVIDORES LOCAIS" in [r.strip().upper() for r in dialogo.locator(".k-label").all_inner_texts()])
    fonte("Servidor de ensaio").get_by_role("radio", name="simulado-teste").click()
    espera(lambda: "Servidor de ensaio" in seletor.inner_text(), 10)
    confere("F7: fonte desta máquina: o compositor não diz 'Fora desta máquina' nem 'só texto'", pg.locator("[data-fora]").count() == 0 and pg.locator("[data-so-texto]").count() == 0)
    n = len(e.proj(S)["turnos"]); manda("pense")
    por = pg.locator("[data-respondido-por]")
    confere("F7: a resposta vem pelo servidor local e a linha sob ela diz quem respondeu", espera(lambda: len(e.proj(S)["turnos"]) > n and e.proj(S)["status"] == "idle" and por.count() > 0, 25) and "respondido por Servidor de ensaio · simulado-teste" in por.last.inner_text() and "sem ferramentas" not in por.last.inner_text(), por.last.inner_text() if por.count() else e.proj(S)["turnos"][-1])
    pg.wait_for_timeout(500); e.foto("resposta_por_fonte")
    pg.reload(); pg.wait_for_selector("textarea[aria-label='Mensagem']:not([disabled])", timeout=15000)
    confere("F7: recarregada a página, a escolha e a linha 'respondido por' continuam", espera(lambda: "Servidor de ensaio" in seletor.inner_text() and por.count() > 0, 12))
    # ---------- F8: confidencial ----------
    S2 = e.conversa_nova(); abre(); dialogo.get_by_role("radio", name="Claude Code conectado").click(); espera(lambda: "Claude Code · assinatura" in seletor.inner_text(), 8)
    manda("me ajude com o BP"); pg.get_by_role("button", name="Responder com o modelo local").wait_for(timeout=15000)
    abre(); aviso = dialogo.locator("[data-bloqueio-fontes]")
    confere("F8: conversa confidencial: o seletor diz o motivo e a fonte de fora fica à vista, DESLIGADA", espera(lambda: aviso.count() == 1, 10) and "só fontes desta máquina" in aviso.inner_text() and all(r.is_disabled() for r in fonte("Fonte de fora").get_by_role("radio").all()) and fonte("Fonte de fora").get_by_role("button").count() == 0, aviso.inner_text() if aviso.count() else None)
    confere("F8: a fonte desta máquina continua disponível", not fonte("Servidor de ensaio").get_by_role("radio", name="simulado-teste").is_disabled())
    st, r = api("fontes/conversa/escolher", {"sessao": S2, "fonte": FORA["id"], "modelo": "modelo-rapido"})
    confere("F8: pela rota, a escolha da fonte de fora é recusada pelo servidor (403)", st == 403 and "confidencial" in r.get("erro", "").lower(), (st, r.get("erro")))
    dialogo.evaluate("d => { d.scrollTop = d.scrollHeight }"); e.foto("seletor_confidencial")
T.fim()

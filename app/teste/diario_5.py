# Onda uso diário · item 5: aprovação por ação com escopo, o registro de "Sempre" sobrevive a reiniciar a ponte (de ENSAIO).
#   D5.1 cartão "Sempre…" cria a regra pela tela (texto do servidor) e aprova a escrita
#   D5.2 a ponte de ensaio é derrubada e sobe de novo com os mesmos dados (o processo é o deste teste; nada da instalação)
#   D5.3 depois do reinício, Configurações › Regras ainda mostra a regra vigente, e um pedido igual em conversa NOVA grava sem cartão,
#        com a linha "passou por uma regra 'Sempre'"
#   D5.4 depois do reinício, "Uma vez" continua valendo só uma vez: o pedido seguinte de OUTRO arquivo pede cartão
# Espera a janela de arrependimento padrão (2 min) de verdade: o atalho KOEMA_HARNESS_ENSAIO troca também o quadro e quebra a conferência de isolamento. Uso: R10_DIR=<rascunho> python3 teste/diario_5.py
import ensaio_tela as T
with T.ensaio("d5") as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    cartao = lambda: pg.get_by_role("group", name="Pedido de aprovação")
    def conversa_escrita():
        s = e.conversa_nova(); st, r = api("h/modo", {"sessao": s, "modo": "escrita_aprovada"}); pg.reload(); e.campo().wait_for(timeout=15000); return s, st
    S, st = conversa_escrita()
    confere("D5 (preparo): conversa em 'Escreve com aprovação'", st == 200, st)
    e.campo().fill("Grave a ata com regra"); pg.keyboard.press("Enter"); cartao().wait_for(timeout=15000)
    cartao().get_by_role("button", name="Sempre…").click()
    regra_txt = cartao().locator("pre", has_text='Criar regra "Sempre"')
    confere("D5.1: 'Sempre…' mostra o texto da regra que o servidor vai gravar", espera(lambda: regra_txt.count() == 1, 10))
    cartao().get_by_role("button", name="Criar a regra e aprovar").click()
    confere("D5.1: aprovado, o arquivo foi gravado e a regra existe", espera(lambda: e.proj(S)["status"] == "idle" and (e.le(f"{e.AREA}/atas/ata.md") or "").startswith("# Ata"), 15) and len(api("h/regras")[1].get("vigentes", [])) == 1)
    confere("D5.1: a regra começa a valer depois da janela de arrependimento (2 min, esperada de verdade)", espera(lambda: api("h/regras")[1]["vigentes"][0]["estado"] == "vigente", 135))
    antes = api("h/regras")[1]["vigentes"][0]
    # ---------- D5.2: reinício ----------
    pid_antes = [p.pid for p in e.filhos if p.args[:2] == ["node", "servidor/koema-ui.mjs"] and p.poll() is None]
    confere("D5.2: a ponte de ENSAIO caiu e subiu de novo (outro processo, mesma porta 3062, mesmos dados)", e.reinicia_ponte(), pid_antes)
    pid_depois = [p.pid for p in e.filhos if p.args[:2] == ["node", "servidor/koema-ui.mjs"] and p.poll() is None]
    confere("D5.2: é outro processo", pid_depois and pid_depois != pid_antes, pid_depois)
    pg.goto(f"{e.B}/#/config/regras"); pg.reload(); pg.wait_for_selector("main", timeout=15000)
    depois = api("h/regras")[1]
    confere("D5.3: depois do reinício o servidor relê a regra, com o mesmo id e ainda vigente", [r["id"] for r in depois.get("vigentes", [])] == [antes["id"]] and depois["vigentes"][0]["estado"] == "vigente", [r.get("estado") for r in depois.get("vigentes", [])])
    confere("D5.3: Configurações › Regras mostra a regra (botão Revogar à vista)", espera(lambda: pg.get_by_role("button", name="Revogar", exact=True).count() >= 1, 10))
    e.foto("regras_depois_do_reinicio")
    open(f"{e.AREA}/atas/ata.md", "w").write("mexido antes do segundo pedido\n")
    S2, _ = conversa_escrita()
    e.campo().fill("Grave a ata com regra"); pg.keyboard.press("Enter")
    confere("D5.3: em conversa nova, depois do reinício, o mesmo pedido grava SEM cartão pela regra", espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == 1)(e.proj(S2)), 20) and cartao().count() == 0 and (e.le(f"{e.AREA}/atas/ata.md") or "").startswith("# Ata"))
    confere("D5.3: a resposta diz que passou por uma regra 'Sempre'", espera(lambda: pg.get_by_text("Gravou sem pedir o cartão: passou por uma regra “Sempre”.").count() == 1, 10))
    e.foto("sem_cartao_pela_regra")
    # ---------- D5.4: outro arquivo continua pedindo ----------
    e.campo().fill("Grave a nota"); pg.keyboard.press("Enter")
    confere("D5.4: pedido de OUTRO arquivo (fora da regra) abre o cartão", espera(lambda: cartao().count() == 1, 15))
    cartao().get_by_role("button", name="Negar", exact=True).click(); espera(lambda: e.proj(S2)["status"] == "idle", 15)
T.fim()

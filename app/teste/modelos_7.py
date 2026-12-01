# Onda modelos e entradas · item 7 (cofre de segredos), NA TELA, no ensaio (o cofre aqui é o SIMULADO, em memória do processo da ponte).
#   M7.1 uma chave é cadastrada PELA TELA (Contas e chaves), a fonte é ligada e escolhida numa conversa
#   M7.2 um turno USA a chave: o provedor simulado recebe o cabeçalho de autorização com ela (conferido pelo resumo criptográfico, sem repetir a chave)
#   M7.3 a chave não está em claro em NENHUM arquivo da pasta de dados do ensaio (varredura por valor, em bytes), nem no registro da conversa,
#        nem nas respostas das rotas, nem na página, nem no armazenamento do navegador
# O que este teste NÃO prova: o cofre do SISTEMA (secret-tool), que só existe fora do ensaio. Uso: R10_DIR=<rascunho> python3 teste/modelos_7.py
import hashlib, json, os
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_modelos")
CHAVE = "chave-sintetica-de-teste-7f3a9c2e51b84d06"  # sintética: não é credencial de nada
def varre(pasta, valor):
    achados, n = [], 0
    for d, _, fs in os.walk(pasta):
        for f in fs:
            c = os.path.join(d, f)
            try:
                n += 1
                if valor in open(c, "rb").read(): achados.append(os.path.relpath(c, pasta))
            except OSError: pass
    return achados, n
with T.ensaio("m7") as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    seletor = pg.locator("button[title^='Modelo desta conversa']"); dlg = pg.get_by_role("dialog", name="Escolher o modelo")
    S = e.conversa_nova()
    seletor.click(); dlg.wait_for(timeout=8000); dlg.get_by_role("link", name="Conectar outra fonte…").click()
    form = pg.locator("form[data-nova-fonte]"); form.wait_for(timeout=15000); bloco = pg.locator("[data-chaves]")
    form.get_by_label("Nome da fonte").fill("Provedor com chave"); form.get_by_label("Endereço-base").fill(f"http://127.0.0.1:{T.MOTOR}/v1"); form.get_by_label("Chave", exact=True).fill(CHAVE)
    form.get_by_role("button", name="Cadastrar fonte").click()
    linha = bloco.locator("li", has_text="Provedor com chave")
    confere("M7.1: fonte por chave cadastrada pela tela; o campo da chave esvazia", espera(lambda: linha.count() == 1, 10) and form.get_by_label("Chave", exact=True).input_value() == "")
    linha.get_by_role("button", name="Buscar modelos").click()
    confere("M7.1: 'Buscar modelos' já usa a chave do cofre", espera(lambda: "1 modelo" in linha.inner_text(), 12), linha.inner_text()[:160].replace("\n", " | "))
    linha.get_by_role("button", name="Ligar", exact=True).click()
    if e.dlg().count(): e.dlg().get_by_role("button").last.click()
    confere("M7.1: fonte ligada", espera(lambda: any(f["nome"] == "Provedor com chave" and f["ligada"] for f in api("fontes/lista")[1]["fontes"]), 10), linha.inner_text()[:120].replace("\n", " | "))
    e.foto("fonte_com_chave", larguras=((1280, 820),))
    pg.goto(f"{e.B}/#/conversa/{S}"); e.campo().wait_for(timeout=15000)
    seletor.click(); dlg.wait_for(timeout=8000); dlg.get_by_role("radiogroup", name="Provedor com chave").get_by_role("radio").first.click()
    fid = next(f["id"] for f in api("fontes/lista")[1]["fontes"] if f["nome"] == "Provedor com chave")
    confere("M7.1: a conversa responde pela fonte com chave", espera(lambda: api(f"fontes/conversa?sessao={S}")[1].get("fonte") == fid, 10))
    e.campo().fill("a chave chegou?"); pg.keyboard.press("Enter")
    espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == 1)(e.proj(S)), 25)
    resp = e.proj(S)["mensagens"][-1]["texto"]; esperado = hashlib.sha256(f"Bearer {CHAVE}".encode()).hexdigest()[:16]
    confere("M7.2: o turno usou a chave: o provedor simulado recebeu o cabeçalho com ela", f"sha256 {esperado}" in resp, resp)
    achados, n = varre(e.DADOS, CHAVE.encode())
    confere(f"M7.3: a chave não está em claro em nenhum dos {n} arquivos da pasta de dados do ensaio", achados == [] and n > 5, achados[:5])
    logs, nl = varre(e.PR, CHAVE.encode()); fora_do_navegador = [a for a in logs if not a.startswith("chrome/")]
    confere("M7.3: nem nos registros da ponte e do motor de mentira, nem em nada da pasta da rodada fora do perfil do navegador de teste", fora_do_navegador == [], fora_do_navegador[:5])
    print("info  perfil do navegador de teste com a chave em algum arquivo:", [a for a in logs if a.startswith("chrome/")][:5] or "nenhum", f"({nl} arquivos varridos na pasta da rodada)")
    guardado = pg.evaluate("JSON.stringify(Object.entries(localStorage)) + JSON.stringify(Object.entries(sessionStorage)) + document.documentElement.outerHTML")
    rotas = json.dumps([api("fontes/lista")[1], api(f"fontes/conversa?sessao={S}")[1], api(f"h/sessao?id={S}&desde=0")[1], api(f"h/trajetoria?id={S}")[1]])
    confere("M7.3: a chave não volta em rota nenhuma, nem está na página ou no armazenamento do navegador", CHAVE not in rotas and CHAVE not in guardado)
T.fim()

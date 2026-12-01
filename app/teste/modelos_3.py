# Onda modelos e entradas · item 3 (modelo e ESFORÇO), NA TELA.
#   M3.1 conversa no modelo local automático: o controle de esforço NÃO aparece (não se aplica)
#   M3.2 conversa que responde por uma fonte: o seletor mostra Esforço (Padrão · Baixo · Médio · Alto), "Padrão" marcado
#   M3.3 escolhido "Alto": o servidor guarda, a linha do compositor diz "esforço alto" e o CORPO enviado ao provedor simulado leva o campo
#        (o motor de mentira devolve na resposta o `reasoning_effort` que recebeu); sob a resposta: "respondido por … · modelo · esforço alto"
#   M3.4 de volta a "Padrão": o campo não vai mais no corpo e a linha some
# Tudo simulado e sintético (teste/ensaio_tela.py). Uso: R10_DIR=<rascunho> python3 teste/modelos_3.py
import json, os
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_modelos")
SERV = {"id": "servidor-de-ensaio-a1b2c3", "nome": "Servidor de ensaio", "tipo": "local", "protocolo": "openai", "base": f"http://127.0.0.1:{T.MOTOR}/v1", "local": True, "ligada": True,
        "criada": "2026-11-13T09:00:00.000Z", "modelos": ["simulado-teste"], "modelos_em": "2026-11-13T09:00:00.000Z", "ultimo_teste": None}
def antes(e): json.dump({"fontes": {SERV["id"]: SERV}, "favoritos": []}, open(f"{e.DADOS}/fontes.json", "w"))
with T.ensaio("m3", antes=antes) as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    seletor = pg.locator("button[title^='Modelo desta conversa']"); dlg = pg.get_by_role("dialog", name="Escolher o modelo"); esf = dlg.locator("[data-esforco]")
    S = e.conversa_nova()
    seletor.click(); dlg.wait_for(timeout=8000)
    confere("M3.1: no modelo local automático o controle de esforço não aparece", esf.count() == 0 and pg.locator("[data-esforco-atual]").count() == 0)
    dlg.get_by_role("radiogroup", name="Servidor de ensaio").get_by_role("radio").first.click()
    confere("M3 (preparo): a conversa passou para a fonte", espera(lambda: api(f"fontes/conversa?sessao={S}")[1].get("fonte") == SERV["id"] and "Servidor de ensaio" in seletor.inner_text(), 10))
    seletor.click(); dlg.wait_for(timeout=8000)
    confere("M3.2: com fonte, o seletor mostra Esforço com Padrão marcado", espera(lambda: esf.count() == 1, 8) and [b.inner_text() for b in esf.get_by_role("button").all()] == ["Padrão", "Baixo", "Médio", "Alto"]
            and esf.get_by_role("button", name="Padrão").get_attribute("aria-pressed") == "true")
    esf.get_by_role("button", name="Alto").click()
    confere("M3.3: o servidor guardou o esforço e o botão fica marcado", espera(lambda: api(f"fontes/conversa?sessao={S}")[1].get("esforco") == "alto" and esf.get_by_role("button", name="Alto").get_attribute("aria-pressed") == "true", 10), api(f"fontes/conversa?sessao={S}")[1])
    e.foto("seletor_esforco")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    linha = pg.locator("[data-esforco-atual]")
    confere("M3.3: a linha do compositor diz 'esforço alto'", espera(lambda: linha.count() == 1 and linha.inner_text() == "esforço alto", 8), linha.inner_text() if linha.count() else None)
    e.campo().fill("qual esforço chegou?"); pg.keyboard.press("Enter")
    confere("M3.3: o corpo enviado ao provedor simulado carregou o esforço escolhido (reasoning_effort: high)", espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == 1)(e.proj(S)), 20) and "Esforço recebido no corpo do pedido: high" in e.proj(S)["mensagens"][-1]["texto"], e.proj(S)["mensagens"][-1]["texto"])
    por = pg.locator("[data-respondido-por]")
    confere("M3.3: sob a resposta: quem respondeu · modelo · esforço", espera(lambda: por.count() >= 1 and "Servidor de ensaio · simulado-teste · esforço alto" in por.last.inner_text(), 10), por.last.inner_text() if por.count() else None)
    e.foto("resposta_com_esforco")
    seletor.click(); dlg.wait_for(timeout=8000); esf.get_by_role("button", name="Padrão").click()
    confere("M3.4: de volta ao padrão, o servidor não guarda esforço", espera(lambda: "esforco" not in api(f"fontes/conversa?sessao={S}")[1], 10), api(f"fontes/conversa?sessao={S}")[1])
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    e.campo().fill("e agora, qual esforço?"); pg.keyboard.press("Enter")
    confere("M3.4: sem escolha, o campo não vai no corpo e a linha do compositor some", espera(lambda: (lambda p: p["status"] == "idle" and len(p["turnos"]) == 2)(e.proj(S)), 20) and "pedido: nenhum" in e.proj(S)["mensagens"][-1]["texto"] and linha.count() == 0, e.proj(S)["mensagens"][-1]["texto"])
    confere("M3.4: a resposta sem esforço não diz esforço; a anterior continua dizendo", "esforço" not in por.last.inner_text() and "esforço alto" in por.first.inner_text(), [por.first.inner_text(), por.last.inner_text()])
T.fim()

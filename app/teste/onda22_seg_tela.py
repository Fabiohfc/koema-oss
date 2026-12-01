"""Onda 22 · segurança da 18n: texto exato, confirmação, /predador e nuvem por caso.
Uso: R10_DIR=<rascunho> R10_TMUX_DIR=<pasta curta> KOEMA_PRINTS=<fotos> python3 teste/onda22_seg_tela.py
Dados sintéticos, servidor real do app e motor simulado; T.ensaio fotografa 390/768/1280 claro/escuro e limpa por PID.
"""
import hashlib
from pathlib import Path
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3462, 3463, 9743
T.B = f"http://127.0.0.1:{T.PONTE}"
LARGURAS = ((1280, 820), (768, 1024), (390, 844))

with T.ensaio("onda22_seg", inspeciona_casa=False, amb={"KOEMA_GATEWAY_PORT": "9"}) as e:
    pg, confere, espera = e.pg, T.confere, T.espera
    foto = lambda nome, **k: e.foto(nome, larguras=LARGURAS, **k)
    casos = lambda: e.api("p/casos")[1]["casos"]
    envios = []
    pg.on("request", lambda r: envios.append(r.post_data_json) if r.method == "POST" and r.url.endswith("/api/k/p/abrir") else None)

    def digita(campo, texto):
        campo.click(); pg.keyboard.press("Control+a"); pg.keyboard.type(texto, delay=10)
        confere("teclado: texto inteiro no campo", campo.input_value() == texto)

    def verifica_caso(texto, corpo, antes):
        confere("abertura envia exatamente o texto mostrado e sua marca", corpo["itens"] == [{"texto": texto}] and corpo.get("texto_confirmado") == hashlib.sha256(texto.encode()).hexdigest(), corpo)
        pg.wait_for_selector("[data-caderno]", timeout=15000)
        id_caso = pg.url.rsplit("/", 1)[-1]
        estado = e.api(f"p/caso?id={id_caso}")[1]["caso"]
        confere("só o clique criou um caso", len(casos()) == antes + 1)
        confere("texto guardado é idêntico ao confirmado", (Path(estado["dir"]) / "alvo/item-1.txt").read_text() == texto)
        nuvem = pg.get_by_role("switch", name="Pode usar nuvem", exact=True)
        confere("nuvem por caso visível e padrão local", nuvem.is_visible() and nuvem.get_attribute("aria-checked") == "false" and not estado.get("nuvem_permitida") and "fechado" in pg.locator("[data-nuvem]").inner_text())
        return id_caso, nuvem

    # A guarda real do servidor recusa texto sem a confirmação da revisão.
    pg.goto(e.B + "/#/predador"); pg.get_by_label("Mensagem para Predador", exact=True).wait_for(timeout=15000)
    if pg.get_by_role("button", name="Criar pasta e liberar", exact=True).count():
        foto("pasta_pendente")
        pg.get_by_role("button", name="Criar pasta e liberar", exact=True).click()
        confere("pasta sintética liberada", espera(lambda: not pg.get_by_label("Mensagem para Predador", exact=True).is_disabled()))
    foto("predador_inicial")
    n = len(casos())
    status, recusado = e.api("p/abrir", {"itens": [{"texto": "Texto sintético sem confirmação onda22"}], "intencao": "estudar"})
    confere("sem confirmação do texto o servidor recusa", status == 400 and recusado.get("texto_nao_confirmado") is True and len(casos()) == n, recusado)
    base_envios = len(envios)
    digita(pg.get_by_label("Mensagem para Predador", exact=True), "Estude a ideia de um aplicativo de notas sintéticas onda22")
    pg.keyboard.press("Enter")
    pg.get_by_role("button", name="Caderno de achados", exact=True).wait_for(timeout=15000)
    foto("pergunta_ate_onde")
    pg.get_by_role("button", name="Caderno de achados", exact=True).click()
    pg.get_by_role("button", name="Nada a restringir", exact=True).wait_for(); foto("pergunta_restricoes")
    pg.get_by_role("button", name="Nada a restringir", exact=True).click()
    revisao = pg.get_by_label("O caso abre com este texto", exact=True); revisao.wait_for()
    confere("revisão mostra texto antes de abrir", bool(revisao.input_value()) and len(casos()) == n and len(envios) == base_envios)
    foto("texto_proposto", alvo="[data-texto-do-caso]")
    texto = "Estudar catálogo sintético ONDA22.\nSó listar comportamentos observáveis."
    digita(revisao, texto); pg.keyboard.press("Tab")
    confere("editar não abre nem envia caso", len(casos()) == n and len(envios) == base_envios and revisao.input_value() == texto)
    foto("texto_exato_editado", alvo="[data-texto-do-caso]")
    with pg.expect_request(lambda r: r.method == "POST" and r.url.endswith("/p/abrir")) as pedido:
        pg.get_by_role("button", name="Confirmar", exact=True).click()
    id_caso, nuvem = verifica_caso(texto, pedido.value.post_data_json, n)
    foto("caso_local")

    # Abrir nuvem pede confirmação; cancelar não altera o caso. Não despacha nem chama nuvem real.
    nuvem.focus(); pg.keyboard.press("Space"); e.dlg().wait_for(timeout=10000)
    confere("nuvem exige confirmação própria", "Abrir este caso para nuvem?" in e.dlg().inner_text() and not e.api(f"p/caso?id={id_caso}")[1]["caso"].get("nuvem_permitida"))
    foto("nuvem_confirmacao")
    e.dlg().get_by_role("button", name="Cancelar", exact=True).click()
    confere("cancelar mantém local", nuvem.get_attribute("aria-checked") == "false")
    foto("nuvem_cancelada")
    nuvem.click(); e.dlg().wait_for(); e.dlg().get_by_role("button").last.click()
    confere("aceitar abre só este caso", espera(lambda: nuvem.get_attribute("aria-checked") == "true") and e.api(f"p/caso?id={id_caso}")[1]["caso"].get("nuvem_permitida") is True)
    foto("nuvem_aberta")
    nuvem.click()
    confere("fechar devolve o caso ao local", espera(lambda: nuvem.get_attribute("aria-checked") == "false"))
    foto("nuvem_fechada")
    nuvem.click(); e.dlg().wait_for(); e.dlg().get_by_role("button").last.click()
    confere("primeiro caso aberto para provar independência do seguinte", espera(lambda: nuvem.get_attribute("aria-checked") == "true"))
    foto("primeiro_caso_nuvem_reaberta")

    # A conversa entrega o cartão real de p/comando. Cancelar e reconhecer nunca criam caso.
    sessao = e.conversa_nova(); n = len(casos()); antes_envios = len(envios)
    comando = "/predador Estudar o catálogo sintético do ensaio ONDA22-COMANDO"
    digita(e.campo(), comando); pg.keyboard.press("Enter")
    cartao = pg.locator("[data-comando-predador]"); cartao.wait_for(timeout=15000)
    texto_cmd = comando.removeprefix("/predador ")
    confere("/predador mostra o texto completo antes de abrir", cartao.locator("[data-texto-exato] .k-label").text_content() == "O caso abre com este texto" and cartao.locator("[data-texto-exato] p").last.inner_text() == texto_cmd and len(casos()) == n and len(envios) == antes_envios)
    foto("comando_cartao_texto_exato", alvo="[data-comando-predador]")
    cartao.get_by_role("button", name="Cancelar", exact=True).click()
    confere("/predador cancelar não cria caso", cartao.count() == 0 and len(casos()) == n)
    foto("comando_cancelado")
    digita(e.campo(), comando); pg.keyboard.press("Enter"); cartao.wait_for()
    with pg.expect_request(lambda r: r.method == "POST" and r.url.endswith("/p/abrir")) as pedido:
        cartao.get_by_role("button", name="Abrir caso", exact=True).click()
    segundo, nuvem2 = verifica_caso(texto_cmd, pedido.value.post_data_json, n)
    confere("caso seguinte nasce local independentemente do anterior", segundo != id_caso and not e.api(f"p/caso?id={segundo}")[1]["caso"].get("nuvem_permitida") and e.api(f"p/caso?id={id_caso}")[1]["caso"].get("nuvem_permitida") is True)
    foto("comando_caso_aberto_local")

T.fim()

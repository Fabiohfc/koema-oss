# Onda modelos e entradas · item 4 (ditado no compositor), NA TELA. Nenhum modelo de voz é carregado: o áudio é SINTÉTICO (um tom gerado no
# navegador de teste) e quem "transcreve" é o motor de voz SIMULADO que a ponte usa no ensaio (devolve o tamanho do áudio recebido).
#   M4.1 motor de voz não instalado (a resposta do servidor é trocada pelo teste): o botão existe, não grava, e a linha diz por quê, sem caminho
#   M4.2 sentido Microfone DESLIGADO (estado de verdade do ensaio): não grava; a linha manda ligar o sentido
#   M4.3 tudo disponível: grava (botão vira "N s · parar"), para, manda o áudio a voz/transcrever (base64, tipo de áudio, onde: local), o motor
#        SIMULADO do ensaio devolve o texto e ele entra NO CAMPO para revisão; NADA é enviado sozinho (nenhum turno nasce)
#   M4.4 o servidor recusa transcrever com o microfone desligado (403) e qualquer destino que não seja local
# Uso: R10_DIR=<rascunho> python3 teste/modelos_4.py
import base64, json, os, re
import ensaio_tela as T
os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_onda_modelos")
MIC_SINTETICO = """navigator.mediaDevices.getUserMedia = async () => { const c = new AudioContext(), o = c.createOscillator(), d = c.createMediaStreamDestination(); o.connect(d); o.start(); window.__micPedido = (window.__micPedido || 0) + 1; return d.stream; };"""
def estado(disponivel, ligado):
    return json.dumps({"local": True, "microfone": {"ligado": ligado}, "fila": {"esperando": 0, "teto": 3}, "limites": {"audio_bytes": 262144, "audio_segundos": 60, "texto_caracteres": 2000, "formatos": ["audio/webm"]},
                       "transcrever": {"disponivel": disponivel, "motivo": None if disponivel else "não disponível: o Python do ambiente de voz não existe em /home/alguem/.koema/voz/python"}, "falar": {"disponivel": False, "motivo": "x"}, "avisos": []})
with T.ensaio("m4") as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera
    pg.add_init_script(MIC_SINTETICO)
    S = e.conversa_nova(); mic = pg.locator("[data-ditado]"); linha = pg.locator("[data-ditado-aviso]")
    real = api("voz/estado")[1]
    confere("M4 (preparo): no ensaio a voz é SIMULADA (nenhum modelo é carregado) e o microfone nasce desligado", real["transcrever"]["disponivel"] is True and real["microfone"]["ligado"] is False and any("SIMULADO" in a for a in real["avisos"]), [real["transcrever"], real["avisos"]])
    # ---------- microfone desligado (estado de verdade do ensaio) ----------
    confere("M4.2: o botão de microfone está no compositor e diz que agora não dá", espera(lambda: mic.count() == 1 and mic.is_visible() and "indisponível" in (mic.get_attribute("aria-label") or ""), 10), mic.get_attribute("aria-label") if mic.count() else None)
    mic.click()
    confere("M4.2: com o sentido Microfone desligado não grava e manda ligar o sentido", espera(lambda: linha.count() == 1 and "Microfone desligado" in linha.inner_text() and "Sentidos" in linha.inner_text(), 8) and mic.get_attribute("data-fase") == "parado" and not pg.evaluate("window.__micPedido"), linha.inner_text() if linha.count() else None)
    st, r = api("voz/transcrever", {"audio_base64": "AAAA", "mime": "audio/webm", "onde": "local"})
    confere("M4.4: o servidor recusa transcrever com o microfone desligado (403)", st == 403 and "Microfone desligado" in r.get("erro", ""), [st, r.get("erro")])
    st, r = api("voz/transcrever", {"audio_base64": "AAAA", "mime": "audio/webm", "onde": "nuvem"})
    confere("M4.4: e recusa qualquer destino que não seja local", st == 403 and "só local" in r.get("erro", ""), [st, r.get("erro")])
    # ---------- motor de voz não instalado (resposta que o servidor dá fora do ensaio quando falta a peça) ----------
    pg.route("**/api/k/voz/estado", lambda r: r.fulfill(status=200, content_type="application/json", body=estado(False, False))); pg.reload(); e.campo().wait_for(timeout=15000)
    espera(lambda: "indisponível" in (mic.get_attribute("aria-label") or ""), 10); mic.click()
    confere("M4.1: sem motor de voz, não grava e a linha diz por quê, sem caminho de pasta", espera(lambda: linha.count() == 1 and "o motor de voz não está instalado" in linha.inner_text(), 8) and "/home" not in linha.inner_text() and "alguem" not in linha.inner_text()
            and mic.get_attribute("data-fase") == "parado" and not pg.evaluate("window.__micPedido"), linha.inner_text() if linha.count() else None)
    e.foto("ditado_sem_motor")
    pg.unroute("**/api/k/voz/estado")
    # ---------- tudo disponível: liga o sentido Microfone (no ensaio o "ligar" é anotado, nada é ligado na máquina) ----------
    st, r = api("o3/sentidos/ligar", {"sentido": "microfone"}); texto_exato = r.get("resumo") or (r.get("extra") or {}).get("resumo") or r.get("confirmacao") or ""
    st2, r2 = api("o3/sentidos/ligar", {"sentido": "microfone", "confirmacao": texto_exato})
    confere("M4.3 (preparo): sentido Microfone ligado com o texto exato do servidor", st == 428 and st2 == 200 and api("voz/estado")[1]["microfone"]["ligado"] is True, [st, st2, str(r)[:160]])
    pedidos = []
    def espia(rota): pedidos.append(rota.request.post_data_json); rota.continue_()
    pg.route("**/api/k/voz/transcrever", espia); pg.reload(); e.campo().wait_for(timeout=15000)
    confere("M4.3 (preparo): com motor e microfone, o botão diz 'Ditar'", espera(lambda: (mic.get_attribute("aria-label") or "").startswith("Ditar: o texto vai para o campo"), 10), mic.get_attribute("aria-label"))
    e.campo().fill("Koema,"); n0 = len(e.proj(S)["turnos"]); mic.click()
    confere("M4.3: gravando: o botão mostra os segundos e 'parar'", espera(lambda: mic.get_attribute("data-fase") == "gravando" and "parar" in mic.inner_text(), 8), mic.inner_text())
    e.foto("ditado_gravando", larguras=((390, 844),))
    pg.wait_for_timeout(1500); mic.click()
    confere("M4.3: o texto transcrito (pelo motor SIMULADO do ensaio) entra NO CAMPO, junto do que já estava", espera(lambda: re.fullmatch(r"Koema, \(SIMULADO\) áudio de \d+ bytes", e.campo().input_value()) is not None, 15), e.campo().input_value())
    p = pedidos[0] if pedidos else {}
    confere("M4.3: a tela mandou áudio de verdade (base64 não vazio), o tipo e 'onde: local'", len(pedidos) == 1 and len(base64.b64decode(p.get("audio_base64", "") or "")) > 200 and str(p.get("mime", "")).startswith("audio/") and p.get("onde") == "local", [len(p.get("audio_base64", "")), p.get("mime"), p.get("onde")])
    pg.wait_for_timeout(1200)
    confere("M4.3: NADA foi enviado sozinho: nenhum turno nasceu e a linha manda revisar", len(e.proj(S)["turnos"]) == n0 and "revise antes de enviar" in linha.inner_text() and mic.get_attribute("data-fase") == "parado", linha.inner_text())
    e.foto("ditado_no_campo")
    pg.keyboard.press("Enter")
    confere("M4.3: enviar continua sendo ato da pessoa (Enter): o turno nasce com o texto revisado", espera(lambda: len(e.proj(S)["turnos"]) == n0 + 1 and any(m["texto"].startswith("Koema, (SIMULADO)") for m in e.proj(S)["mensagens"]), 20))
    confere("M4.3: depois de enviar, a linha 'revise antes de enviar' sai", espera(lambda: linha.count() == 0, 8))
    pg.unroute("**/api/k/voz/transcrever")
    api("o3/sentidos/desligar", {"sentido": "microfone"})
T.fim()

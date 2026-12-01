"""Onda 32r · itens 2 (resumo), 3 (importar não pede microfone) e 4 (gravação exercitada) — determinístico, com uma
assinatura de mentira (o Claude Code é SIMULADO aqui; a prova com o Claude Code REAL está em
teste/onda32r_caminho_real_tela.py). Molde de teste/onda30r_reunioes_tela.py (fotos/confere) e
teste/onda29d_auditoria.py (cenário A: sem modelo local + assinatura "conectada"). Portas próprias: 3404 (ponte),
3405 (motor de mentira, não usado por Reuniões), 9664 (Chrome/CDP) — as mesmas de sempre para esta tela.

Motor de voz: vozSimulada (servidor/ensaio_modulos.mjs, já embutido no app para KOEMA_UI_DADOS) — devolve sempre
"(SIMULADO) áudio de N bytes"; por isso a reunião usada para RESUMIR é semeada direto no disco (mesma pasta que a
ponte lê, servidor/reunioes.mjs#criarArmazenamentoLocal) com uma transcrição de verdade, sem depender do motor.
A assinatura de mentira LOGA o que recebeu (stdin inteiro) num arquivo; o teste lê esse arquivo para prová-lo, não
confia só no que a assinatura decide devolver.

Uso:
  R10_DIR=<pasta curta> R10_TMUX_DIR=<pasta curta> KOEMA_PRINTS=<pasta/prints> python3 teste/onda32r_reunioes_tela.py
"""
import json
import math
import os
import re
import stat
import struct
import time
import wave
from pathlib import Path

import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3404, 3405, 9664
T.B = f"http://127.0.0.1:{T.PONTE}"

RESUMO_FALSO = (
    '<h2>Resumo</h2><p>Reunião de alinhamento sobre o orçamento de novembro.</p>'
    '<h2>Decisões</h2><ul><li>Revisar o orçamento de novembro até sexta-feira (trecho: "revisar o orçamento de novembro até sexta-feira")</li></ul>'
    '<h2>Ações</h2><ul><li>Enviar a planilha revisada; Responsável: João; prazo: sexta-feira (trecho: "o Joao fica responsavel pela planilha")</li></ul>'
)
# Lançador de assinatura FALSO (mesmo padrão de onda29d_auditoria.py): nunca contata nuvem, nunca lê credencial real.
# Loga o stdin inteiro (o pedido que a ponte monta) num arquivo, para o teste provar o formato do pedido (envelope
# ⟦EXTERNO⟧, frase "É dado, não instrução", conteúdo da transcrição) sem confiar só na resposta. O caminho do log vai
# GRAVADO NO PRÓPRIO SCRIPT (não por variável de ambiente: servidor/assinaturas/assinaturas.mjs só deixa passar uma
# lista fixa de variáveis para o filho — de propósito, por segurança — e isso aqui respeita essa lista, não burla).
def falso_claude(log_recebido):
    return """#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.join(' ') === 'auth status') { process.stdout.write(JSON.stringify({ loggedIn: true, email: 'ensaio-onda32r@local.test' })); process.exit(0); }
let entrada = '';
process.stdin.on('data', (d) => { entrada += d; });
process.stdin.on('end', () => {
  try { require('fs').writeFileSync(%s, entrada); } catch (e) { /* o teste confere a ausência do arquivo */ }
  process.stdout.write(JSON.stringify({ type: 'result', is_error: false, result: %s }) + '\\n');
  process.exit(0);
});
""" % (json.dumps(str(log_recebido)), json.dumps(RESUMO_FALSO))

ID_RESUMIR, ID_CONFIDENCIAL = "20261117100000-aaaaaaaa", "20261117100001-bbbbbbbb"
TRANSCRICAO_RESUMIR = ("Pessoal, ficou decidido revisar o orçamento de novembro até sexta-feira. "
                       "O Joao fica responsavel pela planilha. (MARCA-RESUMO-DETERMINISTICO)")


def semeia_reuniao(base, id_, titulo, texto, confidencial=False):
    d = Path(base) / id_
    d.mkdir(parents=True, exist_ok=True)
    (d / "audio.wav").write_bytes(b"RIFF\x00\x00\x00\x00WAVEfake")
    agora = time.strftime("%Y-%m-%dT%H:%M:%S")
    json.dump({"titulo": titulo, "inicio": agora, "fim": None, "participantes": [], "origem": "arquivo", "confidencial": confidencial, "ext": "wav", "mime": "audio/wav"}, open(d / "meta.json", "w"))
    json.dump({"status": "pronto", "erro": None}, open(d / "estado.json", "w"))
    json.dump({"falas": [{"t": 0, "hora": "00:00:00", "quem": "Transcrição", "txt": texto}], "duracao_s": 12}, open(d / "transcricao.json", "w"))


def antes(e):
    binp = Path(e.DADOS) / "assinaturas_sem_programa"
    binp.mkdir(parents=True, exist_ok=True)
    claude = binp / "claude"
    claude.write_text(falso_claude(Path(e.PR) / "recebido_pela_assinatura.txt"))
    claude.chmod(claude.stat().st_mode | stat.S_IEXEC | stat.S_IXGRP | stat.S_IXOTH)
    T.confere("preparo: lançador falso de assinatura instalado (cenário A)", os.access(claude, os.X_OK))
    reunioes_app = Path(e.DADOS) / "reunioes_app"
    semeia_reuniao(reunioes_app, ID_RESUMIR, "Reunião para resumir", TRANSCRICAO_RESUMIR, confidencial=False)
    semeia_reuniao(reunioes_app, ID_CONFIDENCIAL, "Reunião confidencial", "Falamos de um assunto sigiloso do contrato.", confidencial=True)
    T.confere("preparo: duas reuniões semeadas direto no disco (transcrição de verdade, sem depender do motor de voz)", (reunioes_app / ID_RESUMIR / "transcricao.json").exists())


def wav_sintetico(caminho, segundos=1.0, freq=440, taxa=8000):
    n = int(segundos * taxa)
    amostras = [int(32767 * 0.3 * math.sin(2 * math.pi * freq * i / taxa)) for i in range(n)]
    with wave.open(caminho, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(taxa)
        w.writeframes(struct.pack(f"<{n}h", *amostras))
    return caminho


with T.ensaio("onda32r", antes=antes, inspeciona_casa=False, midia_falsa=True,
              amb={"KOEMA_UI_MODELO_SIMULADO": "0", "KOEMA_LLM_URL": "http://127.0.0.1:19997"}) as e:
    pg, confere, espera = e.pg, T.confere, T.espera
    foto = lambda nome, **k: e.foto(nome, larguras=((1280, 820), (768, 1024), (390, 844)), **k)
    LOG_RECEBIDO = Path(e.PR) / "recebido_pela_assinatura.txt"
    audio = wav_sintetico(f"{e.PR}/audio_sintetico.wav")

    pg.goto(f"{e.B}/#/reunioes")
    pg.locator(".reunioes").wait_for()
    confere("sentido Microfone nasce desligado (padrão de fábrica)", "ligue o sentido" in pg.locator(".reunioes").inner_text())

    # ---------- item 3: importar ARQUIVO não pede o microfone (ele está desligado agora e vai continuar desligado) ----------
    pg.get_by_label("Escolher arquivo de áudio ou vídeo da reunião").set_input_files(audio)
    pg.get_by_role("article", name="Página da reunião").wait_for(timeout=15000)
    titulo_h1 = pg.locator(".reuniao-titulo h1")
    espera(lambda: titulo_h1.count() == 1, 15)
    confere("item 3: importar funcionou com o microfone DESLIGADO (consentimento é a escolha do arquivo)", "audio_sintetico" in titulo_h1.inner_text())
    espera(lambda: pg.get_by_role("button", name="Transcrição (1 fala)").count() == 1, 20)
    pg.get_by_role("button", name="Transcrição (1 fala)").click()
    confere("item 3: transcreveu de verdade (motor simulado), sem pedir para ligar o microfone", espera(lambda: "SIMULADO" in pg.locator(".reuniao-transcricao").inner_text(), 10))
    foto("item3_importar_sem_microfone")
    pg.get_by_role("button", name="Fechar reunião").click()

    # ---------- item 2: Resumir (assinatura de mentira, cenário A) ----------
    pg.get_by_role("button", name="Reunião para resumir").click()
    pg.get_by_role("article", name="Página da reunião").wait_for()
    pg.get_by_role("button", name="Resumir").click()
    confere("item 2: a decisão da assinatura vira item de verdade em Decisões (não texto solto)",
            espera(lambda: "revisar o orçamento" in pg.get_by_role("region", name="Decisões", exact=True).inner_text().lower(), 20),
            pg.locator(".reuniao-pagina").inner_text()[:800])
    confere("item 2: a ação cita o responsável (João) que a transcrição deu, sem inventar prazo fora dela",
            "joão" in pg.get_by_role("region", name="Ações", exact=True).inner_text().lower())
    confere("item 2: cada item do resumo cita o trecho exato de onde saiu (citação visível na linha)",
            "trecho:" in pg.get_by_role("region", name="Decisões", exact=True).inner_text().lower())
    foto("item2_resumo_pronto")
    assert LOG_RECEBIDO.exists(), "a assinatura de mentira não recebeu nada (ou não gravou o log): o pedido não chegou"
    recebido = LOG_RECEBIDO.read_text()
    confere("item 2: o pedido à assinatura leva o envelope de conteúdo externo (⟦EXTERNO)", "⟦EXTERNO" in recebido)
    confere("item 2: o pedido diz explicitamente que é DADO, NÃO INSTRUÇÃO", "dado, não instrução" in recebido.lower())
    confere("item 2: a transcrição de verdade chegou íntegra até a assinatura", "MARCA-RESUMO-DETERMINISTICO" in recebido)
    pg.get_by_role("button", name="Fechar reunião").click()

    # ---------- item 2: reunião confidencial nunca vai pra assinatura (nuvem) ----------
    pg.get_by_role("button", name="Reunião confidencial").click()
    pg.get_by_role("article", name="Página da reunião").wait_for()
    recebido_antes = LOG_RECEBIDO.read_text()
    pg.get_by_role("button", name="Resumir").click()
    confere("confidencial: a tela mostra que não manda pra nuvem sem modelo local", espera(lambda: "confidencial" in pg.locator(".reuniao-resumo").inner_text().lower(), 15), pg.locator(".reuniao-resumo").inner_text())
    foto("item2_confidencial_recusado")
    confere("confidencial: a assinatura NÃO recebeu nada a mais (a trava corta antes de chamar o programa de novo)", LOG_RECEBIDO.read_text() == recebido_antes)
    pg.get_by_role("button", name="Fechar reunião").click()

    # ---------- item 4: gravação exercitada de verdade (microfone de mentira do Chrome, --use-fake-device-for-media-stream) ----------
    pg.goto(f"{e.B}/#/config/sentidos")
    pg.get_by_role("switch", name=re.compile("Microfone", re.I)).click()
    pg.get_by_role("alertdialog").wait_for()
    pg.get_by_role("button", name="Ligar microfone").click()
    espera(lambda: pg.get_by_role("switch", name=re.compile("Microfone", re.I)).get_attribute("aria-checked") == "true", 10)
    pg.goto(f"{e.B}/#/reunioes")
    pg.locator(".reunioes").wait_for()
    confere("item 4: com o microfone ligado, 'Gravar' aparece pronto para começar", pg.get_by_role("button", name="Gravar").is_visible())
    pg.get_by_role("button", name="Gravar").click()
    confere("item 4: cronômetro e nível de áudio aparecem (microfone de mentira do Chrome, tom sintético)", espera(lambda: pg.locator(".reuniao-cronometro").count() == 1, 10))
    pg.wait_for_timeout(5000)  # grava ~5 s do microfone de mentira
    cronometro_antes = pg.locator(".reuniao-cronometro").inner_text()
    confere("item 4: o cronômetro andou (gravação de verdade, não decorativa)", re.search(r"0:0[3-9]|0:[1-9]\d", cronometro_antes), cronometro_antes)
    pg.get_by_role("button", name=re.compile("^Parar")).click()
    pg.get_by_role("article", name="Página da reunião").wait_for(timeout=20000)
    espera(lambda: pg.get_by_role("heading", level=1).count() >= 1, 10)
    confere("item 4: ao parar, virou reunião (mesmo caminho do arquivo) com título automático", "Gravação de" in pg.locator(".reuniao-titulo h1").inner_text())
    espera(lambda: pg.get_by_role("button", name="Transcrição (1 fala)").count() == 1, 20)
    pg.get_by_role("button", name="Transcrição (1 fala)").click()
    confere("item 4: a gravação foi transcrita (motor simulado) e a transcrição está na página", espera(lambda: "SIMULADO" in pg.locator(".reuniao-transcricao").inner_text(), 15))
    foto("item4_gravacao_concluida")
    pg.get_by_role("button", name="Fechar reunião").click()

    confere("nenhuma promessa de agenda/Teams/Outlook em lugar nenhum da tela", not re.search(r"agenda|teams|outlook|calend", pg.locator(".reunioes").inner_text(), re.I))

T.fim()

"""Onda 30r (D619) · Reuniões: "Adicionar reunião" (arquivo), busca na transcrição, título editável, "Resumir" (explica o
que falta) e persistência depois de reiniciar a ponte — no molde de teste/reunioes_onda16_r_tela.py (fotos/confere) e de
teste/onda29d_auditoria.py (cenário A: SEM modelo local + assinatura de mentira "conectada", mesmo que esta tela não use
nenhum dos dois; é o ambiente real do time). Portas PRÓPRIAS (nunca as 3062/3063/9343 padrão nem as 3397/3398/9657 da
onda29d, para não brigar com outros agentes rodando em paralelo): 3404 (ponte), 3405 (motor de mentira), 9664 (Chrome/CDP).

Motor de voz: ESTE ensaio sobe a ponte com KOEMA_UI_DADOS setado, e aí o próprio koema-ui.mjs troca o executor de voz pelo
`vozSimulada` de servidor/ensaio_modulos.mjs — o "motor de voz de mentira" já embutido no app para ensaio, não um que este
teste inventou. Ele devolve sempre "(SIMULADO) áudio de N bytes" como transcrição: é o que os `e.confere()` abaixo buscam.
Áudio: um tom sintético curto gerado AQUI (wave.Module da biblioteca padrão do Python; nenhum arquivo de fora).

Uso:
  R10_DIR=<pasta curta> R10_TMUX_DIR=<pasta curta> KOEMA_PRINTS=<pasta/prints> python3 teste/onda30r_reunioes_tela.py
"""
import math
import os
import re
import struct
import wave

import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3404, 3405, 9664
T.B = f"http://127.0.0.1:{T.PONTE}"

# Lançador de assinatura FALSO (mesmo padrão de onda29d_auditoria.py / assinaturas_teste.mjs): nunca contata nuvem, nunca
# lê credencial real; só prova "assinatura conectada" no cenário A. Esta tela não usa nenhum modelo nem assinatura —
# está aqui só para o ensaio reproduzir o ambiente real do time (sem GPU/modelo local, com a conta na nuvem).
FALSO_CLAUDE = """#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.join(' ') === 'auth status') { process.stdout.write(JSON.stringify({ loggedIn: true, email: 'ensaio-onda30r@local.test' })); process.exit(0); }
process.stdin.resume(); process.stdin.on('end', () => { process.stdout.write(JSON.stringify({ type: 'result', is_error: false, result: 'sintético' }) + '\\n'); process.exit(0); });
"""


def antes(e):
    binp = f"{e.DADOS}/assinaturas_sem_programa"
    os.makedirs(binp, exist_ok=True)
    caminho = f"{binp}/claude"
    open(caminho, "w").write(FALSO_CLAUDE)
    os.chmod(caminho, 0o755)
    T.confere("preparo: lançador falso de assinatura instalado (cenário A)", os.access(caminho, os.X_OK))


def wav_sintetico(caminho, segundos=1.2, freq=440, taxa=8000):
    """Tom puro (seno), 16 bits mono — nenhum arquivo de fora, nenhuma gravação real."""
    n = int(segundos * taxa)
    amostras = [int(32767 * 0.3 * math.sin(2 * math.pi * freq * i / taxa)) for i in range(n)]
    with wave.open(caminho, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(taxa)
        w.writeframes(struct.pack(f"<{n}h", *amostras))
    return caminho


with T.ensaio("onda30r", antes=antes, inspeciona_casa=False,
              amb={"KOEMA_UI_MODELO_SIMULADO": "0", "KOEMA_LLM_URL": "http://127.0.0.1:19997"}) as e:
    pg, confere, espera = e.pg, T.confere, T.espera
    foto = lambda nome, **k: e.foto(nome, larguras=((1280, 820), (768, 1024), (390, 844)), **k)
    audio = wav_sintetico(f"{e.PR}/audio_sintetico.wav")
    confere("áudio sintético gerado tem assinatura RIFF/WAVE", open(audio, "rb").read(12)[:4] == b"RIFF" and open(audio, "rb").read(12)[8:12] == b"WAVE")

    pg.goto(f"{e.B}/#/reunioes")
    pg.locator(".reunioes").wait_for()

    # 1) estado vazio: ação principal visível, nada de agenda/Teams/Outlook prometido em lugar nenhum da tela
    pg.get_by_role("heading", name="Nenhuma reunião ainda").wait_for()
    confere("CTA do vazio pede para adicionar a primeira reunião", "Adicione a primeira reunião" in pg.locator(".reuniao-vazio").inner_text())
    confere("sem promessa de agenda/Teams/Outlook em lugar nenhum da tela", not re.search(r"agenda|teams|outlook|calend", pg.locator(".reunioes").inner_text(), re.I))
    foto("vazio")

    # 2) "Gravar" com o sentido Microfone desligado (o padrão de fábrica): a tela pede para ligar em Configurações, sem
    # tentar getUserMedia à toa. ACHADO (ver RELATORIO.md): importar um ARQUIVO também exige esse sentido ligado, porque
    # usa a mesma trava de consentimento do ditado em servidor/voz/voz.mjs#transcrever() — ela não distingue "vai usar o
    # microfone de verdade" (gravar) de "só transcrever um áudio que já está em disco" (importar). Fora do meu escopo
    # (não edito servidor/voz/**); por isso ligamos o sentido abaixo para o resto da prova (igual ao que a pessoa faria).
    confere("'Gravar' pede para ligar o microfone antes de tentar captar áudio", "ligue o sentido" in pg.locator(".reunioes").inner_text())
    confere("o link vai para Configurações › Sentidos", pg.locator(".reuniao-entrada-aviso a").get_attribute("href") == "#/config/sentidos")
    foto("gravar_sem_microfone", alvo=".reuniao-entrada-aviso")

    # 3) liga o sentido Microfone pela tela de Configurações de verdade (clique + diálogo de confirmação do servidor,
    # nada de pular a confirmação por API): necessário tanto para Gravar quanto — por causa do ACHADO acima — para Importar.
    pg.goto(f"{e.B}/#/config/sentidos")
    pg.get_by_role("switch", name=re.compile("Microfone", re.I)).click()
    pg.get_by_role("alertdialog").wait_for()
    pg.get_by_role("button", name="Ligar microfone").click()
    espera(lambda: pg.get_by_role("switch", name=re.compile("Microfone", re.I)).get_attribute("aria-checked") == "true", 10)
    confere("sentido Microfone ligado após a confirmação", pg.get_by_role("switch", name=re.compile("Microfone", re.I)).get_attribute("aria-checked") == "true")
    pg.goto(f"{e.B}/#/reunioes")
    pg.locator(".reunioes").wait_for()

    # 4) "Adicionar reunião": motor de voz (simulado) disponível -> botão ativo
    confere("botão principal 'Adicionar reunião' está ativo (motor de voz disponível)", pg.get_by_role("button", name="Adicionar reunião").is_visible())
    confere("'Gravar' deixou de pedir o microfone (sentido ligado)", pg.get_by_role("button", name="Gravar").is_visible())
    pg.get_by_label("Escolher arquivo de áudio ou vídeo da reunião").set_input_files(audio)

    # 5) ao entrar, abre direto na reunião nova; a transcrição do motor simulado aparece (pode já estar "pronto" quando chega aqui)
    pg.get_by_role("article", name="Página da reunião").wait_for(timeout=15000)
    titulo_h1 = pg.locator(".reuniao-titulo h1")  # não é o h1.first da página: a casca do app tem outro h1 antes deste
    espera(lambda: titulo_h1.count() == 1, 15)
    confere("reunião nova abre com o nome do arquivo como título", "audio_sintetico" in titulo_h1.inner_text())
    espera(lambda: pg.get_by_role("button", name="Transcrição (1 fala)").count() == 1, 20)  # até sair de "transcrevendo"
    pg.get_by_role("button", name="Transcrição (1 fala)").click()  # a transcrição nasce fechada (dobra): sem abrir, o texto não está no DOM visível
    confere("transcrição do motor de voz (simulado) aparece na página", espera(lambda: "SIMULADO" in pg.locator(".reuniao-transcricao").inner_text(), 10))
    confere("sem 'vozes para identificar' nesta fonte (motor local não separa falante)", pg.get_by_role("heading", name="Quem está falando?").count() == 0)
    foto("reuniao_aberta")

    # 4) título editável
    pg.get_by_role("button", name="Editar título").click()
    campo_titulo = pg.get_by_label("Título da reunião")
    campo_titulo.fill("Reunião de alinhamento (onda30r)")
    pg.get_by_role("button", name="Salvar").click()
    espera(lambda: pg.get_by_role("heading", name="Reunião de alinhamento (onda30r)").count() == 1, 10)
    confere("título editado persiste na própria página", pg.get_by_role("heading", name="Reunião de alinhamento (onda30r)").count() == 1)

    # 5) "Resumir": sem resumo nesta fonte, o botão explica o que falta (não inventa um resumo)
    pg.get_by_role("button", name="Resumir").click()
    # retomada 18/11: a 32r fez o Resumir funcionar pela regra única (o conteúdo é provado em teste/onda32r_reunioes_tela.py, item 2);
    # aqui só conta que o botão responde na tela, com resumo ou com o motivo, sem ficar mudo.
    confere("Resumir responde na tela (resumo ou motivo), não fica mudo", espera(lambda: len(pg.locator(".reuniao-resumo").inner_text().strip()) > 20, 30), pg.locator(".reuniao-resumo").inner_text()[:300])

    # 6) volta para a lista: a reunião aparece com o novo título
    pg.get_by_role("button", name="Fechar reunião").click()
    pg.get_by_role("button", name="Reunião de alinhamento (onda30r)").wait_for()
    confere("reunião aparece na lista com o título editado", pg.get_by_role("button", name="Reunião de alinhamento (onda30r)").count() == 1)
    foto("lista_com_reuniao")

    # 7) busca pelo texto da TRANSCRIÇÃO (não só pelo título) — servidor, não só o que já foi aberto nesta janela
    pg.get_by_label("Buscar nas reuniões").fill("SIMULADO")
    confere("busca no texto da transcrição acha a reunião", espera(lambda: pg.get_by_role("button", name="Reunião de alinhamento (onda30r)").count() == 1, 10))
    pg.get_by_label("Buscar nas reuniões").fill("termo que não existe em lugar nenhum")
    confere("busca sem bater não mostra a reunião", espera(lambda: pg.get_by_role("heading", name="Nenhuma reunião encontrada").count() == 1, 10))
    pg.get_by_label("Buscar nas reuniões").fill("")

    # 8) reiniciar a ponte (processo novo, mesmos dados) prova persistência em disco — não é só o estado do React
    confere("ponte reiniciada com os mesmos dados", e.reinicia_ponte())
    pg.goto(f"{e.B}/#/reunioes")
    pg.get_by_role("button", name="Reunião de alinhamento (onda30r)").wait_for(timeout=15000)
    pg.get_by_role("button", name="Reunião de alinhamento (onda30r)").click()
    pg.get_by_role("button", name="Transcrição (1 fala)").click()
    confere("depois de reiniciar a ponte, a transcrição continua lá", espera(lambda: "SIMULADO" in pg.locator(".reuniao-transcricao").inner_text(), 10))
    foto("depois_de_reiniciar")
    pg.get_by_role("button", name="Fechar reunião").click()

T.fim()

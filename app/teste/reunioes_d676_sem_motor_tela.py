"""D676 (19/11) · Reuniões no pacote do time, SEM motor de voz: "Adicionar reunião" funciona por transcrição de
texto/legenda (nunca telegram-voz); gravação automática e o player de áudio ("Ouvir") ficam FORA do menu/tela, não
só desabilitados. Roda contra o PACOTE (dist/linux-unpacked) via KOEMA_TESTE_SERVIDOR — a prova pedida é "no pacote",
não no servidor-fonte. Sem motor: KOEMA_UI_VOZ_INDISPONIVEL=1 (servidor/koema-ui.mjs, único jeito determinístico de
desligar o motor simulado do ensaio). Portas próprias: 3406 (ponte), 3407 (motor, não usado), 9665 (Chrome/CDP).
Molde: teste/onda32r_reunioes_tela.py.

Uso:
  KOEMA_TESTE_SERVIDOR=<árvore>/dist/linux-unpacked/resources/servidor/koema-ui.mjs \
  R10_DIR=<pasta curta> R10_TMUX_DIR=<pasta curta> KOEMA_PRINTS=<pasta/prints> python3 teste/reunioes_d676_sem_motor_tela.py
"""
import re
from pathlib import Path

import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3406, 3407, 9665
T.B = f"http://127.0.0.1:{T.PONTE}"

SRT = (
    "1\n00:00:00,000 --> 00:00:02,000\nPessoal, bom dia.\n\n"
    "2\n00:00:02,500 --> 00:00:06,000\nFicou decidido revisar o orçamento\nde novembro até sexta-feira.\n"
)

with T.ensaio("d676_sem_motor", inspeciona_casa=False,
              amb={"KOEMA_UI_MODELO_SIMULADO": "0", "KOEMA_LLM_URL": "http://127.0.0.1:19996",
                   "KOEMA_UI_VOZ_INDISPONIVEL": "1"}) as e:
    pg, confere, espera = e.pg, T.confere, T.espera
    foto = lambda nome, **k: e.foto(nome, larguras=((1280, 820), (768, 1024), (390, 844)), **k)
    srt_path = Path(e.PR) / "ata_reuniao.srt"
    srt_path.write_text(SRT, encoding="utf-8")

    pg.goto(f"{e.B}/#/reunioes")
    pg.locator(".reunioes").wait_for()

    # ---------- D676 · item 1: "Adicionar reunião" (áudio) honesto sobre não funcionar sem motor ----------
    confere("sem motor: aviso de 'Adicionar reunião' (áudio) aparece, nomeando o motivo",
            espera(lambda: "ainda não funciona" in pg.locator(".reuniao-entrada-linha").inner_text(), 10),
            pg.locator(".reuniao-entrada-linha").inner_text())

    # ---------- D676 · item 1: importar TRANSCRIÇÃO (texto) funciona SEM motor, pronta na hora ----------
    botao_texto = pg.get_by_role("button", name="Importar transcrição (texto)")
    confere("sem motor: botão 'Importar transcrição (texto)' aparece (sempre disponível, não depende da voz)",
            botao_texto.is_visible())
    pg.get_by_label("Escolher arquivo de transcrição: texto, .srt ou .vtt").set_input_files(str(srt_path))
    pg.get_by_role("article", name="Página da reunião").wait_for(timeout=15000)
    confere("sem motor: a reunião de texto abre JÁ PRONTA (nunca passa por 'Transcrevendo…')",
            pg.get_by_text("Transcrevendo o áudio…").count() == 0)
    espera(lambda: pg.get_by_role("button", name=re.compile(r"Transcrição \(\d+ fala")).count() == 1, 10)
    pg.get_by_role("button", name=re.compile(r"Transcrição \(\d+ fala")).click()
    texto_transcricao = pg.locator(".reuniao-transcricao").inner_text()
    confere("sem motor: a transcrição importada (.srt, sem número/timecode) está na página, íntegra",
            "Pessoal, bom dia." in texto_transcricao and "revisar o orçamento" in texto_transcricao.lower())
    confere("sem motor: reunião de texto NÃO tem seção 'Áudio' (não existe o que ouvir: sem áudio, sem player)",
            pg.get_by_role("button", name=re.compile("^Áudio")).count() == 0)
    foto("item1_texto_importado_sem_motor")
    pg.get_by_role("button", name="Fechar reunião").click()

    # ---------- D676 · item "manter FORA": gravação automática não existe na tela sem motor (não só desabilitada) ----------
    confere("sem motor: 'Gravação automática' (config) está AUSENTE da tela, não cinza/desabilitada",
            pg.get_by_role("button", name="Gravação automática").count() == 0)
    confere("sem motor: nenhuma faixa de aviso de gravação automática no DOM (classe .reuniao-auto-faixa)",
            pg.locator(".reuniao-auto-faixa").count() == 0)

    # ---------- D676: 'Gravar' (microfone) segue honesto sobre o motor, mesmo com o microfone ligado ----------
    pg.goto(f"{e.B}/#/config/sentidos")
    pg.get_by_role("switch", name=re.compile("Microfone", re.I)).click()
    pg.get_by_role("alertdialog").wait_for()
    pg.get_by_role("button", name="Ligar microfone").click()
    espera(lambda: pg.get_by_role("switch", name=re.compile("Microfone", re.I)).get_attribute("aria-checked") == "true", 10)
    pg.goto(f"{e.B}/#/reunioes")
    pg.locator(".reunioes").wait_for()
    confere("sem motor: com microfone LIGADO, 'Gravar' ainda avisa que não funciona (não finge)",
            espera(lambda: "gravar ainda não funciona" in pg.locator(".reuniao-entrada-linha").inner_text().lower(), 10),
            pg.locator(".reuniao-entrada-linha").inner_text())
    confere("sem motor: 'Gravação automática' continua AUSENTE mesmo com microfone ligado",
            pg.get_by_role("button", name="Gravação automática").count() == 0)
    foto("item_sem_motor_microfone_ligado")

T.fim()

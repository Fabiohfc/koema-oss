"""D683 (19/11): Config › Conectores — botão "Ligar…"/"Desligar…" em Slack/Discord, persistido em disco (sem
variável de ambiente, sem reiniciar o processo). Molde: teste/onda22_sec10_16_tela.py (mesma tela, [data-mcp-conectores]).

Fluxo provado: sem token no cofre, o campo de colar aparece e o botão "Ligar…" fica desabilitado até ter
texto; confirmar guarda o token (cofre de ensaio, memória) e liga a preferência — o canal mostra "ligado"
sem reiniciar nada. Desligar mantém o token no cofre (campo não reaparece); ligar de novo não pede o token.

Uso: R10_DIR=<rascunho> R10_TMUX_DIR=<pasta curta> KOEMA_PRINTS=<fotos> python3 teste/d683_canais_toggle_tela.py
"""
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3521, 3522, 9781
T.B = f"http://127.0.0.1:{T.PONTE}"
LARGURAS = ((1280, 820),)
TOKEN = "xoxb-token-sintetico-de-ensaio-00000"

with T.ensaio("d683_canais_toggle", inspeciona_casa=False) as e:
    pg, confere, espera = e.pg, T.confere, T.espera
    foto = lambda nome, **k: e.foto(nome, larguras=LARGURAS, **k)

    def confirma_cartao(nome, titulo_esperado=None):
        e.dlg().wait_for(timeout=10000)
        if titulo_esperado: confere(f"cartão: título é '{titulo_esperado}'", titulo_esperado in e.dlg().inner_text())
        foto(nome)
        e.dlg().get_by_role("button").last.click()
        e.dlg().wait_for(state="hidden", timeout=10000)

    pg.goto(e.B + "/#/config/conectores"); pg.wait_for_selector("[data-mcp-conectores]")
    slack = pg.locator('[data-canal="slack"]')
    confere("canal Slack aparece na lista de Conectores", espera(lambda: slack.count() == 1, 10))
    confere("de fábrica: Slack aparece desligado", "desligado" in slack.inner_text().lower())
    campo_token = slack.get_by_label("Token do bot de Slack")
    confere("sem token no cofre: o campo de colar aparece", campo_token.is_visible())
    botao = slack.get_by_role("button", name="Ligar…")
    confere("botão 'Ligar…' fica desabilitado com o campo vazio", botao.is_disabled())
    foto("slack_desligado_campo_token")

    campo_token.fill(TOKEN)
    confere("com texto no campo, o botão 'Ligar…' libera", espera(lambda: not botao.is_disabled(), 5))
    botao.click()
    confirma_cartao("cartao_ligar_com_token", "Ligar o canal Slack?")
    confere("depois de confirmar, Slack aparece ligado", espera(lambda: "ligado" in slack.inner_text().lower() and "desligado" not in slack.inner_text().lower(), 10), slack.inner_text())
    confere("o campo de token sumiu (não precisa mais)", slack.get_by_label("Token do bot de Slack").count() == 0)
    foto("slack_ligado")

    # Desligar: o token FICA no cofre (não é apagado) — religar não deve pedir o token de novo.
    slack.get_by_role("button", name="Desligar…").click()
    confirma_cartao("cartao_desligar", "Desligar o canal Slack?")
    confere("depois de desligar, Slack volta a 'desligado'", espera(lambda: "desligado" in slack.inner_text().lower(), 10))
    confere("o campo de token NÃO reaparece (o token continua no cofre)", slack.get_by_label("Token do bot de Slack").count() == 0, slack.inner_text())
    foto("slack_desligado_sem_campo")

    botao_religar = slack.get_by_role("button", name="Ligar…")
    confere("religar fica liberado direto (sem precisar de token de novo)", not botao_religar.is_disabled())
    botao_religar.click()
    confirma_cartao("cartao_religar_sem_token", "Ligar o canal Slack?")
    confere("Slack voltou a ficar ligado, sem pedir o token de novo", espera(lambda: "ligado" in slack.inner_text().lower() and "desligado" not in slack.inner_text().lower(), 10))
    foto("slack_religado")

    # Discord: nunca foi tocado — continua intacto, independente do que aconteceu com o Slack.
    discord = pg.locator('[data-canal="discord"]')
    confere("Discord continua desligado (as preferências de cada canal são independentes)", "desligado" in discord.inner_text().lower(), discord.inner_text())
    confere("Discord ainda mostra o campo de colar o token", discord.get_by_label("Token do bot de Discord").count() == 1)

T.fim()

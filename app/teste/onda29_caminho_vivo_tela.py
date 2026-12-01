"""Onda 29c · o caminho vivo: abrir o app, primeira mensagem com um PROGRAMA DE ASSINATURA DE MENTIRA (finge o Claude Code
para o detector de login e para a conversa; ecoa o que recebeu, nunca fala com rede), Automático sem modelo local, e o
terminal de uma conversa nova. Depois, auditoria hostil dos primeiros 10 minutos com o mesmo arnês.
Uso: R10_DIR=<rascunho> R10_TMUX_DIR=<pasta curta> KOEMA_PRINTS=<fotos> python3 teste/onda29_caminho_vivo_tela.py
"""
import os
import stat
from pathlib import Path
import ensaio_tela as T
import tmux_ensaio as TX

# portas próprias desta bateria (regra da casa): outra rodada pode ter o ensaio padrão (3062/3063/9343) no ar ao mesmo tempo
T.PONTE, T.MOTOR, T.CDP = 3394, 3395, 9654
T.B = f"http://127.0.0.1:{T.PONTE}"
LARGURAS = ((1280, 820), (768, 1024), (390, 844))

FATO = "a colheita de soja fechou 12% acima do plano em outubro (NOTA-ONDA29C)"
CLAUDE_FALSO = """#!/usr/bin/env node
// Programa de assinatura de MENTIRA (onda 29c, item 4): finge o Claude Code para o detector de login (`claude auth status`)
// e para a conversa (`claude -p --output-format stream-json ...`, texto pela entrada padrão). Nunca fala com rede, nunca lê
// credencial real. ECOA o que recebeu (prefixado), para o teste provar que a lembrança/anexo chegou até aqui.
const args = process.argv.slice(2);
if (args[0] === 'auth' && args[1] === 'status') {
  process.stdout.write(JSON.stringify({ loggedIn: true }));
  process.exit(0);
}
let entrada = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { entrada += d; });
process.stdin.on('end', () => {
  const resposta = 'ECO-ASSINATURA-MENTIRA: ' + entrada;
  for (let i = 0; i < resposta.length; i += 4000) {
    process.stdout.write(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: resposta.slice(i, i + 4000) } } }) + '\\n');
  }
  process.stdout.write(JSON.stringify({ type: 'result', is_error: false, result: '' }) + '\\n');
  process.exitCode = 0;
});
"""


def antes(e):
    binp = Path(e.PR) / "assinaturas_bin"
    binp.mkdir(parents=True, exist_ok=True)
    claude = binp / "claude"
    claude.write_text(CLAUDE_FALSO)
    claude.chmod(claude.stat().st_mode | stat.S_IEXEC | stat.S_IXGRP | stat.S_IXOTH)
    # Memória local plantada (o "hub" do ensaio padrão, fonte da mesma busca que memoria_local.mjs usa no computador novo):
    # a pergunta da cena (a) depende deste fato para a lembrança provar que chegou à assinatura.
    Path(e.HUB, "nota_onda29c.md").write_text("---\ntags: [reference]\ndate: 2026-11-13\n---\n# Colheita de outubro\n\n" + FATO + "\n")
    # Cena (d): sessão tmux de FORA do app. O servidor só lista sessão de fora que esteja no manifesto ~/.koema/sessoes.tsv (a
    # mesma régua de F13/F30/F31: nada aparece sem já ter sido visto/permitido antes) — no computador do dono, "k-c8b" já estava
    # lá de um uso anterior; aqui o teste planta o manifesto para reproduzir a mesma precondição, antes de a sessão existir.
    koema_dir = Path(e.PR, "casa", ".koema"); koema_dir.mkdir(parents=True, exist_ok=True)
    (koema_dir / "sessoes.tsv").write_text("k-c8b-fora-do-app\n")
    T.confere("preparo: programa de assinatura de mentira é executável", os.access(claude, os.X_OK))


with T.ensaio("onda29_caminho_vivo", antes=antes, inspeciona_casa=False,
              amb={"KOEMA_ASSINATURAS_BIN": "{PR}/assinaturas_bin"},
              motor_amb={"SIM_OCIOSO": "1"}) as e:  # SIM_OCIOSO: motor embutido no ar, sem modelo carregado — o caso real do defeito 2
    pg, confere, espera = e.pg, T.confere, T.espera
    foto = lambda nome, **k: e.foto(nome, larguras=LARGURAS, **k)
    ok = lambda: e.dlg().get_by_role("button").last.click()
    tecla = pg.keyboard

    # ───────── cena (a) · memória local plantada + conversa nova + motor = assinatura de mentira ─────────
    sA = e.conversa_nova()
    pg.get_by_title("Modelo desta conversa. Abrir para escolher: Automático, um modelo fixo, uma assinatura ou uma fonte").click()
    pg.wait_for_selector("text=Assinaturas", timeout=10000)
    espera(lambda: pg.get_by_role("radio", name="Claude Code", exact=False).count() == 1, 15)
    pg.get_by_role("radio", name="Claude Code", exact=False).click()
    foto("a_assinatura_escolhida")
    e.campo().click(); tecla.type("o que sabemos da colheita de outubro?", delay=10); tecla.press("Enter")
    espera(lambda: "ECO-ASSINATURA-MENTIRA" in pg.locator("[data-com-terminal], main").inner_text(), 20)
    resposta = pg.locator("main").inner_text()
    confere("a: a pergunta que depende da lembrança recebe resposta que a contém (veio da assinatura de mentira, que ecoou)", "12% acima do plano" in resposta, resposta[-400:])
    foto("a_resposta_com_lembranca")
    pg.get_by_role("button", name="Opções", exact=False).click()
    memoria = pg.locator("[data-abre-memoria]")
    confere("a: contador de lembranças > 0", espera(lambda: memoria.count() == 1 and "0 lembranças" not in memoria.inner_text(), 10), memoria.inner_text() if memoria.count() else "sem botão")
    foto("a_contador_memoria")
    memoria.click()
    confere("a: o painel de memória mostra a entrega vinda da assinatura", espera(lambda: "assinatura" in pg.locator("[data-memoria-vista]").inner_text().lower() or "12%" in pg.locator("[data-memoria-vista]").inner_text(), 10))
    foto("a_painel_memoria", alvo="[data-memoria-vista]")
    pg.keyboard.press("Escape")

    # ───────── cena (b) · Automático, motor local sem modelo, assinatura conectada: "oi" responde sem erro; anexo liberado ─────────
    sB = e.conversa_nova()
    espera(lambda: pg.get_by_label("Anexar arquivo", exact=True).is_enabled(), 10)
    confere("b: anexar está LIGADO em Automático mesmo sem modelo local (defeito 2, ampliação)", pg.get_by_label("Anexar arquivo", exact=True).is_enabled())
    marcador = (e.campo().get_attribute("placeholder") or "")
    # o campo pode (com razão) dizer que não há modelo LOCAL; o que não pode é parar aí — tem de dizer quem vai responder.
    confere("b: o campo diz a verdade (sem modelo local, mas diz quem responde) em vez de só 'sem modelo carregado'", "respondo por" in marcador.lower() and "claude code" in marcador.lower(), marcador)
    foto("b_automatico_sem_erro")
    arq = Path(e.WORK, "anexo_onda29c.txt"); arq.write_text("CONTEUDO-ANEXO-ONDA29C")
    with pg.expect_file_chooser() as fc:
        pg.locator('button[aria-label="Anexar arquivo"]').click()
    fc.value.set_files(str(arq))
    espera(lambda: "lido" in pg.locator("[data-compositor]").inner_text(), 10)
    foto("b_anexo_lido")
    e.campo().click(); tecla.type("oi", delay=10); tecla.press("Enter")
    confere("b: 'oi' é respondido pela assinatura, sem erro", espera(lambda: "ECO-ASSINATURA-MENTIRA" in pg.locator("main").inner_text(), 20))
    confere("b: o anexo chegou até a assinatura (texto ecoado contém o conteúdo do anexo)", "CONTEUDO-ANEXO-ONDA29C" in pg.locator("main").inner_text())
    confere("b: a etiqueta sob a resposta diz quem respondeu", "Claude Code" in pg.locator("main").inner_text())
    foto("b_resposta_automatico")

    # ───────── defeito 6 (novo) · a conversa só de assinatura aparece na lateral, abre com pergunta+resposta, e entra na busca ─────────
    espera(lambda: any(s["sessao"] == sB for s in e.api("h/sessoes")[1]["sessoes"]), 10)
    sessoes6 = e.api("h/sessoes")[1]["sessoes"]
    linhaB = next((s for s in sessoes6 if s["sessao"] == sB), None)
    confere("defeito 6: sessoes() devolve trocas>0 e título da pergunta (com o anexo, como foi mandado) para a conversa só de assinatura",
            linhaB is not None and linhaB.get("trocas") == 1 and linhaB.get("turnos") == 0 and (linhaB.get("titulo") or "").startswith("oi"), linhaB)
    pg.reload()
    pg.wait_for_selector("nav, aside", timeout=15000)
    confere("defeito 6: depois de recarregar, a conversa aparece na LATERAL (título 'oi')", espera(lambda: pg.get_by_role("button", name="oi", exact=False).count() >= 1, 10))
    foto("defeito6_lateral_com_assinatura")
    pg.get_by_role("button", name="oi", exact=False).first.click()
    confere("defeito 6: abrir pela lateral mostra pergunta e resposta (ecoada)", espera(lambda: "ECO-ASSINATURA-MENTIRA" in pg.locator("main").inner_text(), 15))
    busca6 = e.api("h/busca-historico?q=ECO-ASSINATURA-MENTIRA")
    confere("defeito 6: a busca de texto encontra a conversa só de assinatura", busca6[0] == 200 and any(r.get("sessao") == sB for r in (busca6[1] if isinstance(busca6[1], list) else busca6[1].get("resultados", []))), busca6)

    # ───────── cena (c) · Automático, nada disponível: a mensagem diz o que falta ─────────
    sC = e.conversa_nova()
    # marca esta conversa como confidencial pelo conteúdo (mesma régua de sempre); a assinatura de nuvem fica bloqueada para ELA
    # e, sem modelo local nem fonte, "Automático" não tem para onde cair: é o "nada disponível" de propósito, sem depender de rede.
    st, corpo = e.api("a/conversar", {"assinatura": "claude", "mensagens": [{"role": "user", "content": "o business plan de outubro"}], "conversa": sC})
    confere("c (preparo): a conversa ficou marcada confidencial pela mensagem", st == 403)
    pg.reload(); e.campo().wait_for(timeout=15000)
    st2, auto = e.api(f"modelos/automatico?conversa={sC}")
    confere("c: o servidor diz 'erro' (nada disponível) para esta conversa", auto.get("tipo") == "erro", auto)
    e.campo().click(); tecla.type("pergunta qualquer", delay=10); tecla.press("Enter")
    confere("c: a mensagem diz o que falta, nada é mandado em silêncio", espera(lambda: "Sem modelo para responder" in pg.locator("[role=alert], [role=status]").all_inner_texts().__str__() or "Sem modelo para responder" in pg.locator("body").inner_text(), 8))
    foto("c_nada_disponivel")

    # ───────── cena (d) · conversa nova + sessão tmux de fora existente: Terminal não mostra o conteúdo dela ─────────
    TX.tmux("new-session", "-d", "-s", "k-c8b-fora-do-app", "sleep 600")
    confere("d (preparo): a sessão de fora existe no servidor tmux do ensaio", "k-c8b-fora-do-app" in TX.sessoes())
    sD = e.conversa_nova()
    pg.locator("[data-terminal-acoplar]").click()
    pg.wait_for_selector("[data-terminal-acoplado]", timeout=10000)
    foto("d_terminal_conversa_nova")
    vazio = pg.locator("[data-vazio-terminal]")
    # NUNCA um terminal (xterm) de fora sozinho na tela: o nome pode aparecer na lista dobrada (texto, de propósito), mas não como
    # sessão ativa ([data-terminal]) nem na tela cheia de uma sessão ligada — por isso conta elementos de terminal ATIVO, não o texto.
    confere("d: estado vazio, NUNCA o conteúdo da sessão de fora (nenhum terminal ativo na tela, só o estado vazio)",
            vazio.count() == 1 and pg.locator("[data-terminal-acoplado] [data-terminal]").count() == 0)
    confere("d: o estado vazio tem a ação 'Abrir um terminal'", pg.get_by_role("button", name="Abrir um terminal", exact=True).count() == 1)
    detalhe = vazio.locator("details")
    confere("d: a sessão de fora só aparece DOBRADA (lista fechada), para quem quiser olhar de propósito", detalhe.count() == 1)
    detalhe.locator("summary").click()
    foto("d_outros_terminais_dobrado")
    confere("d: abrindo a lista dobrada, a sessão de fora aparece por nome, marcada leitura", pg.locator(f"[data-outro-terminal='k-c8b-fora-do-app']").count() == 1)

    # ───────── cena (e) · confirmação forte funciona (o arnês faz o papel do app) ─────────
    pg.get_by_role("button", name="Abrir um terminal", exact=True).click()
    e.dlg().wait_for(timeout=8000)
    foto("e_confirmacao_abrir")
    ok()
    pg.wait_for_selector("[data-terminal-acoplado] [data-terminal]", timeout=15000)
    nome_term = pg.locator("[data-terminal-acoplado] [data-terminal]").first.get_attribute("data-terminal")
    confere("e: terminal do app abriu (não a sessão de fora)", nome_term is not None and nome_term != "k-c8b-fora-do-app")
    pg.goto(e.B + "/#/terminal")
    pg.wait_for_selector(f"button[aria-label='Encerrar o terminal {nome_term}']", timeout=10000)
    pg.locator(f"button[aria-label='Encerrar o terminal {nome_term}']").click()
    e.dlg().wait_for(timeout=8000)
    confere("e: confirmação forte (perigo) pede o texto exato antes de encerrar", "Encerrar" in e.dlg().inner_text())
    foto("e_confirmacao_forte")
    ok()
    confere("e: confirmado pelo arnês (papel do app): o terminal some da lista", espera(lambda: pg.locator(f"button[aria-label='Encerrar o terminal {nome_term}']").count() == 0, 10))
    foto("e_confirmado")
    pg.goto(e.B + f"/#/conversa/{sD}"); e.campo().wait_for(timeout=15000)

T.fim()

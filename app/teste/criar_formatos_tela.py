"""18/11 (pendência 6 do bastão / veredito da auditoria, linhas 6 e 7): percorrer Criar › Imagem, Design system, Quadro e Animação no ensaio,
SEM modelo local (motor simulado só para a conversa), e fotografar cada uma. O que a auditoria pedia:
- Imagem: MANTER com aviso visível de que precisa de motor local (não pode fingir que gera).
- Design system / Quadro / Animação: MANTER (ferramentas manuais honestas).
Só abre e fotografa; não gera peça. Rodar: R10_DIR=... R10_TMUX_DIR=... KOEMA_PRINTS=... python3 teste/criar_formatos_tela.py
"""
import ensaio_tela as T

T.PONTE, T.MOTOR, T.CDP = 3497, 3498, 9756
T.B = f"http://127.0.0.1:{T.PONTE}"
FORMATOS = [("Imagem", "imagem"), ("Design system", "sistema"), ("Quadro", "quadro"), ("Animação", "animacao")]
TEXTOS = {}

with T.ensaio("criar_formatos", inspeciona_casa=False) as e:
    pg, confere, espera = e.pg, T.confere, T.espera
    for rotulo, chave in FORMATOS:
        pg.goto(f"{T.B}/#/criar"); pg.wait_for_timeout(2000)
        botao = pg.locator("a.criar-chip", has_text=rotulo).first  # os formatos são links (src/v2/criar/Criar.tsx:243)
        confere(f"{rotulo}: botão do formato existe no Criar", botao.count() == 1)
        if botao.count() != 1: continue
        botao.click(); pg.wait_for_timeout(2500)
        e.foto(f"formato_{chave}", larguras=((1280, 820),))
        TEXTOS[chave] = pg.locator("main").inner_text()
        confere(f"{rotulo}: a tela abriu com conteúdo próprio (não ficou no hub)", "O que vamos criar hoje" not in TEXTOS[chave] or chave == "imagem", TEXTOS[chave][:300])
    t = TEXTOS.get("imagem", "")
    confere("Imagem: diz, à vista, que depende do motor local (aviso da auditoria)", "motor local" in t.lower() or "modelo local" in t.lower(), t[:500])
    for chave, t in TEXTOS.items():
        confere(f"{chave}: sem texto técnico cru (JSON, stack, 'undefined')", not any(x in t for x in ("undefined", "TypeError", "{\"", "NaN")), t[:200])

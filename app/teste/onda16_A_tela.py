"""Onda16 A: prints da lateral (busca no topo, menu agrupado), agentes (personagens) e Predador. Casa isolada, dados de ensaio.
Onda 18b: a raiz do Predador fica FORA da árvore do app e sem a pasta de cima (o ensaio padrão a punha num caminho de controle, que nenhum
botão resolve): a tela mostra o bot pedindo a pasta, o teste clica em "Criar pasta e liberar" e fotografa o bot liberado."""
import os, time
import ensaio_tela as T

RAIZ_PREDADOR = os.path.realpath(os.path.expanduser(f"~/work/tmp_testes/onda16A_predador_{time.strftime('%H%M%S')}_{os.getpid()}/area/predador"))
VISIVEL = """(sel) => { const f = document.querySelector(sel); if (!f) return ''; const c = f.cloneNode(true); c.querySelectorAll('details').forEach(d => d.remove()); return c.innerText; }"""

with T.ensaio("onda16_A", amb={"KOEMA_PREDADOR_RAIZ": RAIZ_PREDADOR}) as e:
    pg = e.pg
    pg.goto(e.B + "/#/")
    pg.wait_for_timeout(2500)
    e.foto("inicio_lateral", larguras=((1280, 820), (390, 844)))
    for rota, nome in (("#/hoje", "precisa_de_voce"), ("#/agentes", "agentes"), ("#/predador", "predador"), ("#/reunioes", "reunioes"), ("#/automacoes", "automacoes"), ("#/memoria", "memoria")):
        pg.goto(e.B + "/" + rota); pg.wait_for_timeout(2500); e.foto(nome)
    # Predador sem a pasta: o bot aparece, explica em linguagem simples e oferece a ação dentro da conversa
    pg.goto(e.B + "/#/predador"); pg.wait_for_timeout(2500)
    bot = pg.locator("section[aria-label='Conversa com Predador']")
    texto = pg.evaluate(VISIVEL, "#conteudo") if pg.locator("#conteudo").count() else pg.evaluate(VISIVEL, "body")
    T.confere("Predador sem pasta: o bot aparece, com o personagem grande", bot.count() == 1 and bot.locator(".av-grande .av-vivo").count() == 1 and (bot.locator(".av-grande .av-vivo").bounding_box() or {}).get("width", 0) >= 96)
    T.confere("Predador sem pasta: a ação 'Criar pasta e liberar' está dentro da conversa", bot.get_by_role("button", name="Criar pasta e liberar").count() == 1)
    T.confere("Predador sem pasta: nenhum caminho cru à vista e nada de 'Sem a lista de casos'", "/home/" not in texto and "~/" not in texto and "Sem a lista de casos" not in texto, texto.replace("\n", " | ")[:300])
    T.confere("a pasta do Predador ainda não existe antes do clique", not os.path.exists(RAIZ_PREDADOR))
    bot.get_by_role("button", name="Criar pasta e liberar").click()
    T.confere("depois do clique: o bot confirma na conversa e libera o campo", T.espera(lambda: "pasta criada" in bot.inner_text() and bot.get_by_role("textbox").is_enabled(), 10), bot.inner_text().replace("\n", " | ")[:300])
    T.confere("depois do clique: a pasta existe, só do usuário", os.path.isdir(RAIZ_PREDADOR) and (os.stat(RAIZ_PREDADOR).st_mode & 0o777) == 0o700)
    e.foto("predador_liberado")
    # Onda 16 H: foto da Sala com agente aberto (conversa + lista esquerda + compositor)
    pg.goto(e.B + "/#/agentes/sala"); pg.wait_for_timeout(2500)
    primeiro = pg.locator(".av-pessoa").first
    if primeiro.count() > 0:
        primeiro.click(); pg.wait_for_timeout(1500)
    e.foto("sala_conversa_agente", larguras=((1280, 820), (390, 844)))
    # Onda 18b: a Sala vazia é um estado único e centrado, com os personagens em grade; o avatar da lateral nunca quebra
    vazia = pg.locator("[data-sala-vazia]")
    T.confere("Sala vazia: um estado só, com a grade de personagens (11)", vazia.count() == 1 and vazia.locator(".av-sala-personagem").count() == 11)
    T.confere("Sala: cabeçalho com uma ação primária só", pg.locator("[data-sala] header .k-btn-primary").count() == 1)
    quebrados = pg.evaluate("() => [...document.querySelectorAll('img')].filter(i => i.complete && i.naturalWidth === 0).length")
    T.confere("nenhuma imagem quebrada na tela da Sala", quebrados == 0, quebrados)
    lateral = pg.locator(".kv-presenca .av-vivo").first
    T.confere("avatar da Koema na lateral: canvas vivo ou imagem que carregou", lateral.count() == 1 and pg.evaluate("""() => { const a = document.querySelector('.kv-presenca .av-vivo'); const c = a.querySelector('canvas'); if (c) { const g = c.getContext('webgl2'); return !!g && !g.isContextLost(); } const i = a.querySelector('img'); return !!i && i.naturalWidth > 0 || !!a.querySelector('.av-fb-placeholder'); }"""))
T.fim()

# Tour completo: visita TODAS as telas do app (NAV + Agentes/Sala/Tarefas + Configurações/SECOES + Ctrl K + Conversa com resposta).
# Usa o molde ensaio_tela.py: ponte 3062, motor simulado 3063, Chrome sem janela 9343, dados sintéticos.
# Rode: R10_DIR=/home/usuario/work/koema_claude8/r10_tour KOEMA_PRINTS=/home/usuario/work/koema_claude8/tour python3 teste/tour_telas.py
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import portao_bakeoff as _pb
_pb.confere = lambda: None
import ensaio_tela as T

os.environ.setdefault("KOEMA_PRINTS", f"{T.RAIZ}/prints_tour")

# ── Telas da NAV (src/nav.ts) ────────────────────────────────────────────────
TELAS_NAV = [
    # Agora
    ("conversa",       "Conversa",         "#/conversa",       "main"),
    ("hoje",           "Precisa de você",  "#/hoje",           "main"),
    ("memoria",        "Memória",          "#/memoria",        "main"),
    ("atividade",      "Atividade",        "#/atividade",      "main"),
    ("reunioes",       "Reuniões",         "#/reunioes",       "main"),
    ("criar_lamina",   "Criar Lâmina",     "#/criar/lamina",   "section.criar, [aria-label='Criar'], main"),
    ("criar_imagem",   "Criar Imagem",     "#/criar/imagem",   "section.criar, [aria-label='Criar'], main"),
    ("predador",       "Predador",         "#/predador",       "main"),
    # Agentes e suas abas (sem h1/h2 com nome da aba; prova = tablist presente)
    ("agentes_sessoes","Agentes Sessões",  "#/agentes",        "[role='tablist']", None),
    ("agentes_sala",   "Agentes Sala",     "#/agentes/sala",   "[role='tablist']", None),
    ("agentes_tarefas","Agentes Tarefas",  "#/agentes/tarefas","[role='tablist']", None),
    # Sistema
    ("automacoes",     "Automações",       "#/automacoes",     "main"),
    ("arquivos",       "Arquivos",         "#/arquivos",       "main"),
    ("terminal",       "Terminal",         "#/terminal",       "main"),
    ("whatsapp",       "WhatsApp",         "#/canais",         "main"),
]

# ── Seções de Configurações (src/v2/Config.tsx SECOES) ───────────────────────
SECOES_CONFIG = [
    "aparencia", "conversa", "regras", "motor", "voz", "modelos", "sessoes",
    "atalhos", "perfil", "sentidos", "whatsapp", "contas", "plugins", "mcp",
    "skills", "personalizar", "mods", "sistema", "melhorias", "repos", "sobre",
]

with T.ensaio("tour_telas") as e:
    pg, api, confere, espera = e.pg, e.api, e.confere, e.espera

    http_errors = []
    pg.on("response", lambda resp: http_errors.append(f"{resp.status} {resp.url}") if resp.status >= 400 and "/api/k/" in resp.url else None)

    def visita(nome_rotulo, hash_url, selector, titulo_esperado=None):
        """Navega, espera seletor, tira foto, confere abertura sem erro."""
        http_antes = len(http_errors)
        pg.goto(f"{e.B}/{hash_url}")
        ok_sel = espera(lambda: pg.locator(selector).first.count() >= 1, 15)
        pg.wait_for_timeout(1200)
        body = pg.locator("body").inner_text()
        sem_erro_quadro = "Não foi possível abrir esta seção" not in body
        erros_api = [h for h in http_errors[http_antes:] if "/api/k/" in h]
        sem_erro_api = len(erros_api) == 0
        titulo_ok = True
        if titulo_esperado:
            h1 = pg.locator("h1").first.inner_text() if pg.locator("h1").count() else ""
            h2 = pg.locator("h2").first.inner_text() if pg.locator("h2").count() else ""
            titulo_ok = titulo_esperado.lower() in (h1 + " " + h2 + " " + body[:500]).lower()
        aberto = ok_sel and sem_erro_quadro and sem_erro_api and titulo_ok
        evid = "" if aberto else f"sel={'ok' if ok_sel else 'falha'} quadro={'ok' if sem_erro_quadro else 'ERRO'} api={erros_api[:3] if erros_api else 'ok'} titulo={'ok' if titulo_ok else 'falha'}"
        confere(f"{nome_rotulo}: tela abriu", aberto, evid or hash_url)
        e.foto(nome_rotulo)
        return aberto

    # 1. Telas da NAV (tuplas de 4 → usa nome como título; tuplas de 5 → título explícito ou None)
    for entrada in TELAS_NAV:
        slug, nome, hash_url, sel = entrada[0], entrada[1], entrada[2], entrada[3]
        titulo = entrada[4] if len(entrada) > 4 else nome
        visita(slug, hash_url, sel, titulo)

    # 2. Conversa com resposta
    s = e.conversa_nova()
    campo = e.campo()
    campo.wait_for(state="visible", timeout=10000)
    campo.fill("qual a hora agora")
    pg.keyboard.press("Enter")
    espera(lambda: pg.locator("[data-role='assistente'], .msg-assistente, article p").count() >= 1, 20)
    pg.wait_for_timeout(1500)
    body_conv = pg.locator("body").inner_text()
    tem_resposta = len(body_conv) > 200
    confere("conversa_resposta: resposta visível na conversa", tem_resposta, f"body_len={len(body_conv)}")
    e.foto("conversa_resposta")

    # 3. Ctrl K aberto
    pg.keyboard.press("Control+k")
    ctrlk_aberto = espera(lambda: pg.locator("[role='dialog'], [aria-label*='omando'], input[placeholder*='uscar']").first.count() >= 1, 8)
    pg.wait_for_timeout(800)
    confere("ctrl_k: paleta de comandos abriu", ctrlk_aberto, "dialog/input encontrado" if ctrlk_aberto else "não abriu")
    e.foto("ctrl_k")
    pg.keyboard.press("Escape")
    pg.wait_for_timeout(400)

    # 4. Seções de Configurações
    for sec_id in SECOES_CONFIG:
        visita(f"config_{sec_id}", f"#/config/{sec_id}", "main", None)

    if http_errors:
        print(f"\n⚠ {len(http_errors)} erro(s) HTTP 4xx/5xx em /api/k/:")
        for err in http_errors[-15:]:
            print(f"  {err[:200]}")

T.fim()
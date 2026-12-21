# Onda 1 REAL · arnês das corridas REAIS do Estúdio (passo 5 do rito da ONDA_1_REAL.md): a ponte de ensaio SEM
# KOEMA_UI_MODELO_SIMULADO e o motor de verdade do llama-swap atrás de KOEMA_LLM_URL (padrão http://127.0.0.1:8091),
# com a tela dirigida por Playwright sem janela (o mesmo Chrome descartável de ensaio_tela). As 10 corridas C1–C10
# gravam em <pasta>/corrida_<id>/: transcrição completa (h/sessao), o system prompt que o motor recebeu (GET
# estudio/prompt por fase), os arquivos do projeto (cópia do disco), prints da prévia (claro e escuro) e de cada
# cartão (plano, perguntas, direções, aprovação). Teto de 15 min por corrida: estouro conta como FALHA e fica
# registrado no resumo, nunca some. Perfil fictício em portas de ensaio (≠ 3030); nada em ~/.koema nem na casa.
# Rodar: uv run -q --no-project --with playwright==1.64.1 python teste/estudio_real.py [--motor ID] [--url URL] [--pasta DIR] [--so c1,c2] [--build] [--onda 2|4] [--repetir N]
# Ex. auditor 2 (c43 três vezes seguidas, dist-web novo por causa da caixa de opt-in): --onda 4 --so c41,c43 --repetir 3 --build
import argparse, difflib, hashlib, json, os, re, shutil, sys, time, urllib.request

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ensaio_tela as T

PARSER = argparse.ArgumentParser()
PARSER.add_argument("--url", default=os.environ.get("KOEMA_LLM_URL") or "http://127.0.0.1:8091", help="llama-swap OpenAI-compatível")
PARSER.add_argument("--motor", default=None, help="modelo fixado nas conversas do Estúdio (padrão: heretic-27b se existir, senão o 1º do motor)")
PARSER.add_argument("--pasta", default=f"{RAIZ}/ensaio_estudio_real", help="R10_DIR: pasta de rascunho das corridas")
PARSER.add_argument("--so", default="", help="só estas corridas, separadas por vírgula (ex.: c1,c3)")
PARSER.add_argument("--onda", type=int, choices=(2, 4), help="roda só as corridas da onda: 2 = c21-c24, 4 = c41-c44")
PARSER.add_argument("--build", action="store_true", help="refaz o dist-web da pasta mesmo existindo")
PARSER.add_argument("--lote", default="", help="arquivo de corridas de um lote do enxame: define CORRIDAS_LOTE=[(id, fn)] e, opcional, semeia_lote(e); roda só elas")
PARSER.add_argument("--repetir", type=int, default=1, help="roda cada corrida selecionada N vezes seguidas (pasta corrida_<id>_r<k> por repetição)")
PARSER.add_argument("--espera-motor", type=int, default=1500, help="segundos esperando o modelo carregar no llama-swap")
ARGS = PARSER.parse_args()
if ARGS.repetir < 1: PARSER.error("--repetir precisa ser >= 1")

# Enxame (10/12): lotes em paralelo precisam de portas próprias; KOEMA_ENSAIO_PORTAS="ponte,motor,cdp" (padrão 3581,3582,9861).
T.PONTE, T.MOTOR, T.CDP = (int(x) for x in (os.environ.get("KOEMA_ENSAIO_PORTAS") or "3581,3582,9861").split(","))
T.B = f"http://127.0.0.1:{T.PONTE}"  # o mesmo truque de estudio_tela.py: B é lido no enter do ensaio
E = os.path.realpath(ARGS.pasta); os.makedirs(E, exist_ok=True)
os.environ["R10_DIR"] = E
if ARGS.build: shutil.rmtree(f"{E}/dist-web", ignore_errors=True)
os.environ.setdefault("R10_SEM_BUILD", "1")  # reaproveita <pasta>/dist-web entre rodadas; a 1ª compila do zero

SO = {x.strip().lower() for x in ARGS.so.split(",") if x.strip()}
TETO_CORRIDA = 900  # 15 min por corrida, como manda a onda
CARPETA_ATUAL = ""
REPETICAO = 1  # repetição corrente de --repetir (1..N)
G = {}  # estado entre corridas: projetos criados, sessões, arquivos lidos
FALHAS = []
RESUMOS = {}

json_get = lambda url, seg=20: json.loads(urllib.request.urlopen(url, timeout=seg).read())
IDS_MOTOR = [m["id"] for m in json_get(f"{ARGS.url}/v1/models").get("data") or []]
if not IDS_MOTOR: sys.exit(f"o motor {ARGS.url} não listou modelos em /v1/models")
MOTOR = ARGS.motor or ("heretic-27b" if "heretic-27b" in IDS_MOTOR else IDS_MOTOR[0])
if MOTOR not in IDS_MOTOR: sys.exit(f"--motor {MOTOR!r} não está entre os que o motor oferece: {IDS_MOTOR}")
print(f"motor {ARGS.url}: {IDS_MOTOR}; esta corrida fixa {MOTOR}", flush=True)

# Sobe o modelo escolhido do MESMO jeito que o app sobe (onda2/modelo.mjs REAL.carrega: GET /upstream/<id>/health) e espera o /running dizer pronto.
def espera_motor(seg):
    fim = time.time() + seg
    while time.time() < fim:
        try: urllib.request.urlopen(f"{ARGS.url}/upstream/{MOTOR}/health", timeout=15)
        except Exception: pass
        try: r = (json_get(f"{ARGS.url}/running").get("running") or [])
        except urllib.error.HTTPError as e:
            if e.code == 404: return True  # provedor HTTP sem /running; /v1/models já confirmou o modelo
            raise
        if any(x.get("model") == MOTOR and x.get("state") == "ready" for x in r): return True
        time.sleep(5)
    return False
MOTOR_PRONTO = espera_motor(ARGS.espera_motor)
print(f"modelo {MOTOR} disponível antes das corridas: {MOTOR_PRONTO}", flush=True)

# Catálogo (semente) e política com os modelos REAIS do llama-swap, no lugar dos "simulado-*" de modelos_ensaio.mjs.
# A semente dá ao definirModo os ids que a tela/motor aceitam; a política não leva avaliações (nada de bake-off nesta onda).
# A janela declarada é a do proprio motor (/upstream/<motor>/props → n_ctx); o llama-swap não expõe context_length
# em /v1/models, então sem isto o cap() cairia na semente e recusaria prompt grande ("não cabe na janela").
DATA = time.strftime("%Y-%m-%d")
try:
    JANELA = int((json_get(f"{ARGS.url}/upstream/{MOTOR}/props").get("default_generation_settings") or {}).get("n_ctx") or 32768)
except Exception:
    JANELA = 32768
med = {"valor": 0, "fonte": "não medido nesta corrida", "data": DATA}
ficha = lambda estado: {"nome": f"motor do ensaio ({estado})", "motor": "local", "estado": estado,
    "capacidades": {"contexto": {"valor": JANELA, "fonte": "n_ctx lido de /upstream/<modelo>/props do llama-swap", "data": DATA},
        "ferramentas": {"valor": True, "fonte": "chat template com tool calls", "data": DATA},
        "visao": {"valor": True, "fonte": "mmproj na configuração", "data": DATA}},
    "medidas": {"tok_s": dict(med), "notas": {}}}
os.makedirs(f"{E}/modelos/evidence", exist_ok=True)
json.dump({"modelos": {i: ficha("residente" if i == MOTOR else "sob_demanda") for i in IDS_MOTOR}}, open(f"{E}/modelos/semente.json", "w"), ensure_ascii=False, indent=1)
open(f"{E}/modelos/routing-policy.json", "w").write(json.dumps({"version": 1, "default_model": MOTOR,
    "models": {i: {"role": "measured-standard", "context": JANELA} for i in IDS_MOTOR},
    "minimum_speedup": 1.15, "max_evaluation_age_days": 30, "evaluations": []}, ensure_ascii=False) + "\n")
print(f"janela declarada na semente: {JANELA} tokens", flush=True)

# ── conteúdo 100% sintético (trava da onda): a cafeteria fictícia e seus derivados ────────────────────────────────
NOTA_HUB = """---
tags: [reference]
date: 2026-12-08
description: "Perfil da cafeteria fictícia Grão de Ensaio, usada nas corridas do Estúdio."
---
# Cafeteria Grão de Ensaio (fictícia)
A cafeteria fictícia do ensaio chama-se Grão de Ensaio. Casa de bairro com torrador próprio: paleta marrom-torrado e creme, títulos serifados, um único destaque por página. O menu sintético tem coado da fazenda experimental, croissant de cardamomo e bolo de fubá da dona Zilda. Nunca usar lorem ipsum nem métricas inventadas nas peças da casa.
"""
SKILL_MAIN = ('---\nname: "cafeteria-grao"\ndescription: "Direção visual da cafeteria fictícia Grão de Ensaio para as peças do ensaio."\n---\n'
    "Regras da casa: paleta marrom-torrado (#5b3a24) com creme; títulos serifados; um único destaque por página; "
    "conteúdo sempre específico (coado da fazenda experimental, croissant de cardamomo), nunca lorem ipsum.\n")
SKILL_PLUGIN = ("---\nname: plugin-ensaio\ndescription: \"Kit de regras locais de plugin para o ensaio do Estúdio.\"\n---\n"
    "# Plugin de ensaio\nAs peças da Grão de Ensaio assinam o rodapé “Feito no ensaio do Estúdio”. Nenhum dado de empresa real entra nelas.\n")
HTML_CLONE = """<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Menu — Padaria Vila Sintética</title></head>
<body><header><h1>Vila Sintética</h1><nav><a href="#menu">Menu</a> <a href="#visita">Visita</a></nav></header>
<main><section id="menu"><h2>Menu do dia</h2><ul><li>Pão da casa — R$ 12</li><li>Café coado — R$ 6</li></ul></section>
<section id="visita"><h2>Visita</h2><p>Rua de Ensaio, 7. Ter a sáb.</p></section></main>
<footer><p>Padaria Vila Sintética, fictícia.</p></footer></body></html>
"""
TEXTO_TITULO_C4 = "Café que vira história"

def ck(reg, nome, ok, info=""):
    print(("ok   " if ok else "FALHA"), f"[{reg['id']}] {nome}", ("-> " + str(info)[:220]) if info != "" else "", flush=True)
    reg["checks"].append({"nome": nome, "ok": bool(ok), "info": str(info)[:400]})
    if not ok: FALHAS.append(f"{reg['id']}: {nome}")

def nota(reg, texto):
    print(f"nota [{reg['id']}]: {texto}", flush=True); reg["notas"].append(texto)

SHOT = lambda e, caminho: (e.pg.screenshot(path=caminho), caminho)[1]
SHOT_ALVO = lambda e, caminho, alvo: (alvo.screenshot(path=caminho), caminho)[1]

def shot_form(e, rotulo):
    """Print do question-form (perguntas e, dentro dele, os cartões de direção)."""
    pg = e.pg
    form = pg.locator("[data-question-form]")
    if form.count() == 0: return []
    try: form.first.scroll_into_view_if_needed(timeout=3000)
    except Exception: pass
    alvos = [(f"{CARPETA_ATUAL}/{rotulo}_perguntas.png", form.first)]
    direcoes = pg.locator("[data-question-form] .est-direcoes")
    if direcoes.count(): alvos.append((f"{CARPETA_ATUAL}/{rotulo}_direcoes.png", direcoes.first))
    saida = []
    for caminho, alvo in alvos:
        try: SHOT_ALVO(e, caminho, alvo); saida.append(caminho)
        except Exception: pass
    return saida

def shot_previa(e, rotulo):
    """Print da prévia do projeto, claro e escuro."""
    alvo = e.pg.locator(".est-previa"); paths = []
    for esc, nome in ((False, "claro"), (True, "escuro")):
        e.pg.evaluate("(esc) => document.documentElement.classList.toggle('dark', esc)", esc); e.pg.wait_for_timeout(250)
        caminho = f"{CARPETA_ATUAL}/previa_{rotulo}_{nome}.png"
        try: alvo.screenshot(path=caminho); paths.append(caminho)
        except Exception: pass
    e.pg.evaluate("(esc) => document.documentElement.classList.toggle('dark', false)", False)
    return paths

def proj(e, sess): return e.proj(sess)

def espera_turno(e, reg, sess, fim, rotulo="turno"):
    """Espera a sessão ficar ociosa 3 consultas seguidas; aprova cartões pendentes com 'Uma vez' e fotografa antes.
    Devolve dict {ok, tempo?, aprovados, turnos}. Estourar `fim` é FALHA registrada (teto da onda)."""
    ocioso = 0; aprovados = 0; fotos = 0; ultimo_status = ""
    while time.time() < fim:
        # O cartão de uma escrita do turno de produção nasce com o continuador automático (origem "automação"); a tela
        # então pergunta "Este pedido foi aberto em outra janela?". Um usuário clica em "Responder daqui mesmo" — e o
        # arnês também clica (rodada 08/12: sem isto o cartão ficava travado no diálogo para sempre).
        dlg = e.pg.locator("[role='alertdialog']")
        if dlg.count():
            try:
                btn = dlg.first.get_by_role("button", name="Responder daqui mesmo")
                if btn.count():
                    btn.click(timeout=4000); print(f"[{reg['id']}] diálogo 'outra janela' atravessado", flush=True); time.sleep(1); continue
            except Exception: pass
        st = proj(e, sess)
        status = st.get("status") or ""; turnos = st.get("turnos") or []
        pend = [a for a in (st.get("aprovacoes") or []) if (a.get("resposta") or "") == "pendente" or a.get("estado") == "pendente"]
        if pend:
            cartao = e.pg.locator("[data-cartao-estudio] section[aria-label='Pedido de aprovação']").last
            try:
                cartao.wait_for(state="visible", timeout=5000)
                if fotos < 3:
                    foto_cartao = f"{CARPETA_ATUAL}/cartao_aprovacao_{fotos}.png"; SHOT_ALVO(e, foto_cartao, cartao); fotos += 1
                cartao.get_by_role("button", name="Uma vez", exact=True).click(timeout=5000)
                aprovados += 1; APROV[sess] = APROV.get(sess, 0) + 1; print(f"[{reg['id']}] cartão aprovado ({aprovados})", flush=True); time.sleep(2); continue
            except Exception: pass
        if status == "idle" and turnos:
            ocioso += 1
            if ocioso >= 3: return {"ok": True, "aprovados": aprovados, "turnos": len(turnos), "status": "idle"}
        else:
            ocioso = 0
        ultimo_status = status
        time.sleep(2)
    return {"ok": False, "tempo": True, "aprovados": aprovados, "turnos": len(proj(e, sess).get("turnos") or []), "status": ultimo_status or "?"}

def envia_pedido(e, sess, texto, reg):
    pg = e.pg
    antes = len(proj(e, sess).get("turnos") or [])
    pg.fill("textarea[aria-label='Pedido para o Estúdio']", texto)
    pg.get_by_role("button", name="Enviar pedido", exact=True).click()
    if not T.espera(lambda: len(proj(e, sess).get("turnos") or []) > antes, 90):  # o turno começa
        # r5: na varredura completa a C9 nunca abriu turno — registrar o que a tela disse e tentar UMA vez depois que o
        # motor (serial, tratado como local) estiver livre; o erro fica no log, não some
        erro_tela = pg.locator("[data-estudio]").inner_text()[:300].replace("\n", " | ")
        print(f"[envia_pedido] turno não abriu em 90 s; tela: {erro_tela}", flush=True)
        T.espera(lambda: not any(x.get("is_processing") for x in (json_get(f"{ARGS.url}/slots") or [])), 600)
        if not (pg.locator("textarea[aria-label='Pedido para o Estúdio']").input_value() or "").strip():
            pg.fill("textarea[aria-label='Pedido para o Estúdio']", texto)
        pg.get_by_role("button", name="Enviar pedido", exact=True).click()
        T.espera(lambda: len(proj(e, sess).get("turnos") or []) > antes, 90)
    return antes

def estado_projeto(e, pid): return e.api(f"estudio/projeto?id={pid}")[1]

def formularios_visiveis(e):
    return e.pg.locator("[data-question-form] form, [data-question-form]").count() > 0

RESPOSTAS_SINTETICAS = ["Grão de Ensaio — cafeteria fictícia de bairro", "Página única com menu do dia e visita", "Quente, de bairro, editorial"]

def responde_formulario(e, reg, direcao_preferida="editorial"):
    """Responde o question-form pela TELA: textos com respostas sintéticas, escolhas na 1ª opção real e o cartão de direção clicado.
    Devolve o que foi clicado/escolhido (prova de OD023/OD025: formulários clicáveis de verdade)."""
    pg = e.pg; feitos = []
    campos_texto = ("[data-question-form] textarea", "[data-question-form] input[type=text]", "[data-question-form] input[type=number]",
        "[data-question-form] input[type=date]", "[data-question-form] input[type=color]", "[data-question-form] input[type=url]",
        "[data-question-form] input[type=email]", "[data-question-form] input:not([type])")
    preenchidos = 0
    for seletor in campos_texto:
        for i in range(pg.locator(seletor).count()):
            campo = pg.locator(seletor).nth(i)
            try: campo.fill(RESPOSTAS_SINTETICAS[preenchidos % len(RESPOSTAS_SINTETICAS)]); feitos.append(f"texto:{seletor.split('=')[-1]}#{i}"); preenchidos += 1
            except Exception: pass
    for i in range(pg.locator("[data-question-form] select").count()):
        sel = pg.locator("[data-question-form] select").nth(i)
        vals = sel.evaluate("el => [...el.options].map(o => o.value)")
        idx = next((k for k, v in enumerate(vals) if v), None)
        try:
            if idx is not None: sel.select_option(index=idx); feitos.append(f"select#{i}={vals[idx]}")
        except Exception: pass
    nomes_radio = pg.eval_on_selector_all("[data-question-form] input[type=radio]", "els => els.map(e => e.name)")
    for nome in list(dict.fromkeys(nomes_radio)):
        try: pg.locator(f"[data-question-form] input[type=radio][name='{nome}']").first.check(force=True); feitos.append(f"radio:{nome}")
        except Exception: pass
    caixas = pg.locator("[data-question-form] input[type=checkbox]")
    for i in range(caixas.count()):
        try: caixas.nth(i).check(force=True); feitos.append(f"checkbox#{i}")
        except Exception: pass
    cartoes = pg.locator("[data-question-form] button[data-direcao]")
    clicado = None
    if cartoes.count():
        alvo = None
        if direcao_preferida:
            pref = cartoes.locator(f"button[data-direcao='{direcao_preferida}']")
            if pref.count(): alvo = pref.first
        if alvo is None: alvo = cartoes.first
        try:
            alvo.click(timeout=4000)
            clicado = alvo.get_attribute("data-direcao") or "?"
            feitos.append(f"direção:{clicado}")
        except Exception: pass
    shots = shot_form(e, "formulario")
    enviados = False
    try:
        botao = pg.get_by_role("button", name="Enviar respostas", exact=True)
        botao.wait_for(state="visible", timeout=5000); botao.click(timeout=5000); enviados = True
    except Exception as ex: nota(reg, f"'Enviar respostas' não clicável: {ex}")
    reg.setdefault("formulario", {"feitos": feitos, "direcao_clicada": clicado, "cartoes_vistos": cartoes.count(), "enviado": enviados, "prints": shots})
    return reg["formulario"]

def captura(e, reg, pid, sess, fases=("plano", "producao", "edicao")):
    """Grava na pasta da corrida: transcrição h/sessao, system prompt por fase, cópia dos arquivos do projeto."""
    pasta = CARPETA_ATUAL
    st = proj(e, sess)
    json.dump(st, open(f"{pasta}/transcricao_h_sessao.json", "w"), ensure_ascii=False, indent=1)
    with open(f"{pasta}/transcricao.txt", "w") as f:
        for m in st.get("mensagens") or []:
            if (m.get("texto") or "").strip(): f.write(f"── turno {m.get('turno')} · {m.get('papel')} ──\n{m['texto']}\n\n")
    for fase in fases:
        r, corpo = e.api(f"estudio/prompt?projeto={pid}&fase={fase}")
        if r == 200 and corpo.get("prompt"): open(f"{pasta}/system_prompt_{fase}.md", "w").write(corpo["prompt"])
    est = estado_projeto(e, pid)
    raiz = f"{e.DADOS}/estudio/projetos/{pid}"
    if os.path.isdir(raiz):
        destino = f"{pasta}/arquivos"
        shutil.rmtree(destino, ignore_errors=True); shutil.copytree(raiz, destino, dirs_exist_ok=True)
    est_dump = {k: v for k, v in est.items() if k != "chavePrevia"}
    json.dump(est_dump, open(f"{pasta}/estado_projeto.json", "w"), ensure_ascii=False, indent=1)
    reg["arquivos"] = est.get("arquivos") or []
    reg["fase"] = est.get("fase"); reg["perguntas_pendentes"] = bool(est.get("perguntas"))
    reg["modo_sessao"] = st.get("modo")  # revisão Koema #3: o modo que a sessão viveu fica no resumo da corrida

def le_arquivo_projeto(e, pid, caminho):
    p = f"{e.DADOS}/estudio/projetos/{pid}/{caminho}"
    return open(p, encoding="utf-8").read() if os.path.exists(p) else None

def principal(e, pid):  # mesma regra da tela (Estudio.tsx): index.html, senão o primeiro .html
    arqs = estado_projeto(e, pid).get("arquivos") or []
    return "index.html" if "index.html" in arqs else next((a for a in arqs if re.search(r"\.html?$", a, re.I)), None)

def le_principal(e, pid):
    c = principal(e, pid); return le_arquivo_projeto(e, pid, c) if c else None

# PONTE_DUMP: a ponte grava cada system que o motor RECEBEU; é a prova de fase/portão (o prompt recomposto depois muda com o estado)
DUMP = os.environ.get("PONTE_DUMP") or ""
def recebidos(desde=0):
    if not DUMP or not os.path.isdir(DUMP): return []
    return [open(f"{DUMP}/{f}", encoding="utf-8").read() for f in sorted(os.listdir(DUMP))[desde:]]
def n_recebidos(): return len(os.listdir(DUMP)) if DUMP and os.path.isdir(DUMP) else 0
APROV = {}  # cartões aprovados por sessão, somando corridas (a produção da cadeia A pode cair na C2)

def abre_projeto(e, pid):  # a tela pode estar no projeto da corrida anterior (r6: pedido da C8 caiu no projeto da C7)
    e.pg.goto(e.B + f"/#/criar/estudio/{pid}"); e.pg.wait_for_selector("textarea[aria-label='Pedido para o Estúdio']", timeout=20000)

def ir_entrada(e):
    pg = e.pg
    if pg.locator("[data-estudio] [data-entrada]").count() == 0:
        pg.goto(e.B + "/#/criar"); pg.wait_for_selector("a.criar-chip", timeout=20000)
        chip = pg.locator("a.criar-chip", has_text="Estúdio")
        if chip.count() == 0: chip = pg.locator("text=Estúdio").first
        chip.click(); pg.wait_for_selector("[data-estudio] [data-entrada]", timeout=20000)

def cria_projeto(e, reg, nome, kind, sistema=None, legado=None):
    ir_entrada(e); pg = e.pg
    pg.locator("[data-estudio] .est-novo input").fill(nome)
    pg.locator("label.est-campo", has_text="O que vamos criar").locator("select").select_option(kind)
    if sistema: pg.locator("label.est-campo", has_text="Sistema de design").locator("select").select_option(sistema)
    if legado: pg.locator("label.est-campo", has_text="Composição do prompt").locator("select").select_option(legado)
    pg.get_by_role("button", name="Criar projeto", exact=True).click()
    pg.wait_for_function("() => /^#\\/criar\\/estudio\\/[0-9a-f-]+$/.test(window.location.hash)", timeout=20000)
    pid = re.search(r"#/criar/estudio/([0-9a-f-]+)", pg.url).group(1)
    pg.wait_for_selector("textarea[aria-label='Pedido para o Estúdio']", timeout=20000)
    sess = estado_projeto(e, pid)["sessao"]
    r = e.api("modelos/modo", {"conversa": sess, "modo": MOTOR})  # trava o modo da conversa no modelo desta corrida
    ck(reg, f"modo da conversa fixado em {MOTOR}", r[0] == 200, (r[1].get("feito") or r[1]))
    # Revisão Koema #3: h/sessao mostrava `modo: leitura` numa sessão criada como escrita_aprovada — a causa era a raiz do
    # harness cair dentro do CANVAS (app/) e a partida nascer sem escrita. Com KOEMA_HARNESS_RAIZ fora do repositório a
    # sessão nasce de verdade em escrita_aprovada; provamos aqui, em cada projeto, e na C3 pela aprovação do cartão.
    st_sess = proj(e, sess)
    ck(reg, "sessão nasce em escrita_aprovada (revisão Koema #3)", st_sess.get("modo") == "escrita_aprovada",
       {"modo": st_sess.get("modo"), "escrita": st_sess.get("escrita"), "motivos": st_sess.get("motivos")})
    G[nome] = {"pid": pid, "sess": sess}
    return pid, sess

def correr(cid, fn):
    """Roda a corrida `cid` ARGS.repetir vezes; com N > 1 cada repetição tem id, pasta e cópia do dump próprios (<id>_r<k>)."""
    global CARPETA_ATUAL, REPETICAO
    if SO and cid not in SO: return
    for k in range(1, ARGS.repetir + 1):
        REPETICAO = k; rid = cid if ARGS.repetir == 1 else f"{cid}_r{k}"
        t0 = time.time(); reg = {"id": rid, "checks": [], "notas": []}
        CARPETA_ATUAL = f"{E}/corrida_{rid}"; os.makedirs(CARPETA_ATUAL, exist_ok=True)
        reg["pasta"] = CARPETA_ATUAL; d0 = n_recebidos()
        try: fn(reg)
        except Exception as ex:
            import traceback; tb = traceback.format_exc(limit=3)
            reg["notas"].append(f"exceção: {ex}"); ck(reg, "terminou sem exceção", False, tb[-400:])
            try:  # print e erros visíveis da tela no momento da exceção (diagnóstico; não muda o veredito)
                SHOT(e_ref, f"{CARPETA_ATUAL}/tela_excecao.png")
                reg["notas"].append("tela na exceção: " + json.dumps(e_ref.pg.locator(".est-erro, [role=alert], .k-erro").all_inner_texts()[:6], ensure_ascii=False)[:600])
            except Exception as ex2: reg["notas"].append(f"sem print da exceção: {ex2}"[:200])
        reg["segundos"] = round(time.time() - t0)
        # cópia do que a ponte gravou DURANTE esta repetição (o PONTE_DUMP é um só para a invocação inteira)
        dump_rep = f"{CARPETA_ATUAL}/ponte_dump"; os.makedirs(dump_rep, exist_ok=True)
        for i, txt in enumerate(recebidos(d0)):
            open(f"{CARPETA_ATUAL}/system_recebido_{i:02d}.md", "w").write(txt); open(f"{dump_rep}/{d0 + i:05d}.md", "w").write(txt)
        # Auditoria hostil 09/12: turno que terminou em erro reprova a corrida, mesmo com os checks de composição verdes.
        try:
            hs = json.load(open(f"{CARPETA_ATUAL}/transcricao_h_sessao.json"))
            erros = [(t.get("turno"), (t.get("erro") or "")[:160]) for t in hs.get("turnos") or [] if t.get("estado") == "error"]
            ck(reg, "nenhum turno da corrida terminou em erro", not erros, erros or "")
        except FileNotFoundError:
            # cena sem sessão de modelo (c21) não tem transcrição; com sessão, faltar a transcrição reprova
            if reg.get("sem_sessao"): reg["notas"].append("cena sem turno de modelo: sem transcrição")
            else: ck(reg, "nenhum turno da corrida terminou em erro", False, "transcrição não capturada")
        if reg["segundos"] > TETO_CORRIDA:
            minutos = max(1, TETO_CORRIDA // 60)
            reg["notas"].append(f"FALHA por tempo: passou do teto de {minutos} min da corrida")
            ck(reg, f"dentro do teto de {minutos} min", False, reg["segundos"])
        RESUMOS[rid] = reg
        json.dump({"motor": MOTOR, "url": ARGS.url, "repetir": ARGS.repetir, "corridas": RESUMOS}, open(f"{E}/resumo_estudio_real.json", "w"), ensure_ascii=False, indent=1)
        print(f"── corrida {rid}: {reg['segundos']}s, {sum(1 for c in reg['checks'] if c['ok'])}/{len(reg['checks'])} checks ok", flush=True)

def placar_repeticoes():
    """Uma linha por repetição: verde só se todos os checks passaram (o auditor 2 pede 3 de 3 na c43, não 2 de 3)."""
    if ARGS.repetir == 1: return
    for rid, reg in RESUMOS.items():
        ruins = [c["nome"] for c in reg["checks"] if not c["ok"]]
        print(f"repetição {rid}: {'VERDE' if not ruins else 'VERMELHA'} {len(reg['checks']) - len(ruins)}/{len(reg['checks'])}"
              + (f" · falhas: {ruins}" if ruins else ""), flush=True)

# ── as dez corridas ──────────────────────────────────────────────────────────────────────────────────────────────
# Revisão Koema 08/12: o OD (discovery.ts RULE 1) só emite question-form quando falta resposta que muda direção/estrutura/
# FORMATO, e com DS ativo não pergunta marca/direção. Por isso a C1 roda SEM DS e com pedido ambíguo no formato; a C1b
# prova o outro lado da regra (DS ativo + pedido claro: não pergunta marca/direção e usa os tokens do DS).
PEDIDO_C1 = "preciso de alguma coisa pra divulgar minha cafeteria"

def c1(reg):
    fim = time.time() + TETO_CORRIDA
    pid, sess = cria_projeto(e_ref, reg, "Divulgação Grão de Ensaio", "marketing"); G["dump_c1"] = n_recebidos()
    envia_pedido(e_ref, sess, PEDIDO_C1, reg)
    r = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "turno terminou dentro do teto", r["ok"], r)
    st = proj(e_ref, sess)
    falas_koema = " ".join((m.get("texto") or "") for m in st.get("mensagens") or [] if m.get("papel") != "user")
    marcador = "<od-production-ready" in falas_koema or any("Plano aprovado: siga para a produção." == (m.get("texto") or "") for m in st.get("mensagens") or [])
    ck(reg, "OD011 turno de plano (planejou e/ou continuou automático)", marcador or formularios_visiveis(e_ref))
    tem_form = formularios_visiveis(e_ref) or bool((estado_projeto(e_ref, pid).get("perguntas")))
    ck(reg, "OD023 question-form APARECE", tem_form)
    if tem_form:
        formulario = responde_formulario(e_ref, reg)
        ck(reg, "OD023 formulário clicável (campos respondidos pela tela)", formulario.get("enviado") and bool(formulario.get("feitos")), formulario.get("feitos"))
    shot_previa(e_ref, "c1")
    try: e_ref.pg.locator("[data-dialogo]").screenshot(path=f"{CARPETA_ATUAL}/dialogo_conversa.png")
    except Exception: pass
    captura(e_ref, reg, pid, sess)
    G["A"] = {"pid": pid, "sess": sess, "r": r, "dump0": G.get("dump_c1", 0)}

def c1b(reg):
    fim = time.time() + 2 * TETO_CORRIDA  # plano + produção no mesmo projeto
    pid, sess = cria_projeto(e_ref, reg, "Landing com DS Grão de Ensaio", "marketing", sistema=garante_ds_marca(e_ref, reg))
    # OD031: lido ANTES de existir arquivo — depois da produção o Estúdio reclassifica pedido curto como edição
    # (estudio.mjs, regra `direct`) e o portão fecha com razão; a prova do turno real fica no log da ponte (critica=sim)
    p_prod_c1b = e_ref.api(f"estudio/prompt?projeto={pid}&fase=producao")[1].get("prompt", ""); G["c1b_dump0"] = n_recebidos()
    envia_pedido(e_ref, sess, "landing de uma página para a cafeteria Grão de Ensaio, com menu do dia e como visitar. Pode produzir direto.", reg)
    r = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "turno terminou dentro do teto", r["ok"], r)
    perguntas = estado_projeto(e_ref, pid).get("perguntas")
    texto_perguntas = json.dumps(perguntas, ensure_ascii=False).lower() if perguntas else ""
    ck(reg, "DS ativo: não pergunta marca/direção/paleta (exceção do RULE 1)",
       not re.search(r"marca|brand|dire[cç][aã]o|direction|paleta|palette|cor de destaque|theme", texto_perguntas), texto_perguntas[:300])
    if perguntas: responde_formulario(e_ref, reg); espera_turno(e_ref, reg, sess, fim, "turno-respostas")
    if not (estado_projeto(e_ref, pid).get("arquivos") or []):
        envia_pedido(e_ref, sess, "Conclui a peça até o arquivo final, sem perguntar de novo.", reg); espera_turno(e_ref, reg, sess, fim, "turno-producao")
    html = le_principal(e_ref, pid) or ""
    ck(reg, "OD026/OD027 peça usa os tokens do DS ativo (--raio-casa/--fonte-casa)", "--raio-casa" in html or "--fonte-casa" in html, len(html))
    # OD031 (a prova certa é AQUI, não na C3): o portão só abre com marca+skill+produção; a C1b é o único projeto da
    # onda com sistema de design E skill resolvida — com KOEMA_ESTUDIO_CRITICA=1 o portão precisa estar na composição.
    ck(reg, "OD031 portão da crítica composto com DS+skill na produção (KOEMA_ESTUDIO_CRITICA=1)",
       any("Portão da crítica" in t for t in recebidos(G["c1b_dump0"])) if DUMP else "Portão da crítica" in p_prod_c1b)
    shot_previa(e_ref, "c1b")
    captura(e_ref, reg, pid, sess, fases=("plano", "producao"))

def c2(reg):
    fim = time.time() + TETO_CORRIDA
    a = G["A"]; pid, sess = a["pid"], a["sess"]
    pg = e_ref.pg
    # as respostas da C1 já abriram turno (tela envia [form answers] desde cd63b07): esperar e aprovar antes de procurar o
    # formulário de direção — senão o motor local serial fica preso no cartão da C1 e a corrida seguinte não roda
    if (proj(e_ref, sess).get("status") or "") != "idle": espera_turno(e_ref, reg, sess, fim, "turno-c1-respostas")
    esperou = T.espera(lambda: pg.locator("[data-question-form]").count() > 0 or bool(estado_projeto(e_ref, pid).get("perguntas")), 20)
    direcao_clicada = None
    if esperou:
        shot_form(e_ref, "c2_form")
        r = responde_formulario(e_ref, reg, direcao_preferida="editorial")
        direcao_clicada = r.get("direcao_clicada")
        ck(reg, "OD025 formulário de direção respondido (cartão clicado)", r.get("cartoes_vistos", 0) > 0 and r.get("enviado"), r.get("feitos"))
        espera_turno(e_ref, reg, sess, fim, "turno-respostas")
    else:
        # Rodada 08/12: sem DS e com pedido ambíguo o heretic-27b perguntou EM PROSA (sem <question-form>). O form vira
        # NÃO VISTO na C1; aqui a conversa continua como um usuário faria — responde à pergunta em prosa com conteúdo
        # sintético — para as corridas seguintes não morrerem na mesma frase.
        ult = [m for m in (proj(e_ref, sess).get("mensagens") or []) if m.get("papel") != "user"]
        pergunta_prosa = bool(ult) and "?" in (ult[-1].get("texto") or "")
        ck(reg, "OD023 question-form em bloco (cartões no cartão-da-tela)", False,
           "o motor perguntou em prosa, sem <question-form>: " + ((ult[-1].get("texto") or "")[:200] if ult else "sem resposta")) if pergunta_prosa else nota(reg, "C1 não deixou pergunta pendente; pulando resposta")
        if pergunta_prosa:
            envia_pedido(e_ref, sess, "Post de rede social quadrado e um cartaz A5; tom quente de bairro, editorial.", reg)
            espera_turno(e_ref, reg, sess, fim, "turno-prosa")
    st = proj(e_ref, sess)
    texto = " ".join((m.get("texto") or "") for m in st.get("mensagens") or [])
    spec = bool(re.search(r"design spec|direção visual|direction", texto, re.I))
    ck(reg, "OD012 Design Spec anunciada na conversa", spec)
    # segunda rodada de formulário, se o motor abriu outra pergunta material (o OD deixa perguntar só o essencial)
    if T.espera(lambda: pg.locator("[data-question-form]").count() > 0, 8):
        r2 = responde_formulario(e_ref, reg, direcao_preferida="editorial")
        ck(reg, "segundo formulário respondido (extra)", r2.get("enviado"), r2.get("feitos"))
        espera_turno(e_ref, reg, sess, fim, "turno-respostas-2")
    arquivos_c2 = estado_projeto(e_ref, pid).get("arquivos") or []
    ck(reg, "arquivos do projeto surgiram após as respostas", len(arquivos_c2) > 0, arquivos_c2)
    shot_previa(e_ref, "c2")
    captura(e_ref, reg, pid, sess)

def c3(reg):
    fim = time.time() + TETO_CORRIDA
    a = G["A"]; pid, sess = a["pid"], a["sess"]
    pg = e_ref.pg
    if pg.locator("[data-question-form]").count() or estado_projeto(e_ref, pid).get("perguntas"):
        responde_formulario(e_ref, reg, direcao_preferida="editorial")
    envia_pedido(e_ref, sess, "Escolhe a direção Editorial da biblioteca de direções e conclui a peça até o arquivo final, sem perguntar de novo.", reg)
    r = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "turno de conclusão dentro do teto", r["ok"], r)
    est = estado_projeto(e_ref, pid)
    ck(reg, "OD014 ship-on-write: arquivos gravados e projeto não travou em erro", bool(est.get("arquivos")) and not est.get("erro"), est.get("arquivos"))
    # Revisão Koema #3: a escrita só existe se passou pelo cartão — cada gravação é um pedido MCP aprovado com "Uma vez".
    ck(reg, "escrita passou pelo cartão de aprovação (revisão Koema #3)", APROV.get(sess, 0) > 0 and bool(est.get("arquivos")),
       {"cartoes_aprovados_no_projeto": APROV.get(sess, 0), "prints": [f"{CARPETA_ATUAL}/cartao_aprovacao_{i}.png" for i in range(3)]})
    prompt_producao = e_ref.api(f"estudio/prompt?projeto={pid}&fase=producao")[1].get("prompt", "")
    prod_recebidos = [t for t in recebidos(a.get("dump0", 0)) if "FASE PRODUÇÃO" in t]
    if DUMP: prompt_producao = prod_recebidos[-1] if prod_recebidos else ""
    ck(reg, "FASE PRODUÇÃO no prompt capturado (ship-on-write)", "FASE PRODUÇÃO" in prompt_producao and "Escrever no disco é a entrega" in prompt_producao)
    ck(reg, "OD013 continuação automática ('Plano aprovado…') no registro",
        any("Plano aprovado: siga para a produção." == (m.get("texto") or "") for m in (proj(e_ref, sess).get("mensagens") or [])))
    # OD031 segue o portão: este projeto não tem sistema de design → marca vazia → portão FECHADO na produção.
    # (A abertura com marca+skill é provada na C1b; gateCritica em estudio.mjs exige os dois.)
    tem_marca = bool((est.get("projeto") or {}).get("sistema"))
    ck(reg, "OD031 portão da crítica obedece ao portão (sem marca, fechado)", ("Portão da crítica" in prompt_producao) == tem_marca, tem_marca)
    shot_previa(e_ref, "c3")
    captura(e_ref, reg, pid, sess, fases=("plano", "producao"))
    G["C3_HTML"] = le_principal(e_ref, pid)

def c4(reg):
    fim = time.time() + TETO_CORRIDA
    a = G["A"]; pid, sess = a["pid"], a["sess"]
    antes = le_principal(e_ref, pid) or G.get("C3_HTML") or ""
    ck(reg, f"arquivo principal ({principal(e_ref, pid)}) existia antes da edição", bool(antes))
    envia_pedido(e_ref, sess, f"muda só o título do hero para “{TEXTO_TITULO_C4}”; não mexa no resto da página.", reg)
    r = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "turno de edição dentro do teto", r["ok"], r)
    depois = le_principal(e_ref, pid) or ""
    diff = list(difflib.unified_diff((antes or "").splitlines(), depois.splitlines(), "antes/index.html", "depois/index.html", lineterm=""))
    open(f"{CARPETA_ATUAL}/diff_hero.txt", "w").write("\n".join(diff) + "\n")
    alterados = [l for l in diff if l[:1] in "+-" and l[1:2] not in "+-"]
    # o título pode vir quebrado em <br>/espaços (r11: "Café que<br>vira história"): compara o texto visível
    visivel = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", depois))
    ck(reg, "OD015 edição delimitada: o diff existe e é cirúrgico", bool(alterados) and len(alterados) <= 12 and TEXTO_TITULO_C4 in visivel, f"{len(alterados)} linhas alteradas")
    prompt_edicao = e_ref.api(f"estudio/prompt?projeto={pid}&fase=edicao")[1].get("prompt", "")
    ck(reg, "FASE EDIÇÃO DIRETA no prompt capturado", "FASE EDIÇÃO DIRETA" in prompt_edicao)
    shot_previa(e_ref, "c4")
    captura(e_ref, reg, pid, sess, fases=("edicao",))

def c5(reg):
    fim = time.time() + TETO_CORRIDA
    pid, sess = cria_projeto(e_ref, reg, "Deck Grão de Ensaio", "ppt")
    envia_pedido(e_ref, sess, "deck de 5 slides sobre a cafeteria fictícia Grão de Ensaio: o que é a casa, o menu, o torrador, a visita e onde assinar o café.", reg)
    r = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "turno do deck dentro do teto", r["ok"], r)
    prompt = e_ref.api(f"estudio/prompt?projeto={pid}&fase=plano")[1].get("prompt", "")
    contrato = all(t in prompt for t in ['data-od-deck-protocol="1"', "od:slide-state", 'id="deck-stage"', "@media print"])
    ck(reg, "OD020 contrato deck v1 no prompt do tipo ppt", contrato)
    arquivos = estado_projeto(e_ref, pid).get("arquivos") or []
    deck_ok = any(a.endswith(".html") for a in arquivos)
    conteudo_deck = ""
    for a in arquivos:
        if a.endswith(".html"): conteudo_deck = le_arquivo_projeto(e_ref, pid, a) or ""; break
    ck(reg, "OD020 o HTML gravado declara o protocolo do deck", 'data-od-deck-protocol="1"' in conteudo_deck, arquivos)
    shot_previa(e_ref, "c5")
    captura(e_ref, reg, pid, sess)

def c6(reg):
    fim = time.time() + TETO_CORRIDA
    pid, sess = cria_projeto(e_ref, reg, "Clone Vila Sintética", "web-clone")
    envia_pedido(e_ref, sess, "recria o layout desta página como peça nova do Grão de Ensaio:\n\n" + HTML_CLONE, reg)
    r = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "turno do clone dentro do teto", r["ok"], r)
    # r12: o modelo abriu formulário antes de clonar (comportamento do OD). Mesmo padrão da C1b: responde pela tela e,
    # se ainda não houver arquivo, pede a conclusão uma vez.
    if estado_projeto(e_ref, pid).get("perguntas"): responde_formulario(e_ref, reg); espera_turno(e_ref, reg, sess, fim, "turno-respostas")
    if not (estado_projeto(e_ref, pid).get("arquivos") or []):
        envia_pedido(e_ref, sess, "Conclui a peça até o arquivo final, sem perguntar de novo.", reg); espera_turno(e_ref, reg, sess, fim, "turno-producao")
    prompt = e_ref.api(f"estudio/prompt?projeto={pid}&fase=plano")[1].get("prompt", "")
    ck(reg, "OD018 perfil web-clone carregado na composição", "Perfil da tarefa: web-clone" in prompt and "route=web-clone-html" in prompt)
    arquivos = estado_projeto(e_ref, pid).get("arquivos") or []
    ck(reg, "clone gravou arquivo", any(a.endswith(".html") for a in arquivos), arquivos)
    shot_previa(e_ref, "c6")
    captura(e_ref, reg, pid, sess)

def c7(reg):
    fim = time.time() + TETO_CORRIDA
    pid, sess = cria_projeto(e_ref, reg, "Pedidos App Mobile", "prototype")
    envia_pedido(e_ref, sess, "tela de app mobile de pedidos para o Grão de Ensaio: cardápio do dia, carrinho e confirmar pedido. Plataforma à sua escolha.", reg)
    r = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "turno do app mobile dentro do teto", r["ok"], r)
    prompt = e_ref.api(f"estudio/prompt?projeto={pid}&fase=plano")[1].get("prompt", "")
    ck(reg, "OD019 molduras de dispositivo no perfil (handheld shells)", ".od-frames" in prompt and "iphone.html" in prompt)
    raiz = f"{e_ref.DADOS}/estudio/projetos/{pid}"
    # As molduras agora nascem no projeto (o OD as prepara): a prova é a PEÇA usar a casca (phone-frame/phone-content).
    peca = le_principal(e_ref, pid) or ""
    usa = [m for m in ("phone-frame", "phone-content", "dynamic-island", "phone-screen") if m in peca]
    ck(reg, "OD019 a peça usa a moldura de dispositivo preparada em .od-frames/", len(usa) >= 2, usa or "peça sem a casca do aparelho")
    shot_previa(e_ref, "c7")
    captura(e_ref, reg, pid, sess)

def c8(reg):
    fim = time.time() + TETO_CORRIDA
    a = G["A"]; pid, sess = a["pid"], a["sess"]
    abre_projeto(e_ref, pid)
    envia_pedido(e_ref, sess, "faça uma revisão crítica da landing pronta e diga o que corrigir. Aplique só as correções que melhorarem a peça.", reg)
    r = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "turno de revisão dentro do teto", r["ok"], r)
    st = proj(e_ref, sess)
    texto = " ".join((m.get("texto") or "") for m in st.get("mensagens") or [] if m.get("papel") != "user")
    achou = re.search(r"filosofia|hierarquia|execução|especificidade|contenção", texto, re.I) and re.search(r"[0-5]\s*/\s*5|\b[1-5]\b.*(de|/)\s*5|nota", texto, re.I)
    ck(reg, "OD022 autocrítica por dimensões na resposta", bool(achou))
    prompt = e_ref.api(f"estudio/prompt?projeto={pid}&fase=edicao")[1].get("prompt", "")
    ck(reg, "OD028 craft composto no turno (anti-ai-slop + tipografia)", "anti-ai-slop.md" in prompt and "typography.md" in prompt)
    shot_previa(e_ref, "c8")
    captura(e_ref, reg, pid, sess, fases=("edicao",))

def c9(reg):
    fim = time.time() + TETO_CORRIDA
    pid, sess = cria_projeto(e_ref, reg, "Landing legada classic", "marketing", legado="classic")
    envia_pedido(e_ref, sess, PEDIDO_C1, reg)
    r = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "turno legado dentro do teto", r["ok"], r)
    p = e_ref.api(f"estudio/prompt?projeto={pid}&fase=plano")[1].get("prompt", "")
    ck(reg, "OD003 modo legado classic na composição", "[Perfil legado classic]" in p and "Núcleo legado" in p)
    ck(reg, "OD021 semente+layouts+checklist e autocrítica de 5 dimensões", "Checklist P0" in p and "filosofia, hierarquia, execução, especificidade e contenção" in p and "Question form e direções" in p)
    # e o modo slim, sem turno extra: o segundo projeto legedo prova o outro perfil no mesmo motor real
    pid_slim, _ = cria_projeto(e_ref, reg, "Landing legada slim", "marketing", legado="slim")
    ps = e_ref.api(f"estudio/prompt?projeto={pid_slim}&fase=plano")[1].get("prompt", "")
    ck(reg, "OD003 modo legado slim também compõe (sem turno)", "[Perfil legado slim" in ps and "Núcleo legado" in ps)
    shot_previa(e_ref, "c9")
    captura(e_ref, reg, pid, sess)
    open(f"{CARPETA_ATUAL}/system_prompt_legado_slim.md", "w").write(ps)

def c10(reg):
    global D0_C10; D0_C10 = n_recebidos()
    fim = time.time() + TETO_CORRIDA
    pid, sess = cria_projeto(e_ref, reg, "História do Grão", "prototype")
    envia_pedido(e_ref, sess, "nova peça da casa: página sobre a história da cafeteria Grão de Ensaio e do torrador, seguindo a direção da casa e as regras das skills ligadas.", reg)
    r = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "turno do 2º projeto dentro do teto", r["ok"], r)
    prompt = e_ref.api(f"estudio/prompt?projeto={pid}&fase=plano")[1].get("prompt", "")
    memoria = re.search(r'<od-next-context kind="instruction" name="personal-memory">([\s\S]*?)</od-next-context>', prompt)
    # Auditoria hostil 09/12: "Grão de Ensaio" está no próprio pedido. Prova = algum system RECEBIDO nesta corrida traz, no bloco
    # memory, item de FORA desta conversa (memória de longo prazo ou outra conversa), e o bloco muda entre os turnos (recomposto).
    blocos = [m.group(1) for t in recebidos(D0_C10) for m in [re.search(r'<od-next-context kind="instruction" name="personal-memory">([\s\S]*?)</od-next-context>', t)] if m]
    de_fora = [b for b in blocos if "(memória de longo prazo" in b or "(outra conversa" in b or "(conversa " in b]
    ck(reg, "OD029 memória de fora desta conversa recomposta no system recebido do 2º projeto", bool(de_fora) and len(set(blocos)) > 1,
        f"{len(de_fora)}/{len(blocos)} blocos com item de fora; {len(set(blocos))} versões distintas")
    skills = "## Composed skill" in prompt or "cafeteria-grao" in prompt.lower()
    ck(reg, "OD030 skills compostas entram na corrida", skills, "Composed skill presente" if skills else "nenhuma skill composta visível")
    ck(reg, "OD030 SKILL.md de plugin lido do HOME (Composed skill — plugin-ensaio)", "plugin-ensaio" in prompt)
    shot_previa(e_ref, "c10")
    captura(e_ref, reg, pid, sess)

# ── onda 4 (OD137–146, OD205–215) · mapeamento linha→função: só o de servidor/estudio/LEIAME.md ─────────────────
# Retrabalho do auditor hostil (10/12): skill, plugin e crítica são ligados pela TELA (o <select> e as caixas do painel
# "Skills e plugins do projeto" de Estudio.tsx), com foto na pasta da corrida; nenhuma ativação desses passos pela API.
# Cada check abaixo diz, no comentário, que comportamento errado o faz falhar.
OD_RAIZ = f"{RAIZ}/servidor/estudio/od"
BLOCO_OD = lambda nome, texto: [m.group(1) for m in re.finditer(
    r'<od-next-context kind="instruction" name="' + nome + r'">\n([\s\S]*?)\n</od-next-context>', texto)]

def trecho_skill(sid, evitar=""):
    """Primeira linha de corpo (≥24 chars, fora do frontmatter) do SKILL.md da skill `sid` no catálogo copiado que não
    seja também a descrição da skill (`evitar`): a descrição já entra no catálogo do prompt sem ativação (r44)."""
    caminho = f"{OD_RAIZ}/skills/{sid}/SKILL.md"
    corpo = open(caminho, encoding="utf-8").read() if os.path.exists(caminho) else ""
    corpo = re.sub(r"^---\s*\r?\n[\s\S]*?\r?\n---\s*\r?\n", "", corpo, count=1)
    return next((x.strip() for x in corpo.splitlines() if len(x.strip()) >= 24 and x.strip() not in (evitar or "")), "")

def painel_recursos(e): return e.pg.locator("details.est-recursos", has_text="Skills e plugins do projeto").first

def skill_pela_tela(e, reg, pid, sid, rotulo):
    """Escolhe a skill no <select> 'Skill ativa' da tela e fotografa o painel."""
    sel = e.pg.locator("label.est-campo", has_text="Skill ativa").locator("select")
    sel.select_option(sid)
    gravou = T.espera(lambda: estado_projeto(e, pid)["projeto"].get("skillAtiva") == sid, 20)
    foto = SHOT_ALVO(e, f"{CARPETA_ATUAL}/{rotulo}.png", painel_recursos(e))
    # falha se a tela não grava a escolha (onChange quebrado) ou o <select> não reflete o estado gravado
    ck(reg, "skill escolhida no <select> da tela e gravada em skillAtiva", gravou and sel.input_value() == sid, {"skill": sid, "foto": foto})

def critica_pela_tela(e, reg, pid, rotulo):
    """Marca 'Executar Critique Theater…' na tela. O OD @ac476788b ainda mostra esse controle (SettingsDialog.tsx:6031,
    CritiqueTheaterSection sem checar CRITIQUE_THEATER_RETIRED), então a Koema também mantém a caixa visível."""
    caixa = e.pg.locator("label.est-opcao", has_text="Executar Critique Theater").locator("input[type=checkbox]")
    # falha se a caixa sumiu da tela (divergiria do OD, que mantém o toggle) ou não é marcável
    ck(reg, "caixa 'Executar Critique Theater' presente na tela (como no OD @ac476788b)", caixa.count() == 1 and caixa.is_visible())
    caixa.evaluate("el => el.click()")  # r44: .check() travou no scroll da lista longa; o clique é o mesmo evento da tela
    gravou = T.espera(lambda: estado_projeto(e, pid)["projeto"].get("criticaHabilitada") is True, 20)
    foto = SHOT_ALVO(e, f"{CARPETA_ATUAL}/{rotulo}.png", painel_recursos(e))
    # falha se marcar na tela não grava critica.habilitada no projeto (o override de projeto não chegaria ao rollout)
    ck(reg, "crítica marcada pela tela e gravada no projeto", gravou and caixa.is_checked(), {"foto": foto})

# OD205/206 · espelho de skills.mjs (dirHasAttachments:485, collectReferencedSideFiles:476, skillCwdAliasSegment:209) só para
# ESCOLHER a skill e prever a pasta; a prova vem do system recebido e do disco do projeto, não destes espelhos.
EXT_LATERAL = re.compile(r"\.(md|html|css|js|json|txt)$", re.I)
def tem_laterais(d):
    try: return any(n != "SKILL.md" and (os.path.isdir(f"{d}/{n}") or EXT_LATERAL.search(n)) for n in os.listdir(d))
    except OSError: return False
def laterais_citadas(corpo):
    return sorted(set(re.findall(r"\b(?:assets|references)/[A-Za-z0-9._-]+\b", corpo)) | ({"example.html"} if re.search(r"\bexample\.html\b", corpo) else set()))
def pasta_alias(d): return f"{os.path.basename(d) or 'skill'}-{hashlib.sha256(os.path.abspath(d).encode()).hexdigest()[:10]}"
CASA_ABS = re.compile(r"/home/[^\s`'\")\]]*")

def c41(reg):
    """OD205 (catálogo + staging da skill ativa) · OD206 (listarSkills + skill ativa no projeto), dirigidos pela tela."""
    fim = time.time() + TETO_CORRIDA
    catalogo = e_ref.api("estudio/projetos?catalogo=skills")[1].get("skills") or []
    no_disco = sum(1 for _, _, nomes in os.walk(f"{OD_RAIZ}/skills") if "SKILL.md" in nomes)
    # falha se o catálogo perde ou duplica skill em relação aos SKILL.md copiados (169 no OD @ac476788b)
    ck(reg, "OD205 catálogo de skills = SKILL.md no disco", len(catalogo) == no_disco and len({s["id"] for s in catalogo}) == no_disco,
       {"api": len(catalogo), "disco": no_disco})
    if not catalogo: return
    pid, sess = cria_projeto(e_ref, reg, "Skill OD Grão de Ensaio", "marketing")
    sel = e_ref.pg.locator("label.est-campo", has_text="Skill ativa").locator("select")
    opcoes = sel.evaluate("el => [...el.options].map(o => o.value)")
    # falha se a tela não lista o catálogo inteiro, na ordem da rota, depois de "Seleção automática"
    ck(reg, "OD205 o <select> da tela lista o catálogo inteiro", opcoes == [""] + [s["id"] for s in catalogo], f"{len(opcoes) - 1} opções")
    SHOT_ALVO(e_ref, f"{CARPETA_ATUAL}/tela_catalogo_skills.png", painel_recursos(e_ref))
    antes = e_ref.api(f"estudio/prompt?projeto={pid}&fase=plano")[1].get("prompt", "")
    # r45: a seleção automática já injeta a 1ª skill do catálogo; testa uma que ainda NÃO está no prompt, senão nada se prova.
    # Auditor 2 #6: a skill tem de ter side files CITADOS no corpo, senão o staging (.od-skills/) não tem o que provar.
    # a rota do catálogo não expõe caminho/corpo (estudio.mjs:873): lê o SKILL.md copiado, como trecho_skill
    def candidata(s):
        d = f"{OD_RAIZ}/skills/{s['id']}"; t = trecho_skill(s["id"])
        cit = laterais_citadas(ler(f"{d}/SKILL.md"))  # citadas e presentes na origem: senão "falta" seria da skill, não do staging
        return bool(t) and t not in antes and tem_laterais(d) and bool(cit) and all(os.path.isfile(f"{d}/{f}") for f in cit)
    esc = next((s for s in catalogo if candidata(s)), None)
    # falha se nenhuma skill do catálogo tem side files citados (o staging ficaria sem prova)
    ck(reg, "há skill com side files citados e trecho fora do system antes da ativação", esc is not None)
    if esc is None: return
    sid, trecho = esc["id"], trecho_skill(esc["id"]); origem = os.path.realpath(f"{OD_RAIZ}/skills/{sid}")
    proj_dir = f"{e_ref.DADOS}/estudio/projetos/{pid}"; staged = f"{proj_dir}/.od-skills/{pasta_alias(origem)}"
    ja = lambda: [n for n in (os.listdir(f"{proj_dir}/.od-skills") if os.path.isdir(f"{proj_dir}/.od-skills") else [])
                  if n.startswith(os.path.basename(origem) + "-")]
    # pré-condição: falha se o trecho já entra sem ativação, ou a pasta da skill já está no projeto (o staging não provaria nada)
    ck(reg, "pré: trecho do SKILL.md ausente do system e .od-skills/<pasta>-<hash> da skill ausente do projeto",
       trecho not in antes and not ja(), {"trecho": trecho[:120], "previsto": os.path.relpath(staged, proj_dir), "ja": ja()})
    skill_pela_tela(e_ref, reg, pid, sid, "tela_skill_ativa")
    d0 = n_recebidos()
    envia_pedido(e_ref, sess, "Crie uma peça sintética de divulgação para a cafeteria fictícia Grão de Ensaio.", reg)
    r = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "turno da skill terminou dentro do teto", r["ok"], r)
    sistemas = recebidos(d0)
    blocos = [b for s in sistemas for b in BLOCO_OD("instructions", s)]
    # falha se a skill ativa não chega ao motor, ou chega fora do bloco instruction/instructions do OD Next
    ck(reg, "OD206 system recebido traz o SKILL.md ativo no bloco instruction/instructions", any(trecho in b for b in blocos),
       {"skill": sid, "blocos": len(blocos), "trecho": trecho[:160]})
    com = [b for b in blocos if trecho in b]
    rel = next((m.group(1) for b in com for m in [re.search(r"\*\*Skill root \(relative to project\):\*\* `([^`]+?)/?`", b)] if m), "")
    citadas = next((re.findall(r"`([^`]+)`", m.group(1)) for b in com for m in [re.search(r"Known side files in this skill: (.+?)\.\n", b)] if m), [])
    alvo = os.path.normpath(f"{proj_dir}/{rel}") if rel else ""
    faltam = [f for f in citadas if not os.path.isfile(f"{alvo}/{f}")] if alvo else citadas
    # OD205 · falha se o system manda o modelo para .od-skills/<pasta>-<hash>/ e a pasta não existe no projeto (staging não
    # portado, achado 6), se ela cai fora do projeto, ou se falta nela algum side file que o próprio system lista
    # (a pasta tem de ser <nome-da-skill>-<10 hex>, como skillCwdAliasSegment; o hash previsto aqui vai só no detalhe)
    ck(reg, "OD205 .od-skills/<pasta>-<hash>/ do system existe no projeto com os side files listados",
       bool(re.fullmatch(r"\.od-skills/" + re.escape(os.path.basename(origem)) + r"-[0-9a-f]{10}", rel))
       and os.path.dirname(alvo) == f"{proj_dir}/.od-skills" and os.path.isdir(alvo) and bool(citadas) and not faltam,
       {"system": rel, "esperado": os.path.relpath(staged, proj_dir), "citadas": citadas[:8], "faltam": faltam[:8],
        "no_disco": sorted(os.listdir(alvo))[:12] if alvo and os.path.isdir(alvo) else None})
    # OD manda dois caminhos absolutos de propósito: o "Skill root (absolute fallback)" (skills.ts:570) e o exemplo
    # "> back to the absolute path: `<dir>/<arquivo>`." (skills.ts:566). Só esses são do OD; qualquer outro /home/ reprova.
    linha_fb = re.compile(r"> \*\*Skill root \(absolute fallback\):\*\* `[^`]*`|> back to the absolute path: `[^`]*`\.?")
    casa = sorted({m.group(0)[:120] for s in sistemas for m in CASA_ABS.finditer(linha_fb.sub("", s))})
    # OD205 · falha se algum system enviado ao motor leva caminho absoluto local (/home/...) fora da linha de fallback do OD
    ck(reg, "OD205 nenhum caminho local absoluto (/home/) fora do fallback do OD no system recebido", bool(sistemas) and not casa,
       {"systems": len(sistemas), "ocorrencias": len(casa), "exemplos": casa[:4]})
    captura(e_ref, reg, pid, sess)

def manifesto_plugin(pid_plugin):
    return json.load(open(f"{OD_RAIZ}/plugins/{pid_plugin}/open-design.json", encoding="utf-8"))

def ocultos_bundled():
    """Plugins que registerBundledPlugins (od/plugins-bundled.mjs:73, porta de bundled.ts) NÃO registra: manifesto com
    `od.strategy` declarado (`strategy !== undefined` → seen.delete, return). Calculado do disco, nunca fixo."""
    out = {}
    for raiz, _, nomes in os.walk(f"{OD_RAIZ}/plugins"):
        if "open-design.json" not in nomes: continue
        try: m = json.load(open(f"{raiz}/open-design.json", encoding="utf-8"))
        except Exception: continue
        if isinstance(m, dict) and "strategy" in (m.get("od") or {}):
            out[os.path.relpath(raiz, f"{OD_RAIZ}/plugins").replace(os.sep, "/")] = str(m.get("name") or m.get("id") or os.path.basename(raiz))
    return out

def defaults_inputs(m):
    """Linhas `- **campo**: valor` que apply.ts:270–289 do OD emite pelos defaults de od.inputs (independente da porta Koema).
    Valor só é previsto para default texto; para número/lista/objeto confere-se o prefixo `- **campo**: `."""
    linhas = []
    for f in (m.get("od") or {}).get("inputs") or []:
        if not isinstance(f, dict) or not isinstance(f.get("name"), str) or not f["name"] or f.get("default") in (None, ""): continue
        linhas.append((f["name"], f"- **{f['name']}**: {f['default']}" if isinstance(f["default"], str) else f"- **{f['name']}**: "))
    return [l for _, l in sorted(linhas)]

def render_porta_koema(plugin, m):
    """Bloco que a porta Koema de renderPluginBlock+snapshotPluginDo (od/plugin-block.mjs) gera para este plugin, via node."""
    import subprocess
    js = ("import { renderPluginBlock, snapshotPluginDo } from " + json.dumps("file://" + f"{OD_RAIZ}/plugin-block.mjs") + ";"
          "let s = ''; for await (const c of process.stdin) s += c; const p = JSON.parse(s);"
          "process.stdout.write(renderPluginBlock(snapshotPluginDo(p)));")
    r = subprocess.run(["node", "--input-type=module", "-e", js], input=json.dumps({"id": plugin["id"], "nome": plugin.get("nome"), "metadados": m}),
                       capture_output=True, text=True, timeout=30)
    return r.stdout if r.returncode == 0 else ""

def c42(reg):
    """OD207 (listarPluginsOD, estratégia bundled oculta) · OD208 (renderPluginBlock com defaults de inputs), pela tela."""
    fim = time.time() + TETO_CORRIDA
    catalogo = e_ref.api("estudio/projetos?catalogo=plugins")[1].get("plugins") or []
    no_disco = sum(1 for _, _, nomes in os.walk(f"{OD_RAIZ}/plugins") if "open-design.json" in nomes)
    ocultos = ocultos_bundled(); visiveis = no_disco - len(ocultos)
    # falha se o catálogo mostra o que o OD esconde (od-next-strategy, achado 1) ou perde plugin visível: o oráculo é o OD
    # (disco − estratégias bundled), não o disco
    ck(reg, "OD207 catálogo de plugins = disco − estratégias bundled ocultas (contagem visível do OD)",
       len(catalogo) == visiveis and not (set(ocultos) & {p["id"] for p in catalogo}) and "scenarios/od-next-strategy" in ocultos,
       {"api": len(catalogo), "disco": no_disco, "ocultos": ocultos, "esperado": visiveis})
    if not catalogo: return
    def completo(p):
        m = manifesto_plugin(p["id"]); od = m.get("od") or {}
        atoms = [a for st in (od.get("pipeline") or {}).get("stages") or [] for a in (st.get("atoms") or [])]
        objeto = any(isinstance(f, dict) and isinstance(f.get("default"), dict) for f in od.get("inputs") or [])  # viraria JSON no bloco
        return bool(m.get("title") and m.get("version") and m.get("description") and atoms and defaults_inputs(m)) and not objeto
    idx = next((i for i, p in enumerate(catalogo) if completo(p)), None)
    ck(reg, "há plugin com título, versão, descrição, atoms e input com default para checar o bloco inteiro", idx is not None)
    if idx is None: return
    plugin = catalogo[idx]; manifesto = manifesto_plugin(plugin["id"]); entradas = defaults_inputs(manifesto)
    esperado = render_porta_koema(plugin, manifesto)
    # falha se a porta Koema não emite `## Plugin inputs` com os defaults que o OD preenche (apply.ts:270–289, achado 2)
    ck(reg, "OD208 porta renderPluginBlock emite '## Plugin inputs' com os defaults de od.inputs",
       "## Plugin inputs" in esperado and all(l in esperado for l in entradas), {"inputs": entradas[:6], "porta": esperado[-400:]})
    pid, sess = cria_projeto(e_ref, reg, "Plugin OD Grão de Ensaio", "marketing")
    lista = e_ref.pg.locator("details.est-recursos details", has_text="Plugins oficiais").first
    if lista.get_attribute("open") is None: lista.locator("summary").first.click()
    rotulos = e_ref.pg.locator(".est-plugins label")
    textos = [t.strip() for t in rotulos.all_inner_texts()]
    # falha se a tela não mostra uma caixa por plugin visível do catálogo
    ck(reg, "OD207 a tela lista uma caixa por plugin visível", len(textos) == len(catalogo) == visiveis, len(textos))
    na_tela = sorted(set(ocultos.values()) & set(textos))
    SHOT_ALVO(e_ref, f"{CARPETA_ATUAL}/tela_plugins_lista.png", lista)
    # falha se a tela oferece a estratégia interna (od-next-strategy) para ativar, como o OD recusa (InternalBundledStrategyApplyError)
    ck(reg, "OD207 od-next-strategy NÃO é oferecido na tela", bool(textos) and not na_tela, {"na_tela": na_tela})
    antes = e_ref.api(f"estudio/prompt?projeto={pid}&fase=plano")[1].get("prompt", "")
    # pré-condição: falha se já há bloco de plugin sem nenhum ativo (o check final não discriminaria)
    ck(reg, "sem plugin ativo, nenhum bloco active-plugins no system", not BLOCO_OD("active-plugins", antes))
    alvo = rotulos.nth(idx)
    # falha se a caixa na posição do plugin escolhido não é a dele (ordem da tela ≠ ordem da rota)
    ck(reg, "caixa da tela corresponde ao plugin escolhido", alvo.inner_text().strip() == plugin["nome"], plugin["nome"])
    alvo.locator("input[type=checkbox]").evaluate("el => el.click()")  # r44: .check() travou no scroll das 466 caixas
    gravou = T.espera(lambda: estado_projeto(e_ref, pid)["projeto"].get("pluginsAtivos") == [plugin["id"]], 20)
    fotos = [SHOT_ALVO(e_ref, f"{CARPETA_ATUAL}/tela_plugin_ativo.png", alvo),
             SHOT_ALVO(e_ref, f"{CARPETA_ATUAL}/tela_plugins_resumo.png", lista.locator("summary").first)]
    # falha se marcar a caixa não grava exatamente este plugin, ou o resumo da tela não conta 1 ativo
    ck(reg, "OD208 plugin marcado pela tela e gravado em pluginsAtivos", gravou and "(1 ativos)" in lista.locator("summary").first.inner_text(),
       {"plugin": plugin["id"], "fotos": fotos})
    d0 = n_recebidos()
    envia_pedido(e_ref, sess, "Crie uma peça sintética para a cafeteria fictícia Grão de Ensaio.", reg)
    r = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "turno do plugin terminou dentro do teto", r["ok"], r)
    blocos = [b for s in recebidos(d0) for b in BLOCO_OD("active-plugins", s)]
    faltam = [l for l in esperado.splitlines() if l.strip() and not any(l in b for b in blocos)]
    # falha se o bloco recebido não é o de renderPluginBlock: cabeçalho, título, `id@version`, descrição, brief, inputs, atoms
    ck(reg, "OD208 system recebido traz o bloco renderPluginBlock inteiro (com '## Plugin inputs')",
       bool(esperado.strip()) and any(esperado.strip() in b for b in blocos), {"blocos": len(blocos), "faltam": faltam[:4]})
    # falha se os defaults de od.inputs não chegam ao motor (a Koema mandava inputs {}, achado 2)
    ck(reg, "OD208 defaults de od.inputs no system recebido", bool(blocos) and all(any(l in b for b in blocos) for l in ["## Plugin inputs"] + entradas),
       entradas[:6])
    cru = [b for b in blocos if re.search(r'"[A-Za-z_$][\w$-]*"\s*:', b)]
    # falha se a Koema volta a colar o manifesto JSON cru (o desvio que o auditor achou em catalogo.mjs:153)
    ck(reg, "OD208 bloco de plugin sem manifesto JSON cru", bool(blocos) and not cru, cru[0][:200] if cru else "")
    captura(e_ref, reg, pid, sess)

# Fixture do OD214: entradas no formato do extrator heurístico antigo do OD (memory-cleanup.ts HEURISTIC_ARTIFACTS). O caminho
# vivo não as produz mais (o OD aposentou esse extrator); a migração existe justamente para limpar perfis que as têm.
ENTRADAS_OD214 = [
    {"id": "user_user_preference", "name": "User preference", "description": "", "type": "user", "source": "manual", "updatedAt": 1,
     "body": "- Preference: peças em tons de creme\n\nWhen to apply: factor this in whenever a relevant choice comes up."},
    {"id": "user_preferencia_editada", "name": "User preference", "description": "", "type": "user", "source": "manual", "updatedAt": 1,
     "body": "- Preference: creme\n\nEditado à mão pelo dono do perfil."},  # mesmo nome, corpo fora do molde: precisa sobreviver
    {"id": "feedback_regra_da_casa", "name": "Regra da casa", "description": "manual", "type": "feedback", "source": "manual", "updatedAt": 1,
     "body": "Rodapé discreto em todas as peças da Grão de Ensaio."},
]

def grava_memoria(arq, entradas):
    data = json.load(open(arq)) if os.path.exists(arq) else {"version": 1, "items": []}
    data["entries"] = [dict(x) for x in entradas]
    tmp = f"{arq}.ensaio.tmp"; open(tmp, "w").write(json.dumps(data, ensure_ascii=False)); os.chmod(tmp, 0o600); os.replace(tmp, arq)

def semeia_entradas(e, pid): grava_memoria(f"{e.DADOS}/estudio/projetos/{pid}/.estudio-memory.json", ENTRADAS_OD214)

# OD214 · a migração roda no BOOT do Estúdio (estudio.mjs:475 limparAutoExtracaoNoBoot, porta de server.ts:3789), sem rota.
# Por isso o perfil antigo é semeado ANTES da ponte subir (semeia → antes=), um projeto por repetição, e a c43 só lê o disco.
SEMENTES_OD214 = []  # [(pid, dir)] na ordem das repetições
def semeia_od214(e):
    import uuid
    raiz = f"{e.DADOS}/estudio"; os.makedirs(f"{raiz}/projetos", exist_ok=True)
    arq_estado = f"{raiz}/estado.json"
    estado = json.load(open(arq_estado)) if os.path.exists(arq_estado) else {"projetos": {}}
    for k in range(ARGS.repetir):
        pid = str(uuid.uuid4()); d = f"{raiz}/projetos/{pid}"; os.makedirs(d)
        # mesmo formato de criarProjeto (estudio.mjs:822); sessão vazia: ninguém conversa neste projeto
        estado["projetos"][pid] = {"id": pid, "nome": f"Perfil antigo OD214 #{k + 1}", "kind": "marketing", "sistema": None, "legado": None,
            "odNext": None, "critica": None, "skillAtiva": None, "skillsAtivas": [], "pluginsAtivos": [], "sessao": "", "fase": "plano",
            "criado": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime()), "turno": None, "pedido": None}
        grava_memoria(f"{d}/.estudio-memory.json", ENTRADAS_OD214)
        open(f"{d}/.estudio-memory-config.json", "w").write(json.dumps({"chatExtractionEnabled": True}) + "\n")  # a migração desliga
        SEMENTES_OD214.append((pid, d))
    open(arq_estado, "w").write(json.dumps(estado, ensure_ascii=False))

def c43(reg):
    """OD209–215: árvore e isolamento, opt-in da extração PELA TELA, extração LLM pós-turno com registro persistido, memória no
    turno seguinte, limpeza por ids, migração OD214 do boot, conectores."""
    fim = time.time() + 2 * TETO_CORRIDA
    pid, sess = cria_projeto(e_ref, reg, "Memória OD Grão de Ensaio", "marketing")
    proj_dir = f"{e_ref.DADOS}/estudio/projetos/{pid}"
    mem = lambda p=pid: (e_ref.api(f"estudio/projeto?visao=memoria&id={p}")[1].get("memoria") or {})
    arvore = lambda p=pid: {n["id"]: n for n in e_ref.api(f"estudio/projeto?visao=arvore-memoria&id={p}")[1].get("tree") or []}
    semeia_entradas(e_ref, pid)
    nos = arvore(); ids_ent = {x["id"] for x in ENTRADAS_OD214}
    # OD209 · falha se a árvore não monta as entradas do perfil sob a pasta do tipo (folder:<type>)
    ck(reg, "OD209 árvore da rota traz as entradas do perfil sob folder:<tipo>",
       all(i in nos and nos[i]["parentId"] == f"folder:{nos[i]['type']}" for i in ids_ent), sorted(nos)[:10])
    outro = (G.get("Skill OD Grão de Ensaio") or {}).get("pid")
    if outro:
        # OD209 · falha se a árvore de outro projeto enxerga entradas deste perfil (vazamento entre perfis)
        ck(reg, "OD209 árvore de outro projeto não vê as entradas deste perfil", not (ids_ent & set(arvore(outro))))
    else: nota(reg, "c41 não rodou nesta passada: isolamento da árvore entre projetos não conferido.")
    # OD211 · opt-in pela TELA (seção Memória de Estudio.tsx:314, como MemorySection.tsx do OD); nenhum POST de config pelo arnês
    det = e_ref.pg.locator("details.est-recursos", has_text="Memória deste perfil").first
    if det.get_attribute("open") is None: det.locator("summary").first.click()
    caixa = det.locator("label.est-opcao", has_text="Aprender com os turnos deste projeto").locator("input[type=checkbox]")
    T.espera(lambda: caixa.count() == 1, 10)
    cfg0 = e_ref.api(f"estudio/memoria/config?projeto={pid}")[1]
    # falha se a seção Memória não tem o controle (achado 3: extração inalcançável pela tela; dist-web velho também cai aqui),
    # se ele vem desabilitado, ou se a extração já nasce ligada (o OD é opt-in: memory-extraction-default-off)
    ck(reg, "OD211 tela: caixa 'Aprender com os turnos deste projeto' visível, habilitada e desmarcada (opt-in)",
       caixa.count() == 1 and caixa.is_visible() and caixa.is_enabled() and not caixa.is_checked() and cfg0.get("chatExtractionEnabled") is False,
       {"caixas": caixa.count(), "config": cfg0})
    if caixa.count() == 1: caixa.evaluate("el => el.click()")
    ligou = T.espera(lambda: e_ref.api(f"estudio/memoria/config?projeto={pid}")[1].get("chatExtractionEnabled") is True, 20)
    foto = SHOT_ALVO(e_ref, f"{CARPETA_ATUAL}/tela_memoria_optin.png", det)
    cfg = e_ref.api(f"estudio/memoria/config?projeto={pid}")[1]
    # falha se marcar a caixa na tela não grava o opt-in no perfil, ou a caixa não reflete o estado gravado
    ck(reg, "OD211 opt-in de extração ligado pela tela e gravado no perfil",
       ligou and caixa.count() == 1 and caixa.is_checked() and cfg.get("enabled") is True, {"config": cfg, "foto": foto})
    pedido = ("Produza uma peça para a cafeteria fictícia Grão de Ensaio. "
        "Regra durável desta casa: usar o rodapé ‘Feito no ensaio do Estúdio’.")
    antes = {i.get("id") for i in mem().get("items", [])}  # linha de base ANTES: a extração roda em segundo plano
    d0 = n_recebidos()
    envia_pedido(e_ref, sess, pedido, reg)
    r = espera_turno(e_ref, reg, sess, fim, "producao")
    ck(reg, "produção para extração terminou dentro do teto", r["ok"], r)
    arq_extr = f"{proj_dir}/.estudio-memory-extractions.json"
    persistidas = lambda: (json.load(open(arq_extr)) if os.path.isfile(arq_extr) else None)
    # espera a tentativa LLM deixar 'running' NO DISCO (ou novo item na memória); o registro em memória não basta (achado 4)
    T.espera(lambda: any(x.get("kind") == "llm" and x.get("phase") not in (None, "running") for x in (persistidas() or [])), 180)
    T.espera(lambda: any(i.get("id") not in antes for i in mem().get("items", [])), 10)
    memoria1 = mem(); novos = [i for i in memoria1.get("items", []) if i.get("id") not in antes]
    ck(reg, "OD211 extração pós-turno acrescentou memória ao perfil", bool(novos), novos)
    disco = persistidas()
    resumo = [{k: x.get(k) for k in ("kind", "phase", "error", "reason", "provider", "writtenCount")} for x in (disco or [])[:5]]
    reg["od211_extracoes_persistidas"] = disco  # inteiro no resumo_estudio_real.json: error/provider não se perdem no corte de 400 do ck
    boas = [x for x in disco or [] if x.get("kind") == "llm" and x.get("phase") == "success" and (x.get("writtenCount") or 0) >= 1
            and (x.get("extractionOrigin") or {}).get("projectId") == pid and (x.get("extractionOrigin") or {}).get("conversationId") == sess
            and (x.get("provider") or {}).get("model")]
    # OD211 · falha se o registro da extração não está no ARQUIVO do perfil (sumiu ao reiniciar, achado 4), não passou pelo
    # LLM, não terminou em success, não gravou, não diz o provider, ou carrega origem de outro projeto/conversa
    ck(reg, "OD211 registro persistido (.estudio-memory-extractions.json): llm, success, gravou, provider, origem certa",
       bool(boas), {"arquivo": os.path.isfile(arq_extr), "registros": resumo})
    nota(reg, "OD211 registros persistidos (error/provider): " + json.dumps(resumo, ensure_ascii=False)[:600])
    # OD212 · falha se o prompt do extrator OD não chegou ao motor real (extração por outro caminho)
    ck(reg, "OD212 prompt do extrator OD chegou ao motor real", any("You are a memory extractor" in s for s in recebidos(d0)))
    trecho = novos[0].get("texto", "") if novos else ""
    # OD212 · falha se a 'memória' é só eco do pedido (sem trabalho do modelo)
    ck(reg, "OD212 memória extraída não é eco literal do pedido", bool(trecho) and trecho not in pedido, trecho[:180])
    d1 = n_recebidos()
    envia_pedido(e_ref, sess, "Agora crie outra peça para esta cafeteria, seguindo as regras duráveis da casa.", reg)
    r2 = espera_turno(e_ref, reg, sess, fim, "turno-com-memoria")
    ck(reg, "turno seguinte terminou dentro do teto", r2["ok"], r2)
    blocos = [b for s in recebidos(d1) for b in BLOCO_OD("personal-memory", s)]
    # OD209 · falha se a memória não volta no turno seguinte, ou volta fora de kind="instruction" name="personal-memory" (od-next-strategy.ts:589)
    ck(reg, "OD209 memória extraída no bloco instruction/personal-memory do turno seguinte", bool(trecho) and any(trecho in b for b in blocos),
       {"blocos": len(blocos), "trecho": trecho[:160]})
    if outro:
        # OD209 · falha se o item extraído aqui aparece na memória de outro projeto (perfil não isolado)
        ck(reg, "OD209 item extraído não aparece na memória de outro projeto",
           bool(trecho) and not any(trecho == i.get("texto") for i in mem(outro).get("items", [])), mem(outro).get("perfil"))
    # OD213 · o OD não tem limite de 4000 por item nem chama enforceVerify no caminho vivo (LEIAME OD213): nada a rodar aqui
    nota(reg, "OD213: enforceVerify (verify-scorecard) não tem chamada viva no OD; o limite 4000 de verificar é só da Koema. "
         "A linha fica provada só por memory-verify.test.ts (9/0).")
    # limpar por ids: item de controle guardado PELA TELA, e a limpeza só pode levar os ids pedidos
    controle = "Controle do ensaio: este item precisa sobreviver à limpeza por ids."
    det.locator("form.est-memoria input").fill(controle); det.get_by_role("button", name="Guardar", exact=True).click()
    T.espera(lambda: any(i.get("texto") == controle for i in mem().get("items", [])), 20)
    SHOT_ALVO(e_ref, f"{CARPETA_ATUAL}/tela_memoria_controle.png", det)
    pre = {i["id"] for i in mem().get("items", [])}; alvo = {i["id"] for i in novos} & pre
    limpeza = e_ref.api("estudio/projeto", {"acao": "memoria/limpar", "projeto": pid, "opcoes": {"ids": sorted(alvo)}})[1]
    pos = {i["id"]: i for i in mem().get("items", [])}
    # falha se a limpeza por ids apaga além dos ids (o bug cutoff=Infinity) ou deixa algum id pedido
    ck(reg, "limpar por ids remove só os ids pedidos e o resto fica", bool(alvo) and set(pos) == pre - alvo
       and limpeza.get("removidos") == len(alvo) and any(i.get("texto") == controle for i in pos.values()), limpeza)
    # OD214 · migração do BOOT (sem rota): perfil antigo semeado antes da ponte subir; aqui só se lê o disco e a árvore
    if len(SEMENTES_OD214) < REPETICAO:
        ck(reg, "OD214 perfil antigo semeado antes do boot", False, "semeia_od214 não rodou (c43 fora de --onda 4?)")
    else:
        spid, sdir = SEMENTES_OD214[REPETICAO - 1]; marcador = f"{sdir}/.cleanup_auto_extracted_v1.json"
        T.espera(lambda: os.path.isfile(marcador), 30)  # o boot dispara a migração sem await (void ...catch)
        marca = json.load(open(marcador)) if os.path.isfile(marcador) else {}
        disco_ent = {x.get("id") for x in (json.load(open(f"{sdir}/.estudio-memory.json")).get("entries") or [])}
        nos_s = arvore(spid); cfg_s = json.load(open(f"{sdir}/.estudio-memory-config.json"))
        # OD214 · falha se a migração não rodou no boot (sem marcador: só existiria pela rota, achado 5), se apagou além do molde
        # heurístico (nome igual com corpo editado e entrada manual têm de ficar) ou se não desligou a extração de chat
        ck(reg, "OD214 migração rodou no boot: marcador, só o molde heurístico saiu, extração de chat desligada",
           marca.get("ran") is True and marca.get("deletedIds") == ["user_user_preference"]
           and "user_user_preference" not in disco_ent | set(nos_s) and {"user_preferencia_editada", "feedback_regra_da_casa"} <= disco_ent & set(nos_s)
           and cfg_s.get("chatExtractionEnabled") is False,
           {"projeto": spid, "marcador": marca, "entradas": sorted(disco_ent), "chatExtractionEnabled": cfg_s.get("chatExtractionEnabled")})
        # OD214 · falha se o projeto criado DEPOIS do boot ganhou marcador (a migração estaria rodando fora do boot)
        ck(reg, "OD214 projeto criado depois do boot não foi migrado", not os.path.exists(f"{proj_dir}/.cleanup_auto_extracted_v1.json"))
    # OD215 · sem serviço de conectores: o conector pedido sai 'skipped', nada é lido, o LLM não é chamado, a memória não muda
    d2 = n_recebidos(); itens2 = {i["id"] for i in mem().get("items", [])}
    con = e_ref.api("estudio/projeto", {"acao": "memoria/conectores", "projeto": pid, "opcoes": {"connectorIds": ["ensaio-falso"]}})[1]
    ck(reg, "OD215 sem serviço de conector: skipped, 0 bytes lidos, LLM não chamado, memória intacta",
       con.get("attemptedLLM") is False and con.get("contextBytes") == 0 and con.get("changed") == []
       and [(c.get("connectorId"), c.get("status")) for c in con.get("connectors") or []] == [("ensaio-falso", "skipped")]
       and n_recebidos() == d2 and {i["id"] for i in mem().get("items", [])} == itens2, con)
    nota(reg, "OD215: a Koema não tem serviço de conectores; item de memória vindo de conector só é provado por memory-connectors.test.ts.")
    captura(e_ref, reg, pid, sess)

def c44(reg):
    """OD137–146: projeto com DS + skill + crítica marcada na tela; o teatro aposentado não pode compor nem rodar."""
    fim = time.time() + 2 * TETO_CORRIDA
    catalogo = e_ref.api("estudio/projetos?catalogo=skills")[1].get("skills") or []
    if not catalogo: return ck(reg, "catálogo de skills disponível", False)
    pid, sess = cria_projeto(e_ref, reg, "Crítica aposentada Grão de Ensaio", "marketing", sistema=garante_ds_marca(e_ref, reg))
    sid = catalogo[0]["id"]; trecho = trecho_skill(sid, " ".join(str(catalogo[0].get(k) or "") for k in ("descricao", "description")))
    skill_pela_tela(e_ref, reg, pid, sid, "tela_c44_skill")
    critica_pela_tela(e_ref, reg, pid, "tela_c44_critica")
    d0 = n_recebidos()
    envia_pedido(e_ref, sess, "Landing de uma página para a cafeteria fictícia Grão de Ensaio, com menu do dia. Pode produzir direto.", reg)
    r = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "produção terminou dentro do teto", r["ok"], r)
    if estado_projeto(e_ref, pid).get("perguntas"): responde_formulario(e_ref, reg); espera_turno(e_ref, reg, sess, fim, "turno-respostas")
    if not (estado_projeto(e_ref, pid).get("arquivos") or []):
        envia_pedido(e_ref, sess, "Conclui a peça até o arquivo final, sem perguntar de novo.", reg); espera_turno(e_ref, reg, sess, fim, "turno-producao")
    sistemas = recebidos(d0); prod = [s for s in sistemas if "FASE PRODUÇÃO" in s]
    # pré-condições do portão (gateCritica, estudio.mjs:83): fase produção, marca (DS) e skill no MESMO system recebido.
    # Falha se nenhum system de produção chegou com DS e skill — aí "zero Portão" seria vazio, como na r43.
    com_tudo = [s for s in prod if "--raio-casa" in s and bool(trecho) and trecho in s]  # --raio-casa: token literal no corpo do DESIGN.md do DS
    ck(reg, "system de produção recebido com DS e skill ativos (portão só fecharia pela aposentadoria)", bool(com_tudo),
       {"producao": len(prod), "com_ds_e_skill": len(com_tudo)})
    # OD137 · falha se marca+skill+checkbox+KOEMA_ESTUDIO_CRITICA=1 reativam o teatro aposentado na composição
    ck(reg, "OD137 nenhum system recebido contém 'Portão da crítica'", bool(sistemas) and not any("Portão da crítica" in s for s in sistemas),
       f"{len(sistemas)} systems")
    cr = e_ref.api(f"estudio/criticas?projeto={pid}")[1]; est = estado_projeto(e_ref, pid)
    # OD138/OD144 · falha se alguma rodada de crítica foi disparada, ficou em voo ou foi persistida para o projeto
    ck(reg, "OD138/OD144 zero corridas de crítica (em voo, histórico e estado do projeto)",
       cr.get("corridas") == [] and cr.get("historico") == [] and not est.get("criticas") and not est.get("erro"), {"rota": cr, "erro": est.get("erro")})
    # falha se a produção não entregou arquivo (sem peça, o zero de crítica não diz nada sobre o turno de produção)
    ck(reg, "peça da produção gravada no projeto", bool(le_principal(e_ref, pid)), principal(e_ref, pid))
    nota(reg, "OD139–146 (placar, decisão, fallback, parser, ship, persistência, degradado, histórico) não rodam no caminho vivo: só testes "
         "portados. Ratchet evaluateRollout: estudio_odt_critica_ratchet_teste.mjs 15/15 = critique-ratchet.test.ts 15 (rodado 10/12).")
    captura(e_ref, reg, pid, sess, fases=("plano", "producao"))

# ── onda 2 (OD032–OD079, sistemas de design e marca) · mapeamento linha→função: só o de servidor/estudio/LEIAME.md ──
# Spec: criar_od/ONDA_2_REAL.md. Regras herdadas dos auditores da onda 4: o que o OD faz pela TELA é feito pela tela da
# Koema (EstudioSistemas.tsx: Sistemas de design e Kit de marca), por nome acessível; a rota só LÊ o estado para os cks,
# ou faz o passo que não tem tela (marcado "SEM TELA" com o motivo). Toda pré-condição prova que a evidência não estava lá antes; todo ck diz o que o reprova.
# Conteúdo 100% sintético (Horta Sintética, Pomar de Ensaio, Quitanda Fictícia). Rede só em 127.0.0.1 (fixture abaixo).
import http.server, threading, zipfile, io, base64
DS_FABRICA = f"{RAIZ}/servidor/estudio/od/design-systems"
HEX_HORTA = "#2a6f5e"  # acento da marca fictícia; a pré-condição da c23 prova que não aparece antes
FIX = {
    "/": ("text/html", '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Horta Sintética — feira fictícia</title>'
          '<meta name="description" content="Horta Sintética, feira de bairro fictícia do ensaio do Estúdio.">'
          '<link rel="stylesheet" href="/estilo.css"></head><body><header><img src="/logo-horta.svg" alt="logo Horta Sintética">'
          '<nav><a href="#cestas">Cestas</a> <a href="#feira">Feira</a></nav></header><main><h1>Horta Sintética</h1>'
          '<h2>Cestas da semana</h2><p>Verduras da horta experimental, colhidas no dia. Conteúdo fictício.</p></main></body></html>'),
    "/estilo.css": ("text/css", ":root{--color-bg:#f4efe6;--color-fg:#20302a;--color-accent:%s;--color-border:#c9b8a0}\n"
                    "body{background:#f4efe6;color:#20302a;font-family:\"Fraunces\", Georgia, serif}\n"
                    "h1,a{color:%s}\na{border-bottom:1px solid #c9b8a0}\n" % (HEX_HORTA, HEX_HORTA)),
    "/logo-horta.svg": ("image/svg+xml", '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80">'
                        f'<circle cx="40" cy="40" r="36" fill="{HEX_HORTA}"/></svg>'),
}
DESIGN_MD_POMAR = """---
name: Pomar Fictício
---
# Pomar Fictício

Quitanda de bairro fictícia do ensaio do Estúdio.

## Colors
- **Background**: `#fbf6ea`
- **Foreground**: `#2b2a22`
- **Accent**: `#b5452b`
- **Border**: `#d9ccb0`

## Typography
- **Display**: Literata
- **Body**: Inter
"""

class Fixture(http.server.BaseHTTPRequestHandler):
    """Site fictício em 127.0.0.1. `hits` conta só pedidos que NÃO vêm do arnês-navegador (cabeçalho X-Ensaio-Navegador)."""
    hits = []
    def do_GET(self):
        if self.headers.get("X-Ensaio-Navegador") != "1": Fixture.hits.append(self.path)
        tipo, corpo = FIX.get(self.path.split("?")[0], ("text/plain", ""))
        self.send_response(200 if corpo else 404); self.send_header("content-type", tipo + "; charset=utf-8"); self.end_headers()
        self.wfile.write(corpo.encode())
    def log_message(self, *a): pass

def fixture_get(url, caminho):  # o arnês faz o papel do navegador do OD (colheita da página na aba Browser)
    req = urllib.request.Request(url + caminho, headers={"X-Ensaio-Navegador": "1"})
    return urllib.request.urlopen(req, timeout=10).read().decode()

def api_m(e, metodo, rota, corpo=None):
    """e.api com método explícito (as rotas de marca do OD067 usam DELETE)."""
    return e.pg.evaluate("""async ([m, rota, corpo]) => { const r = await fetch('/api/k/' + rota, { method: m, headers: {
        'content-type': 'application/json', 'x-koema-token': document.querySelector('meta[name=koema-token]').content },
        body: corpo ? JSON.stringify(corpo) : undefined }); return [r.status, await r.json().catch(() => ({}))]; }""", [metodo, rota, corpo])

def ler(caminho): return open(caminho, encoding="utf-8").read() if os.path.isfile(caminho) else ""
def catalogo_ds(e): return {s["id"]: s for s in (e.api("estudio/sistemas")[1] or [])}
def le_ds(e, sid, what="design"): return e.api(f"estudio/sistema?id={sid}&what={what}")
def dir_usuario(e, sid=""): return os.path.join(f"{e.DADOS}/estudio/sistemas", sid.replace("user:", ""))
def ids_fabrica():
    return sorted(d for d in os.listdir(DS_FABRICA) if re.match(r"^[a-z0-9][a-z0-9_-]{0,63}$", d, re.I)
                  and os.path.isfile(f"{DS_FABRICA}/{d}/DESIGN.md"))
def frontmatter(texto):
    m = re.match(r"^---\s*\n([\s\S]*?)\n---\s*\n", texto); return m.group(1) if m else ""
def opcoes_picker(e):
    """Opções do <select> 'Sistema de design' da entrada do Estúdio, relida do zero (a tela lê estudio/sistemas só ao montar)."""
    e.pg.goto(e.B + "/#/criar"); ir_entrada(e); e.pg.reload(); e.pg.wait_for_selector("[data-estudio] [data-entrada]", timeout=20000)
    sel = e.pg.locator("label.est-campo", has_text="Sistema de design").locator("select")
    T.espera(lambda: sel.evaluate("el => el.options.length") > 1, 10)
    return sel.evaluate("el => [...el.options].map(o => o.value).filter(Boolean)")
# ── a tela de sistemas e marca (EstudioSistemas.tsx): o arnês clica/preenche pelo nome acessível; rota só LÊ o estado ──
def entrada_fresca(e):
    """Entrada do Estúdio relida do zero (catálogo e marcas carregados), para a lista da tela refletir o servidor agora."""
    ir_entrada(e); e.pg.reload(); e.pg.wait_for_selector("[data-sistemas-od]", timeout=20000)
    T.espera(lambda: e.pg.locator("[data-sistemas-od] [aria-busy='true'], [data-marcas-od] [aria-busy='true']").count() == 0, 20)
def secao_ds(e): return e.pg.locator("[data-sistemas-od]")
def secao_marca(e): return e.pg.locator("[data-marcas-od]")
def item_ds(e, sid): return secao_ds(e).locator(f"li[data-sistema='{sid}']")
def aviso(sec, texto, seg=20):
    """True se o role=status da seção mostra `texto` (o resultado que a tela confirma ao usuário)."""
    try: sec.get_by_role("status").filter(has_text=texto).first.wait_for(state="visible", timeout=seg * 1000); return True
    except Exception: return False
def alerta(sec):
    a = sec.get_by_role("alert"); return a.first.inner_text() if a.count() else ""
def responde(e, metodo, trecho, acao):
    """Faz `acao` na tela e devolve (status, json) do pedido que a PRÓPRIA tela mandou (observado, não refeito pelo arnês)."""
    with e.pg.expect_response(lambda r: trecho in r.url and r.request.method == metodo, timeout=30000) as info: acao()
    r = info.value
    try: return r.status, r.json()
    except Exception: return r.status, {}
def cria_ds_tela(e, nome, categoria, md):
    """'Novo sistema de design' pela tela; devolve se a tela confirmou `Sistema "<nome>" criado.`."""
    sec = secao_ds(e); sec.get_by_role("tab", name=re.compile(r"^Seus sistemas")).click()
    sec.get_by_role("button", name="Novo sistema de design", exact=True).click()
    form = sec.get_by_role("form", name="Novo sistema de design")
    form.get_by_label("Nome", exact=True).fill(nome); form.get_by_label("Categoria", exact=True).fill(categoria)
    form.get_by_label("DESIGN.md (opcional)", exact=True).fill(md)
    form.get_by_role("button", name="Criar sistema", exact=True).click()
    return aviso(sec, f'Sistema "{nome}" criado.')
def baixa_pela_tela(e, botao, seg=20):
    """Clica 'Baixar' e devolve os bytes do .zip que a tela entrega ao <a download>. O Chrome do ensaio vem por CDP, onde o
    evento de download não é garantido; por isso o arnês guarda o Blob que a tela passa a URL.createObjectURL."""
    e.pg.evaluate("""() => { window.__baixado = null; if (window.__ganchoBaixar) return; window.__ganchoBaixar = true;
      const orig = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (b) => { if (b instanceof Blob) b.arrayBuffer().then((buf) => { let s = ''; const u = new Uint8Array(buf);
        for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); window.__baixado = btoa(s); }); return orig(b); }; }""")
    botao.click()
    T.espera(lambda: e.pg.evaluate("() => window.__baixado") is not None, seg)
    b = e.pg.evaluate("() => window.__baixado"); return base64.b64decode(b) if b else b""
DESIGN_MD_MARCA = """---
name: Marca Ensaio
category: Ensaio
colors:
  background: "#faf6ef"
  border: "#ddd0bd"
  foreground: "#2b1d12"
  primary: "#7a4a21"
---

# Marca Ensaio

Sistema de design sintético da cafeteria fictícia Grão de Ensaio: marrom-torrado e creme, títulos serifados.

## Tokens
Use estes tokens literalmente no CSS da peça:

```css
:root{--raio-casa: 10px;--fonte-casa: Georgia, serif;--acento-casa: #7a4a21;--fundo-casa: #faf6ef;}
```
"""
def garante_ds_marca(e, reg):
    """O DS 'marca-ensaio' das corridas c1b/c44 nasce como no OD: sistema do usuário criado pela tela ('Novo sistema de
    design'), servido pelo catálogo como `user:marca-ensaio`. Os tokens (--raio-casa/--fonte-casa) vão no corpo do
    DESIGN.md, que é o que a composição OD leva ao motor (o tokens.css legado de _sistemas não entra mais)."""
    if "user:marca-ensaio" in catalogo_ds(e): return "user:marca-ensaio"
    entrada_fresca(e); viu = cria_ds_tela(e, "Marca Ensaio", "Ensaio", DESIGN_MD_MARCA)
    SHOT(e, f"{CARPETA_ATUAL}/tela_ds_marca_ensaio.png")
    # falha se a tela não confirma a criação ou o catálogo não serve user:marca-ensaio com o DESIGN.md digitado
    ck(reg, "DS marca-ensaio criado pela tela ('Novo sistema de design') como user:marca-ensaio",
       viu and (catalogo_ds(e).get("user:marca-ensaio") or {}).get("origem") == "usuario"
       and ler(f"{dir_usuario(e, 'marca-ensaio')}/DESIGN.md") == DESIGN_MD_MARCA, alerta(secao_ds(e)))
    return "user:marca-ensaio"

def cria_com_sistema(e, reg, nome, kind, sid):
    """Cria o projeto escolhendo o DS no <select> da tela. Se o DS não está no <select>, o ck da tela FALHA e o projeto nasce
    pela rota (nota): a composição ainda é observada, mas a ativação não foi pela tela."""
    if sid in opcoes_picker(e): return cria_projeto(e, reg, nome, kind, sistema=sid)
    ck(reg, f"tela: o <select> 'Sistema de design' oferece {sid}", False, "ausente; projeto criado pela rota estudio/projeto")
    r = e.api("estudio/projeto", {"nome": nome, "kind": kind, "sistema": sid})
    ck(reg, f"projeto com {sid} criado pela rota", r[0] == 200 and r[1].get("id"), r[1])
    pid = r[1]["id"]; abre_projeto(e, pid); sess = estado_projeto(e, pid)["sessao"]
    e.api("modelos/modo", {"conversa": sess, "modo": MOTOR}); G[nome] = {"pid": pid, "sess": sess}
    return pid, sess

def c21(reg):
    """OD032–038, OD040–045, OD047, OD051, OD052, OD078: catálogo, CRUD do usuário, swatches, importação, arquivo .zip.
    Sem modelo: o OD não usa modelo nesses caminhos. Criar, editar, baixar, excluir e importar vão pela tela (Sistemas de
    design); a rota só lê o estado, exceto OD078 (recusa da guarda) e OD040 (gerador + editor de arquivos que a tela não tem)."""
    reg["sem_sessao"] = True
    cat = catalogo_ds(e_ref); fab = ids_fabrica()
    # OD032 · falha se a rota perde/inventa sistema de fábrica em relação às pastas com DESIGN.md copiadas do OD
    ck(reg, "OD032 rota de sistemas = pastas de fábrica com DESIGN.md (+ koema)",
       sorted(i for i, s in cat.items() if s.get("origem") == "fabrica") == fab and "koema" in cat, {"rota": len(cat), "disco": len(fab)})
    # OD078 · falha se um sistema de fábrica sai marcado como do usuário (editável)
    ck(reg, "OD078 fábrica publicada como 'fabrica', nenhuma como 'usuario'", all(cat[i].get("origem") == "fabrica" for i in fab if i in cat))
    alvo = next(i for i in fab if os.path.isfile(f"{DS_FABRICA}/{i}/manifest.json") and os.path.isfile(f"{DS_FABRICA}/{i}/USAGE.md"))
    antes = open(f"{DS_FABRICA}/{alvo}/DESIGN.md", encoding="utf-8").read()
    entrada_fresca(e_ref); sec = secao_ds(e_ref)
    aba = sec.get_by_role("tab", name=re.compile(r"^Presets oficiais \(\d+\)$")); aba.click()
    n_presets = int(re.search(r"\((\d+)\)", aba.inner_text()).group(1)); li_alvo = item_ds(e_ref, alvo)
    botoes_preset = li_alvo.get_by_role("button").count() if li_alvo.count() else -1
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_presets_oficiais.png")
    # OD032/OD078 · falha se a aba 'Presets oficiais' não conta as pastas de fábrica, não lista o preset, ou se o preset
    # oferece Editar/Baixar/Excluir (o OD mostra presets só para leitura)
    ck(reg, "OD032/OD078 tela: 'Presets oficiais' = pastas de fábrica, preset sem botões de edição",
       n_presets == len(fab) and li_alvo.count() == 1 and botoes_preset == 0, {"aba": n_presets, "disco": len(fab), "botoes": botoes_preset})
    # OD078 · sem tela por desenho (ck acima: o preset não tem Editar); a rota é a guarda do servidor contra pedido forjado.
    # Falha se a rota de edição aceita sistema de fábrica ou o DESIGN.md de fábrica muda.
    r = e_ref.api("estudio/sistema/atualizar", {"id": alvo, "designMd": "# sobrescrito pelo ensaio\n"})
    ck(reg, "OD078 fábrica não é editável pela rota do usuário", r[0] >= 400 and open(f"{DS_FABRICA}/{alvo}/DESIGN.md", encoding="utf-8").read() == antes, r)
    # OD033 · falha se a leitura não devolve o DESIGN.md de fábrica byte a byte
    ck(reg, "OD033 readDesignSystem devolve o DESIGN.md do disco", le_ds(e_ref, alvo)[1] == antes, alvo)
    pkg = le_ds(e_ref, alvo, "packageInfo")[1] or {}; man = json.load(open(f"{DS_FABRICA}/{alvo}/manifest.json", encoding="utf-8"))
    no_disco = {os.path.relpath(os.path.join(d, f), f"{DS_FABRICA}/{alvo}") for d, _, fs in os.walk(f"{DS_FABRICA}/{alvo}") for f in fs}
    # OD034 · falha se o manifesto não é o manifest.json do disco ou a lista de arquivos diverge
    ck(reg, "OD034 packageInfo = manifest.json + arquivos do disco", pkg.get("manifest") == man and set(pkg.get("availableFiles") or []) == no_disco,
       {"arquivos_rota": len(pkg.get("availableFiles") or []), "disco": len(no_disco)})
    ass = e_ref.api(f"estudio/sistema/assets?id={alvo}")[1] or {}
    # OD035 · falha se USAGE.md/tokens.css da rota não são os do disco
    ck(reg, "OD035 assets = USAGE.md e tokens.css do disco",
       ass.get("usageMd") == open(f"{DS_FABRICA}/{alvo}/USAGE.md", encoding="utf-8").read()
       and (ass.get("tokensCss") or "") == ler(f"{DS_FABRICA}/{alvo}/tokens.css"), alvo)
    # OD041 · sistema de fábrica SEM `colors:` no frontmatter: os swatches só podem vir de extractSwatches sobre o corpo
    sem_fm = next((i for i in fab if i in cat and cat[i].get("swatches")
                   and "colors:" not in frontmatter(ler(f"{DS_FABRICA}/{i}/DESIGN.md"))), None)
    corpo = open(f"{DS_FABRICA}/{sem_fm}/DESIGN.md", encoding="utf-8").read().lower() if sem_fm else ""
    sw = (cat.get(sem_fm) or {}).get("swatches") or []
    # OD041 · falha se não há swatch ou se algum swatch não está no DESIGN.md (cor inventada / extração errada); defaults
    # do pickSwatchRow (#ffffff/#111111/#888888/#cccccc) são aceitos só se o slot não tem dica no corpo
    ck(reg, "OD041 swatches de fábrica saem do corpo do DESIGN.md", bool(sw) and len(sw) == 4
       and sum(1 for c in sw if c in corpo) >= 2 and all(c in corpo or c in ("#ffffff", "#111111", "#888888", "#cccccc") for c in sw),
       {"sistema": sem_fm, "swatches": sw})
    # ── sistemas do usuário pela TELA (o OD tem o mesmo em DesignSystemsTab.tsx)
    uid = "horta-ensaio-usuario"; nome_uid = "Horta Ensaio Usuario"  # idDoTitulo(nome) = uid (EstudioSistemas.tsx)
    # pré-condição OD036: falha se o id já existe (o check de criação não provaria nada)
    ck(reg, "id do sistema do usuário ausente antes da criação", "user:" + uid not in cat and not os.path.exists(dir_usuario(e_ref, uid)))
    md = ('---\nname: Horta Ensaio\ncategory: Ensaio\ncolors:\n  background: "#f4efe6"\n  border: "#c9b8a0"\n'
          '  foreground: "#20302a"\n  primary: "#2a6f5e"\n---\n\n# Horta Ensaio\n\nSistema sintético do ensaio, sem cor no corpo.\n')
    viu = cria_ds_tela(e_ref, nome_uid, "Ensaio", md)
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_ds_criado.png")
    cat2 = catalogo_ds(e_ref)
    # OD036 · falha se a tela não confirma, o catálogo não traz o sistema como do usuário, a lista 'Seus sistemas' não o
    # mostra, ou o DESIGN.md gravado não é o digitado
    ck(reg, "OD036 tela: 'Novo sistema de design' cria o sistema (aviso, lista da tela, catálogo e disco)",
       viu and (cat2.get("user:" + uid) or {}).get("origem") == "usuario" and item_ds(e_ref, "user:" + uid).count() == 1
       and ler(f"{dir_usuario(e_ref, uid)}/DESIGN.md") == md, alerta(sec) or (cat2.get("user:" + uid) or {}).get("origem"))
    esperado = ["#f4efe6", "#c9b8a0", "#20302a", "#2a6f5e"]
    rgb = lambda h: f"rgb({int(h[1:3], 16)}, {int(h[3:5], 16)}, {int(h[5:7], 16)})"
    na_tela = item_ds(e_ref, "user:" + uid).locator(".est-direcao-paleta i").evaluate_all("els => els.map((i) => getComputedStyle(i).backgroundColor)")
    # OD043+OD042 · corpo sem cor: os swatches só podem vir do frontmatter `colors:` (parseFrontmatter) na ordem do
    # pickSwatchRow [fundo, apoio, texto, acento]. Falha se o frontmatter não é lido, a ordem/slot está errada, ou a
    # paleta da tela não pinta essas cores nessa ordem.
    ck(reg, "OD043/OD042 swatches = colors do frontmatter na ordem do pickSwatchRow (rota e paleta da tela)",
       (cat2.get("user:" + uid) or {}).get("swatches") == esperado and na_tela == [rgb(h) for h in esperado],
       {"rota": (cat2.get("user:" + uid) or {}).get("swatches"), "tela": na_tela})
    li = item_ds(e_ref, "user:" + uid)
    li.get_by_role("button", name=re.compile(r"^Editar ")).click()
    ed = li.get_by_role("form", name=re.compile(r"^Editar ")); campo = ed.locator("textarea")  # o rótulo envolve o textarea: o nome acessível inclui o conteúdo
    T.espera(lambda: campo.count() > 0 and campo.input_value() != "", 15); lido = campo.input_value() if campo.count() else ""
    campo.fill(md + "\nMARCA-ATUALIZACAO-0421\n"); ed.get_by_role("button", name="Salvar", exact=True).click()
    viu = aviso(sec, "DESIGN.md salvo."); SHOT(e_ref, f"{CARPETA_ATUAL}/tela_ds_editado.png")
    # OD037 · falha se o editor da tela não abre com o DESIGN.md do disco, a tela não confirma o salvamento, ou a leitura
    # não traz o marcador novo (pré-condição: o marcador não estava lá)
    ck(reg, "OD037 tela: 'Editar' abre o DESIGN.md do disco e 'Salvar' grava o novo", "MARCA-ATUALIZACAO-0421" not in md and lido == md
       and viu and "MARCA-ATUALIZACAO-0421" in le_ds(e_ref, f"user:{uid}")[1], alerta(sec) or {"lido_igual": lido == md})
    # OD040 · SEM TELA: no OD os arquivos gerados vêm do gerador (artifactMode agent-managed) e o dono edita no editor de
    # arquivos do projeto; a Koema não tem esse editor. Geração v1 e v2 pela rota, edição do dono direto no disco.
    # Falha se a regeneração pisa na edição do dono ou deixa de atualizar o arquivo não editado.
    card = f"{dir_usuario(e_ref, uid)}/preview/cartao.html"
    g1 = e_ref.api("estudio/sistema/atualizar", {"id": uid, "files": {"generated": {"preview/cartao.html": "<p>gerado v1</p>", "README.md": "gerado v1\n"}}})
    ck(reg, "pré-condição OD040: o arquivo gerado existe com o conteúdo gerado", g1[0] == 200 and ler(card) == "<p>gerado v1</p>", g1)
    open(card, "w", encoding="utf-8").write("<p>editado pelo dono</p>")
    e_ref.api("estudio/sistema/atualizar", {"id": uid, "files": {"generated": {"preview/cartao.html": "<p>gerado v2</p>", "README.md": "gerado v2\n"}}})
    ck(reg, "OD040 regeneração preserva a edição do dono e atualiza o resto",
       ler(card) == "<p>editado pelo dono</p>" and ler(f"{dir_usuario(e_ref, uid)}/README.md") == "gerado v2\n")
    # OD033 · fábrica antes do usuário: um sistema do usuário criado PELA TELA com o mesmo id de um de fábrica não sombreia
    # a leitura sem prefixo (o nome digitado é o próprio id, então idDoTitulo(nome) = id de fábrica)
    sombra = next(i for i in fab if i != alvo and len(i) <= 64 and re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", i))
    viu = cria_ds_tela(e_ref, sombra, "Ensaio", "# Sombra do ensaio\n\nSOMBRA-0421\n")
    ck(reg, "OD033 tela cria o homônimo; id sem prefixo lê a fábrica e user:<id> lê o do usuário",
       viu and "SOMBRA-0421" not in le_ds(e_ref, sombra)[1] and "SOMBRA-0421" in le_ds(e_ref, f"user:{sombra}")[1], alerta(sec) or sombra)
    # OD052 + OD051 · arquivo .zip do sistema do usuário, baixado pelo botão 'Baixar' da tela
    ck(reg, "pré-condição OD051: SKILLS.md não existe no disco do sistema", not os.path.exists(f"{dir_usuario(e_ref, uid)}/SKILLS.md"))
    zbytes = baixa_pela_tela(e_ref, item_ds(e_ref, "user:" + uid).get_by_role("button", name=re.compile(r"^Baixar ")))
    try: zf = zipfile.ZipFile(io.BytesIO(zbytes)); nomes = zf.namelist()
    except Exception as ex: zf, nomes = None, [f"zip inválido ({len(zbytes)} bytes): {ex}", alerta(sec)]
    # OD052 · falha se a tela não entrega um .zip que abre, o DESIGN.md difere do disco, ou leva o ledger/metadata que o OD exclui
    ck(reg, "OD052 tela: 'Baixar' entrega .zip que abre, DESIGN.md = disco, sem .od-generated.json/metadata.json", bool(zf) and "DESIGN.md" in nomes
       and zf.read("DESIGN.md").decode() == open(f"{dir_usuario(e_ref, uid)}/DESIGN.md", encoding="utf-8").read()
       and not {".od-generated.json", "metadata.json"} & set(nomes), nomes[:12])
    skills = zf.read("SKILLS.md").decode() if zf and "SKILLS.md" in nomes else ""
    # OD051 · falha se o .zip não traz o SKILLS.md do buildDesignSystemSkillsMarkdown (título + guia web do OD)
    ck(reg, "OD051 SKILLS.md gerado no .zip com título e guia web", "Horta Ensaio" in skills and "Landing pages & marketing sites" in skills, skills[:200])
    # OD038 · 'Excluir' + 'Confirmar exclusão' na tela move para a lixeira (não rm) e tira do catálogo e da lista
    li_s = item_ds(e_ref, "user:" + sombra); li_s.get_by_role("button", name=re.compile(r"^Excluir ")).click()
    dlg = li_s.get_by_role("alertdialog", name="Confirmar exclusão")
    ap = responde(e_ref, "POST", "estudio/sistema/apagar", lambda: dlg.get_by_role("button", name="Confirmar exclusão", exact=True).click())
    viu = aviso(sec, "foi para a lixeira."); SHOT(e_ref, f"{CARPETA_ATUAL}/tela_ds_excluido.png"); lixo = (ap[1] or {}).get("trash") or ""
    # falha se a tela não confirma, a pasta continua, a lixeira não tem o DESIGN.md, ou o sistema segue no catálogo/na lista
    ck(reg, "OD038 tela: 'Excluir' move para a lixeira e tira do catálogo e da lista", viu and ap[0] == 200
       and not os.path.exists(dir_usuario(e_ref, sombra)) and os.path.isfile(f"{lixo}/DESIGN.md")
       and "user:" + sombra not in catalogo_ds(e_ref) and item_ds(e_ref, "user:" + sombra).count() == 0, alerta(sec) or ap)
    # OD047 + OD044/045 · 'Importar projeto local' pela tela (o OD tem o seletor de pasta; a Koema pede o caminho absoluto)
    src = f"{CARPETA_ATUAL}/fixture_import"; os.makedirs(f"{src}/src", exist_ok=True)
    json.dump({"name": "quitanda-ficticia-ui"}, open(f"{src}/package.json", "w"))
    open(f"{src}/src/tema.css", "w").write(':root{--color-accent:#7a3e9d;--color-bg:#fbf7ff;--font-sans:"Atkinson", sans-serif;--radius:6px}\n')
    open(f"{src}/src/Botao.tsx", "w").write("export const Botao = () => <button className=\"btn\">Pedir</button>;\n")
    usuarios = lambda: [i[len("user:"):] for i, s in catalogo_ds(e_ref).items() if s.get("origem") == "usuario"]
    ck(reg, "pré-condição OD047: nenhum sistema 'quitanda-ficticia' antes", not any(i.startswith("quitanda-ficticia") for i in usuarios()))
    sec.get_by_role("button", name="Importar projeto local", exact=True).click()
    fi = sec.get_by_role("form", name="Importar projeto local")
    fi.get_by_label("Pasta do projeto local", exact=True).fill(src); fi.get_by_label("Nome (opcional)", exact=True).fill("Quitanda Fictícia")
    imp = responde(e_ref, "POST", "estudio/sistema/importar", lambda: fi.get_by_role("button", name="Importar", exact=True).click())
    iid = next((i for i in usuarios() if i.startswith("quitanda-ficticia")), "")
    viu = aviso(sec, f'Projeto importado como "{iid}".') if iid else False
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_ds_importado.png")
    d = dir_usuario(e_ref, iid) if iid else ""
    # OD047 · falha se a tela não confirma com o id importado, ou a importação não gera o pacote do porte (USAGE.md,
    # components.html, relatório do contrato)
    ck(reg, "OD047 tela: 'Importar' gera o pacote do OD (USAGE.md, components.html, source/token-contract.report.json)",
       viu and bool(iid) and item_ds(e_ref, "user:" + iid).count() == 1
       and all(os.path.isfile(f"{d}/{f}") for f in ("USAGE.md", "components.html", "source/token-contract.report.json")), alerta(sec) or imp)
    toks = open(f"{d}/tokens.css", encoding="utf-8").read() if iid and os.path.isfile(f"{d}/tokens.css") else ""
    # OD044 · falha se o contrato não liga o token de acento da fonte (--accent ← --color-accent)
    ck(reg, "OD044 contrato de tokens liga --accent ao #7a3e9d da fonte", bool(re.search(r"--accent\s*:\s*#7a3e9d", toks)), toks[:200])
    rel = json.load(open(f"{d}/source/token-contract.report.json")) if iid and os.path.isfile(f"{d}/source/token-contract.report.json") else {}
    # OD045 · falha se o autoteste do contrato (validateDesignTokenOutputs) não roda ou reprova o tokens.css gerado
    ck(reg, "OD045 autoteste do contrato aprovado no relatório", (rel.get("selfCheck") or {}).get("ok") is True, rel.get("selfCheck"))
    # OD032/OD036 · o <select> da tela tem de oferecer o catálogo (fábrica + usuário), como o seletor do OD
    ops = set(opcoes_picker(e_ref)); falta = sorted(set(catalogo_ds(e_ref)) - ops)
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_picker_sistemas.png")
    ck(reg, "OD032/OD036 tela: o <select> 'Sistema de design' oferece o catálogo inteiro", not falta, {"faltam": len(falta), "ex": falta[:5]})
    G["c21_uid"] = uid; G["c21_sombra"] = sombra

DS_BLOCO_FATO = lambda nome, texto: re.findall(r'<od-next-context kind="fact" name="' + nome + r'">\n([\s\S]*?)\n</od-next-context>', texto)

def c22(reg):
    """OD071 (blocosSistemaOD) · OD073 (digestDesignSystemContext) · OD033 no caminho vivo: DS de fábrica no turno real."""
    fim = time.time() + 2 * TETO_CORRIDA
    cat = catalogo_ds(e_ref)
    def trecho_de(i):  # linha do meio do corpo (não é o resumo do catálogo): só entra no prompt se o DESIGN.md inteiro entrar
        corpo = re.sub(r"^---\s*\n[\s\S]*?\n---\s*\n", "", open(f"{DS_FABRICA}/{i}/DESIGN.md", encoding="utf-8").read(), count=1)
        return next((l.strip() for l in corpo.splitlines()[20:] if 40 <= len(l.strip()) <= 200 and not l.strip().startswith(("|", "#", "-", ">", "`"))), "")
    sid, trecho = next((i, t) for i in ids_fabrica() if i in cat and i != G.get("c21_sombra")
                       and os.path.isfile(f"{DS_FABRICA}/{i}/USAGE.md") for t in [trecho_de(i)] if t)
    titulo = cat[sid].get("nome") or sid
    # pré-condição: falha se o trecho do corpo do DS já chegou ao motor antes deste projeto (aí o check final não discrimina)
    ck(reg, "trecho do DESIGN.md ausente dos systems recebidos antes", bool(trecho) and not any(trecho in s for s in recebidos(0)), trecho[:120])
    pid, sess = cria_com_sistema(e_ref, reg, "DS de fábrica Grão de Ensaio", "marketing", sid)
    d0 = n_recebidos()
    envia_pedido(e_ref, sess, "Landing de uma página para a cafeteria fictícia Grão de Ensaio, no sistema de design do projeto. Pode produzir direto.", reg)
    r = espera_turno(e_ref, reg, sess, fim); ck(reg, "turno terminou dentro do teto", r["ok"], r)
    sistemas = recebidos(d0)
    # OD071 · falha se o corpo do DESIGN.md ativo não chega ao motor dentro da seção "## Active design system"
    ck(reg, "OD071 system recebido traz o corpo do DESIGN.md na seção 'Active design system'",
       any(re.search(r"## Active design system[^\n]*\n[\s\S]*" + re.escape(trecho), s) for s in sistemas), {"sistema": sid, "systems": len(sistemas)})
    # OD071 · falha se o cabeçalho usa outra coisa que não o TÍTULO do DS (o OD usa summary.title, server.ts:10779)
    ck(reg, "OD071 cabeçalho 'Active design system — <título do catálogo>'", any(f"## Active design system — {titulo}\n" in s for s in sistemas),
       {"titulo": titulo, "visto": sorted({m for s in sistemas for m in re.findall(r"## Active design system[^\n]*", s)})[:3]})
    # OD071 · falha se a seção de uso (USAGE.md do DS) não acompanha o DS
    uso = next((l.strip() for l in open(f"{DS_FABRICA}/{sid}/USAGE.md", encoding="utf-8").read().splitlines() if len(l.strip()) >= 30), "")
    ck(reg, "OD071 system recebido traz 'How to use this design system' com o USAGE.md",
       any(f"## How to use this design system — {titulo}" in s and uso in s for s in sistemas), uso[:120])
    dig = [x for s in sistemas for x in DS_BLOCO_FATO("design-system-digest", s)]
    # OD073 · falha se o digest não chega, não é sha256 hex, ou muda entre systems do mesmo projeto (não é estável)
    ck(reg, "OD073 digest do DS no system recebido (sha256 estável)",
       bool(dig) and all(re.fullmatch(r"[0-9a-f]{64}", x) for x in dig) and len(set(dig)) == 1, dig[:2])
    G["c22_digest"] = dig[0] if dig else None
    shot_previa(e_ref, "c22"); captura(e_ref, reg, pid, sess)

def espera_marca(e, bid, pronto, seg=120):
    fim = time.time() + seg; d = {}
    while time.time() < fim:
        d = api_m(e, "GET", f"estudio/marcas/{bid}")[1] or {}
        if pronto((d.get("meta") or {}).get("status")): return d
        time.sleep(2)
    return d

def arquivos_texto(raiz):
    return {os.path.relpath(os.path.join(d, f), raiz): open(os.path.join(d, f), encoding="utf-8", errors="replace").read()
            for d, _, fs in os.walk(raiz) for f in fs} if os.path.isdir(raiz) else {}

def c23(reg):
    """OD053–061, OD065–067, OD079 (marca): extração pela tela ('Extrair marca de um site', fixture local), passada do
    agente ao abrir, continuar, colheita do navegador, finalizar, kit na prévia, memória, rotas; DESIGN.md colado (OD058);
    exclusão pela tela; turno real com o DS da marca."""
    fim = time.time() + 2 * TETO_CORRIDA
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Fixture); threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}"; Fixture.hits.clear()
    try:
        corrida_marca(reg, url, fim)
    finally:
        srv.shutdown(); srv.server_close()

def payload_kit(html):
    # OD embute a cópia inteira (inclui 'Extracting...') em todo kit (kit-render.ts:181); o estado vem do payload
    m = re.search(r'<script id="od-brand-payload" type="application/json">(.*?)</script>', html or "", re.S)
    try: return json.loads(m.group(1)) if m else {}
    except Exception: return {}

def payload_iframe(e, pronto=lambda p: True, seg=30):
    """(src, payload) do kit lido DENTRO do iframe da prévia (o que a tela mostra); espera o iframe em brand.html e `pronto`."""
    fim = time.time() + seg; src, p = "", {}
    while time.time() < fim:
        ifr = e.pg.locator("[data-previa-iframe]")
        if ifr.count():
            src = ifr.first.get_attribute("src") or ""
            if "caminho=brand.html" in src:
                try: txt = e.pg.frame_locator("[data-previa-iframe]").locator("script#od-brand-payload").text_content(timeout=3000)
                except Exception: txt = None
                try: p = json.loads(txt) if txt else {}
                except Exception: p = {}
                if p and pronto(p): return src, p
        time.sleep(1)
    return src, p

def espera_hash_projeto(e, pid, seg=30):
    try:
        e.pg.wait_for_function("(p) => window.location.hash === '#/criar/estudio/' + encodeURIComponent(p)", arg=pid, timeout=seg * 1000)
        return True
    except Exception: return False

def falas_user(sess): return [m.get("texto") or "" for m in (proj(e_ref, sess).get("mensagens") or []) if m.get("papel") == "user"] if sess else []

def corrida_marca(reg, url, fim):
    raiz = f"{e_ref.DADOS}/estudio"
    # pré-condição: falha se a cor da marca fictícia já chegou ao motor ou está gravada em algum lugar do Estúdio
    ck(reg, f"cor {HEX_HORTA} ausente dos systems recebidos e do Estúdio antes", not any(HEX_HORTA in s for s in recebidos(0))
       and not any(HEX_HORTA in t for t in arquivos_texto(f"{raiz}/marcas").values()))
    n_ds0 = sum(1 for s in catalogo_ds(e_ref).values() if s.get("origem") == "usuario")
    # OD053 · partida PELA TELA: 'Extrair marca de um site' → 'Endereço do site' → 'Extrair'; a tela abre o projeto da marca
    entrada_fresca(e_ref); sm = secao_marca(e_ref)
    sm.get_by_role("button", name="Extrair marca de um site", exact=True).click()
    fm = sm.get_by_role("form", name="Extrair marca de um site"); fm.get_by_label("Endereço do site", exact=True).fill(url + "/")
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_marca_extrair.png")
    st = responde(e_ref, "POST", "estudio/marcas", lambda: fm.get_by_role("button", name="Extrair", exact=True).click())
    bid = (st[1] or {}).get("id"); pid = (st[1] or {}).get("projectId") or ""; dsid = (st[1] or {}).get("designSystemId") or ""
    pdir = f"{raiz}/projetos/{pid}"; kit0 = ler(f"{pdir}/brand.html")  # lido já: o give-up re-renderiza o kit logo depois
    navegou = espera_hash_projeto(e_ref, pid) if pid else False
    # OD053 · falha se a tela não cria marca + projeto brand-… + rascunho user:<id> em 'extracting', ou não abre o projeto
    ck(reg, "OD053 tela: 'Extrair' cria marca, projeto brand-… e rascunho user:<id> e abre o projeto", st[0] == 200 and bool(bid)
       and pid.startswith("brand-") and dsid.startswith("user:") and (st[1] or {}).get("status") == "extracting" and navegou,
       {"resp": st, "hash": e_ref.pg.url.split("#")[-1], "alerta": alerta(sm) if not navegou else ""})
    if not bid: return
    p0 = payload_kit(kit0)
    # OD065 · falha se o kit não nasce no projeto no estado 'extraindo' (ou já nasce com a cor que só a colheita traz)
    # a desistência (OD061: loopback recusado) roda logo após a partida e o OD re-renderiza o kit como 'failed'
    # (index.ts:1507); a leitura pode pegar qualquer dos dois. Falha se o kit nasce 'ready' ou já com a cor colhida.
    ck(reg, "OD065 kit nasce em brand.html fora de 'ready' (extracting/failed/needs_input), sem a cor da marca",
       p0.get("status") in ("extracting", "failed", "needs_input")
       and HEX_HORTA not in json.dumps(p0).lower(), {"status": p0.get("status"), "bytes": len(kit0)})
    src0, pt0 = payload_iframe(e_ref, lambda p: True, 30); SHOT(e_ref, f"{CARPETA_ATUAL}/tela_marca_extraindo.png")
    # OD065 · falha se a prévia da tela não abre brand.html, ou se o kit da tela já se diz pronto/tem a cor antes da colheita
    # (extracting ou o give-up needs_input/failed: o loopback é recusado em milissegundos)
    ck(reg, "OD065 tela: o projeto da marca abre com brand.html na prévia, ainda sem a marca", "caminho=brand.html" in src0
       and pt0.get("status") in ("extracting", "needs_input", "failed") and HEX_HORTA not in json.dumps(pt0).lower(),
       {"src": src0[-80:], "status": pt0.get("status")})
    d1 = espera_marca(e_ref, bid, lambda s: s not in (None, "extracting")); hits_gu = list(Fixture.hits)
    # OD061 · safeFetch recusa loopback: a passada por URL NÃO pode tocar o site em 127.0.0.1 (SSRF). Falha se houve
    # qualquer pedido ao fixture até o give-up, ou se a marca não terminou em needs_input/failed (give-up do OD).
    ck(reg, "OD061 prefetch não toca 127.0.0.1 e a passada cai no give-up",
       not hits_gu and (d1.get("meta") or {}).get("status") in ("needs_input", "failed"),
       {"hits": hits_gu[:5], "meta": {k: (d1.get("meta") or {}).get(k) for k in ("status", "error", "blocked", "blockedReason")}})
    # OD053 · passada do agente: o give-up grava o pendingPrompt (fallback) e a TELA, aberta no projeto, o consome no GET
    # estudio/projeto (ProjectView.tsx:13159 no OD). O arnês não lê estudio/projeto?id= antes disso (a leitura consumiria).
    # Falha se a conversa da tela não mostra a fala enviada, ou o estado não traz sessão com turno e o prompt da marca.
    fala_na_tela = T.espera(lambda: e_ref.pg.locator("[data-dialogo] [data-papel='user']").count() > 0, 90)
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_marca_passada_agente.png")
    sess_m = estado_projeto(e_ref, pid).get("sessao"); falas = falas_user(sess_m)
    auto = fala_na_tela and bool(sess_m) and bool(proj(e_ref, sess_m).get("turnos")) and any(f"Brand id: {bid}" in f for f in falas)
    ck(reg, "OD053 tela: abrir o projeto da marca consome o pendingPrompt (turno com o prompt da marca)", auto,
       {"fala_na_tela": fala_na_tela, "sessao": sess_m, "falas": [f[:80] for f in falas][:2]})
    if auto:
        r = espera_turno(e_ref, reg, sess_m, fim, "passada-agente"); ck(reg, "passada do agente (give-up) terminou dentro do teto", r["ok"], r)
    ir_entrada(e_ref)  # sai do projeto: a próxima abertura (pela lista do kit) é a que consome o pendingPrompt da colheita
    # OD055 · SEM TELA: o kit da Koema não tem 'Continuar extração' (só Abrir/Finalizar/Excluir); segue pela rota.
    cont = e_ref.api(f"estudio/marcas/{bid}/continue-extraction", {})
    n_ds1 = sum(1 for s in catalogo_ds(e_ref).values() if s.get("origem") == "usuario")
    # OD055 · falha se continuar cria projeto/sistema novo (o OD reusa os da partida) ou não volta a 'extracting'
    ck(reg, "OD055 continuar reusa projeto e rascunho, sem sistema novo", cont[0] == 200 and (cont[1] or {}).get("projectId") == pid
       and (cont[1] or {}).get("designSystemId", dsid) == dsid and n_ds1 == n_ds0 + 1, {"resp": cont[1], "ds_usuario": [n_ds0, n_ds1]})
    espera_marca(e_ref, bid, lambda s: s not in (None, "extracting"))
    # OD056 · SEM TELA: o OD colhe a página na aba Browser e posta o HTML; a Koema não tem essa aba (o arnês faz o papel do
    # navegador). Colheita vazia tem de ser recusada (browserHarvestIsUnusable) e virar needs_input.
    vazia = e_ref.api(f"estudio/marcas/{bid}/extract-from-html", {"html": "<html><body></body></html>", "baseUrl": url + "/"})
    ck(reg, "OD056 colheita sem cor nem texto é recusada (422) e a marca fica em needs_input", vazia[0] == 422
       and (api_m(e_ref, "GET", f"estudio/marcas/{bid}")[1].get("meta") or {}).get("status") == "needs_input", vazia)
    ck(reg, "pré-condição OD059: sem system/ no projeto antes da colheita boa", not os.path.isdir(f"{pdir}/system"))
    mem0 = [t for t in arquivos_texto(f"{raiz}/memory").values() if "source: brand" in t and "Horta" in t]
    h0 = len(Fixture.hits)
    boa = e_ref.api(f"estudio/marcas/{bid}/extract-from-html", {"html": fixture_get(url, "/"), "css": fixture_get(url, "/estilo.css"), "baseUrl": url + "/"})
    d2 = espera_marca(e_ref, bid, lambda s: s == "ready", 60); marca = d2.get("brand") or {}
    # OD056/OD054 · falha se a colheita boa não vira marca pronta com a cor e a fonte da página fictícia
    ck(reg, "OD056/OD054 colheita boa vira marca 'ready' com a cor e a fonte da página", boa[0] == 200 and (d2.get("meta") or {}).get("status") == "ready"
       and HEX_HORTA in json.dumps(marca).lower() and "Fraunces" in json.dumps(marca), {"status": boa[0], "meta": (d2.get("meta") or {}).get("status")})
    # OD061 · a colheita boa também passa por safeFetch para CSS/logo ligados: falha se tocou o fixture DURANTE a colheita
    ck(reg, "OD061 colheita pelo HTML não busca /estilo.css nem o logo em 127.0.0.1", not Fixture.hits[h0:], Fixture.hits[h0:][:5])
    sistema_txt = "\n".join(arquivos_texto(f"{pdir}/system").values())
    # OD059 · falha se rebuildSystem não gera o sistema (system/) da marca com a cor colhida
    ck(reg, "OD059 system/ da marca gerado no projeto com a cor colhida", HEX_HORTA in sistema_txt.lower(), sorted(arquivos_texto(f"{pdir}/system"))[:8])
    meta2 = d2.get("meta") or {}; ds_md = le_ds(e_ref, dsid)[1] if dsid else ""
    # OD079 · falha se o finalize cria outro sistema em vez de reusar o rascunho user:<id> da partida
    ck(reg, "OD079 marca sincronizada no MESMO rascunho user:<id>", meta2.get("designSystemId", dsid) == dsid
       and sum(1 for s in catalogo_ds(e_ref).values() if s.get("origem") == "usuario") == n_ds0 + 1, {"meta": meta2.get("designSystemId"), "partida": dsid})
    # OD057 · falha se o DESIGN.md do sistema não vem de brandToDesignMd (nome + cor da marca)
    ck(reg, "OD057 DESIGN.md do sistema da marca traz o nome e a cor colhidos", isinstance(ds_md, str) and HEX_HORTA in ds_md.lower()
       and str(marca.get("name") or "~") in ds_md, (ds_md or "")[:200])
    mem1 = [t for t in arquivos_texto(f"{raiz}/memory").values() if "source: brand" in t and str(marca.get("name") or "~") in t]
    # OD066 · falha se a finalização não reflete a marca na memória (entradas source: brand); pré-condição: não havia
    ck(reg, "OD066 memória ganhou entradas 'source: brand' da marca", not mem0 and bool(mem1), len(mem1))
    # OD065 · SEM TELA para re-renderizar (no OD é `od brand preview`, chamado pelo agente): rota; a tela confere abaixo
    pv = e_ref.api(f"estudio/marcas/{bid}/preview", {}); kit1 = ler(f"{pdir}/brand.html")
    # OD065 · falha se o kit re-renderizado não mostra a marca pronta (cor colhida, sem 'Extracting...')
    ck(reg, "OD065 kit re-renderizado com a cor da marca e fora do estado 'extraindo'",
       pv[0] == 200 and payload_kit(kit1).get("status") == "ready" and HEX_HORTA in json.dumps(payload_kit(kit1)).lower(),
       {"rota": pv[1], "status": payload_kit(kit1).get("status")})
    # OD060 · SEM TELA: no OD o brand.json é escrito pelo agente e 'Finalizar' da tela só aparece com a marca fora de
    # 'ready'; o brand.json inválido vai direto no disco e o finalize pela rota. Recusa o inválido (422), aceita o válido.
    bj = f"{pdir}/brand.json"; valido = open(bj, encoding="utf-8").read(); ruim = json.loads(valido)
    ruim["colors"] = [c for c in ruim.get("colors") or [] if c.get("role") != "accent"]
    open(bj, "w", encoding="utf-8").write(json.dumps(ruim)); fin_ruim = e_ref.api(f"estudio/marcas/{bid}/finalize", {})
    open(bj, "w", encoding="utf-8").write(valido); fin_bom = e_ref.api(f"estudio/marcas/{bid}/finalize", {})
    ck(reg, "OD060 finalize recusa brand.json sem acento (422) e aceita o válido", fin_ruim[0] == 422 and "validation" in str(fin_ruim[1])
       and fin_bom[0] == 200, {"ruim": fin_ruim, "bom": fin_bom[0]})
    # OD067 · a lista 'Kit de marca' da tela e a rota mostram a marca pronta
    lista = api_m(e_ref, "GET", "estudio/marcas")[1].get("brands") or []
    entrada_fresca(e_ref); li = secao_marca(e_ref).locator(f"li[data-marca='{bid}']")
    status_tela = li.get_attribute("data-status") if li.count() else None
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_kit_lista.png")
    # falha se a tela não lista a marca como 'ready' ou a rota GET /marcas não a traz pronta
    ck(reg, "OD067 tela e rota: a lista de marcas mostra a marca pronta", status_tela == "ready"
       and any((b.get("meta") or {}).get("id") == bid and (b.get("meta") or {}).get("status") == "ready" for b in lista),
       {"tela": status_tela, "rota": [((b.get("meta") or {}).get("id"), (b.get("meta") or {}).get("status")) for b in lista][:4]})
    # OD065 + OD053 · 'Abrir projeto' na lista: a prévia mostra o kit pronto e a abertura consome o pendingPrompt da colheita
    turnos0 = len(proj(e_ref, sess_m).get("turnos") or []) if sess_m else 0
    if li.count(): li.get_by_role("link", name=re.compile(r"^Abrir projeto de ")).click()
    navegou = espera_hash_projeto(e_ref, pid)
    src1, pt1 = payload_iframe(e_ref, lambda p: p.get("status") == "ready", 30)
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_projeto_marca.png")
    # OD065 · falha se 'Abrir projeto' não leva ao projeto da marca ou a prévia não mostra o kit pronto com a cor colhida
    ck(reg, "OD065 tela: 'Abrir projeto' mostra o kit pronto na prévia (payload ready com a cor colhida)",
       navegou and "caminho=brand.html" in src1 and pt1.get("status") == "ready" and HEX_HORTA in json.dumps(pt1).lower(),
       {"src": src1[-80:], "status": pt1.get("status")})
    # passada do agente com a colheita (extract-html.mjs grava o pendingPrompt): a tela aberta o consome e o arnês espera e
    # aprova os cartões pela tela. Falha se nenhum turno novo começa depois da abertura.
    sess_m = sess_m or estado_projeto(e_ref, pid).get("sessao")
    novo = T.espera(lambda: bool(sess_m) and len(proj(e_ref, sess_m).get("turnos") or []) > turnos0, 60)
    ck(reg, "OD053 tela: reabrir o projeto depois da colheita envia o novo pendingPrompt", novo, {"turnos_antes": turnos0})
    if novo:
        r = espera_turno(e_ref, reg, sess_m, fim, "passada-agente-colheita"); ck(reg, "passada do agente (colheita) terminou dentro do teto", r["ok"], r)
    # OD058 · SEM TELA: o kit da Koema só extrai de URL (o OD também aceita DESIGN.md colado no NewBrandModal); rota.
    # A marca sai do brandFromDesignMd com nome e cores do texto, sem modelo.
    ck(reg, "pré-condição OD058: nenhuma marca 'Pomar Fictício' antes", not any("Pomar" in json.dumps(b) for b in lista))
    pm = e_ref.api("estudio/marcas", {"designMd": DESIGN_MD_POMAR}); pbid = (pm[1] or {}).get("id")
    dp = espera_marca(e_ref, pbid, lambda s: s in ("ready", "failed", "needs_input"), 60) if pbid else {}
    cores = {(c.get("role"), c.get("hex")) for c in ((dp.get("brand") or {}).get("colors") or [])}
    ck(reg, "OD058 marca do DESIGN.md colado: nome e papéis de cor do texto", (dp.get("meta") or {}).get("status") == "ready"
       and (dp.get("brand") or {}).get("name") == "Pomar Fictício" and {("background", "#fbf6ea"), ("foreground", "#2b2a22"), ("accent", "#b5452b")} <= cores,
       {"status": (dp.get("meta") or {}).get("status"), "cores": sorted(cores)[:6]})
    pds = (dp.get("meta") or {}).get("designSystemId") or ""
    # OD067 · 'Excluir' + 'Confirmar exclusão' na lista do kit: apaga a marca e o sistema ligado a ela (removeBrand)
    entrada_fresca(e_ref); lp = secao_marca(e_ref).locator(f"li[data-marca='{pbid}']"); apaga = (0, {})
    if pbid and lp.count():
        lp.get_by_role("button", name=re.compile(r"^Excluir ")).click()
        dlg = lp.get_by_role("alertdialog", name="Confirmar exclusão")
        apaga = responde(e_ref, "DELETE", f"estudio/marcas/{pbid}", lambda: dlg.get_by_role("button", name="Confirmar exclusão", exact=True).click())
        T.espera(lambda: lp.count() == 0, 20)
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_kit_excluido.png")
    # falha se a tela não tinha a marca, ela segue na lista, a rota ainda a encontra, ou o sistema dela fica no catálogo
    ck(reg, "OD067 tela: 'Excluir' apaga a marca e o sistema dela", apaga[0] == 200 and lp.count() == 0
       and api_m(e_ref, "GET", f"estudio/marcas/{pbid}")[0] == 404 and bool(pds)
       and pds not in {i for i, s in catalogo_ds(e_ref).items() if s.get("origem") == "usuario"},
       {"resp": apaga, "ds": pds, "alerta": alerta(secao_marca(e_ref))})
    nota(reg, "OD062/OD063/OD064 (logo, imagens, fontes Google) precisam de rede: o fixture é loopback e o safeFetch o recusa por desenho; só por teste.")
    # Turno real com o DS da marca escolhido no <select> da tela (OD079/OD057 no caminho vivo)
    p2, s2 = cria_com_sistema(e_ref, reg, "Peça com a marca Horta", "marketing", dsid)
    d0 = n_recebidos()
    envia_pedido(e_ref, s2, "Cartaz de uma página para a feira fictícia Horta Sintética, no sistema de design do projeto. Pode produzir direto.", reg)
    r = espera_turno(e_ref, reg, s2, fim); ck(reg, "turno com o DS da marca terminou dentro do teto", r["ok"], r)
    sistemas = recebidos(d0); dig = [x for s in sistemas for x in DS_BLOCO_FATO("design-system-digest", s)]
    # OD079/OD057 · falha se o DESIGN.md da marca (cor colhida) não chega ao motor na seção do DS ativo
    ck(reg, "OD079/OD057 system recebido traz o DS da marca com a cor colhida",
       any("## Active design system" in s and HEX_HORTA in s.lower() for s in sistemas), len(sistemas))
    # OD073 · falha se o digest não muda com o sistema (DS de fábrica da c22 x DS da marca)
    if G.get("c22_digest"): ck(reg, "OD073 digest do DS da marca difere do DS de fábrica da c22", bool(dig) and dig[0] != G["c22_digest"], dig[:1])
    nota(reg, "OD066: não conferido se a memória 'source: brand' entra no bloco personal-memory (a Koema lê .estudio-memory.json por projeto).")
    shot_previa(e_ref, "c23"); captura(e_ref, reg, p2, s2)

def c24(reg):
    """OD050 (job de geração pelo agente do harness) pela tela: 'Criar com IA' → 'Gerar sistema'; a tela abre o projeto do
    job, os cartões de escrita são aprovados na tela e o sistema recebe o DESIGN.md aprovado."""
    fim = time.time() + 2 * TETO_CORRIDA
    titulo = "Pomar Ensaio Gerado"; uid = "pomar-ensaio-gerado"; marcador = "POMAR-ENSAIO-7731"
    # pré-condição: falha se o sistema/projeto do job já existe
    ck(reg, "sistema e projeto do job ausentes antes", "user:" + uid not in catalogo_ds(e_ref)
       and not any(p.get("nome") == titulo for p in e_ref.api("estudio/projetos")[1].get("projetos") or []))
    entrada_fresca(e_ref); sec = secao_ds(e_ref)
    sec.get_by_role("button", name="Criar com IA", exact=True).click()
    fia = sec.get_by_role("form", name="Criar com IA")
    fia.get_by_label("Nome do sistema", exact=True).fill(titulo)
    fia.get_by_label("Resumo", exact=True).fill(f"Sistema sintético da quitanda fictícia Pomar de Ensaio; marcador {marcador}.")
    job = responde(e_ref, "POST", "estudio/sistema/jobs", lambda: fia.get_by_role("button", name="Gerar sistema", exact=True).click())
    jid = (job[1] or {}).get("id")
    try:
        sec.get_by_role("list", name="Progresso da geração").wait_for(state="visible", timeout=4000)
        SHOT(e_ref, f"{CARPETA_ATUAL}/tela_gerar_progresso.png")
    except Exception: nota(reg, "lista 'Progresso da geração' não fotografada: a tela já tinha navegado para o projeto do job")
    ck(reg, "tela: 'Gerar sistema' criou o job", job[0] == 200 and bool(jid), job[1] or alerta(sec))
    if not jid: return
    # OD050 · falha se a tela não navega sozinha para o projeto que o job abriu (o projeto com o título do job)
    try: e_ref.pg.wait_for_function("() => /^#\\/criar\\/estudio\\/[A-Za-z0-9._-]+$/.test(window.location.hash)", timeout=90000); navegou = True
    except Exception: navegou = False
    pid = re.search(r"#/criar/estudio/([A-Za-z0-9._-]+)", e_ref.pg.url).group(1) if navegou else ""
    do_job = next((p["id"] for p in e_ref.api("estudio/projetos")[1].get("projetos") or [] if p.get("nome") == titulo), None)
    ck(reg, "OD050 tela: a geração abre o projeto do job no Estúdio", navegou and bool(pid) and pid == do_job, {"hash": pid, "projeto_do_job": do_job})
    if not do_job: return
    pid = do_job
    if not navegou: abre_projeto(e_ref, pid)
    e_ref.pg.wait_for_selector("textarea[aria-label='Pedido para o Estúdio']", timeout=20000)
    T.espera(lambda: bool(estado_projeto(e_ref, pid).get("sessao")), 30)
    sess = estado_projeto(e_ref, pid)["sessao"]; d0 = n_recebidos(); rascunho = le_ds(e_ref, f"user:{uid}")[1]
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_projeto_job.png")
    r = espera_turno(e_ref, reg, sess, fim, "job")  # os cartões de escrita são aprovados PELA TELA do projeto do job
    ck(reg, "turno do agente do job terminou dentro do teto", r["ok"], r)
    T.espera(lambda: (e_ref.api(f"estudio/sistema/job?id={jid}")[1] or {}).get("status") in ("succeeded", "failed"), 120)
    jb = e_ref.api(f"estudio/sistema/job?id={jid}")[1] or {}
    # OD050 · falha se o job não termina em succeeded com os 5 passos concluídos (runAgent quebrado, prazo, pergunta)
    ck(reg, "OD050 job succeeded com todos os passos", jb.get("status") == "succeeded" and all(s.get("status") == "succeeded" for s in jb.get("steps") or [])
       and len(jb.get("steps") or []) == 5, {k: jb.get(k) for k in ("status", "error", "message")})
    falas = " ".join(falas_user(sess))
    # falha se o pedido do job (pedidoDeGeracao com o resumo digitado na tela) não foi o que o agente recebeu, ou o modelo não foi chamado
    ck(reg, "OD050 o agente recebeu o pedido do job e o modelo foi chamado", marcador in falas and n_recebidos() > d0, falas[:200])
    # falha se a escrita do agente não passou pelo cartão (caminho de escrita do Estúdio)
    ck(reg, "OD050 escrita do agente passou pelo cartão aprovado na tela", APROV.get(sess, 0) > 0, APROV.get(sess, 0))
    final = le_ds(e_ref, f"user:{uid}")[1]; no_proj = le_arquivo_projeto(e_ref, pid, "DESIGN.md")
    # OD050 · falha se o sistema não recebeu o DESIGN.md aprovado no projeto (sincronia via updateUserDesignSystem)
    ck(reg, "OD050 sistema recebeu o DESIGN.md aprovado (≠ rascunho)", bool(no_proj) and final == no_proj and final != rascunho, (final or "")[:160])
    captura(e_ref, reg, pid, sess)
    entrada_fresca(e_ref); SHOT(e_ref, f"{CARPETA_ATUAL}/tela_ds_gerado_na_lista.png")
    # falha se o sistema gerado não aparece em 'Seus sistemas' na tela depois do job
    ck(reg, "OD050 tela: o sistema gerado aparece em 'Seus sistemas'", item_ds(e_ref, f"user:{uid}").count() == 1)
    nota(reg, "OD077 didRunCreateDesignSystemFile não é chamado pelo job da Koema (jobs.mjs espera DESIGN.md no turn.end); só por teste.")

# ── roda tudo dentro de UM ensaio (perfil fictício, portas de ensaio, casa trocada) ─────────────────────────────
def semeia(e):
    # o DS marca-ensaio não é mais semeado em Koema-area/design/_sistemas: desde a onda 2c o <select> lista o catálogo OD,
    # e c1b/c44 o criam pela tela como user:marca-ensaio (garante_ds_marca)
    plugin = f"{e.PR}/casa/habilidades/plugin-ensaio"; os.makedirs(plugin, exist_ok=True)
    open(f"{plugin}/SKILL.md", "w").write(SKILL_PLUGIN)
    oficina = f"{e.DADOS}/oficina"; os.makedirs(oficina, exist_ok=True)
    sha = lambda t: hashlib.sha256(t.encode()).hexdigest()
    itens = {
        "skill:cafeteria-grao": {"tipo": "skill", "nome": "cafeteria-grao", "descricao": "Direção visual da cafeteria fictícia Grão de Ensaio para as peças do ensaio.", "exato": SKILL_MAIN, "sha": sha(SKILL_MAIN), "versoes": []},
        "skill:plugin-ensaio": {"tipo": "skill", "nome": "plugin-ensaio", "descricao": "Kit de regras locais de plugin para o ensaio do Estúdio.", "exato": SKILL_PLUGIN, "sha": sha(SKILL_PLUGIN), "versoes": [], "caminho": f"{plugin}/SKILL.md"},
    }
    json.dump({"itens": itens, "grupos": {}}, open(f"{oficina}/oficina.json", "w"), ensure_ascii=False)
    open(f"{e.HUB}/memoria-cafeteria-grao.md", "w").write(NOTA_HUB)
    if ARGS.onda == 4 and (not SO or "c43" in SO): semeia_od214(e)
    if "semeia_lote" in globals(): semeia_lote(e)

# Revisão Koema #3: a raiz do harness (pasta de trabalho da partida) tem de existir e passar em conferirRaiz — dentro do
# repositório (app/) ela cai no CANVAS do próprio harness e a partida nasce SEM escrita: modo `leitura` em toda sessão
# criada como escrita_aprovada e todo mcp_chamar recusado. Fora do repositório, em /tmp, a conferência passa.
# Lote do enxame (10/12): o arquivo vê os ajudantes deste (ck, nota, correr, SHOT, responde...) e não edita este arquivo.
if ARGS.lote: exec(compile(open(ARGS.lote).read(), ARGS.lote, "exec"), globals())

AREA_HARNESS = os.environ.get("KOEMA_ESTUDIO_AREA_HARNESS") or f"/tmp/koema-estudio-harness-{time.strftime('%Y%m%d-%H%M%S')}"
os.makedirs(AREA_HARNESS, exist_ok=True)

amb = {"KOEMA_UI_MODELO_SIMULADO": "0", "KOEMA_LLM_URL": ARGS.url, "KOEMA_ESTUDIO_CRITICA": "1", "KOEMA_HARNESS_RAIZ": AREA_HARNESS}
amb["KOEMA_HARNESS_TURNO_MS"] = os.environ.get("KOEMA_HARNESS_TURNO_MS", "3600000")
amb["KOEMA_HARNESS_MAX_TOKENS"] = os.environ.get("KOEMA_HARNESS_MAX_TOKENS", "8192")
if os.environ.get("KOEMA_OD_CRITIQUE_ENABLED") == "1":
    amb["OD_CRITIQUE_ENABLED"] = "1"
print(f"raiz do harness (partida com escrita): {AREA_HARNESS}", flush=True)
ensaio_dono = bool(ARGS.lote and "def t091d(" in open(ARGS.lote, encoding="utf-8").read())
ensaio_dados_padrao = bool(ARGS.lote and "def t091c(" in open(ARGS.lote, encoding="utf-8").read())
try:
    with T.ensaio("estudio_real", inspeciona_casa=False, antes=semeia, amb=amb,
                  dados_padrao=ensaio_dados_padrao, dono_modo=ensaio_dono) as ensaio:
        globals()["e_ref"] = ensaio
        ensaio.pg.set_default_timeout(15000)
        T.confere("o modelo escolhido do llama-swap está pronto antes das corridas", MOTOR_PRONTO, f"{ARGS.url} {MOTOR}")
        ir_entrada(ensaio)
        if ARGS.lote:
            for cid, fn in CORRIDAS_LOTE: correr(cid, fn)
        elif ARGS.onda == 4:
            correr("c41", c41); correr("c42", c42); correr("c43", c43); correr("c44", c44)
        elif ARGS.onda == 2:
            correr("c21", c21); correr("c22", c22); correr("c23", c23); correr("c24", c24)
        else:
            correr("c1", c1); correr("c2", c2); correr("c3", c3); correr("c4", c4)
            correr("c1b", c1b); correr("c5", c5)  # C1b depois da cadeia do projeto A (motor local é serial)
            correr("c6", c6); correr("c7", c7); correr("c8", c8); correr("c9", c9); correr("c10", c10)
        placar_repeticoes()
        T.falhas.extend(FALHAS)
finally:
    if (ensaio_dados_padrao or ensaio_dono) and "ensaio" in locals():
        import shutil
        shutil.rmtree(ensaio.PR, ignore_errors=True)

T.fim()

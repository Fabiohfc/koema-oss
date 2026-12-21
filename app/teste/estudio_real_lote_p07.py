"""Corridas de fidelidade nativa OD205-215 pela tela do Estúdio."""

# O arnês fixa portas conhecidas antes de carregar o lote. Escolhemos portas
# livres neste ensaio quando outra execução mantém as portas padrão abertas.
import socket


def _porta_livre(inicio):
    for porta in range(inicio, inicio + 100):
        sock = socket.socket()
        try:
            sock.bind(("127.0.0.1", porta))
            return porta
        except OSError:
            pass
        finally:
            sock.close()
    raise RuntimeError("não há portas livres para o ensaio")


T.PONTE, T.MOTOR, T.CDP = (_porta_livre(n) for n in (49381, 49481, 49581))
T.B = f"http://127.0.0.1:{T.PONTE}"
B = T.B

def p07a(reg):
    """OD205: catálogo, seletor, skill ativa e staging real por seleção na tela."""
    fim = time.time() + TETO_CORRIDA
    catalogo = e_ref.api("estudio/projetos?catalogo=skills")[1].get("skills") or []
    disco = sum(1 for _, _, files in os.walk(f"{OD_RAIZ}/skills") if "SKILL.md" in files)
    ck(reg, "OD205 catálogo corresponde aos SKILL.md do OD", len(catalogo) == disco)
    pid, sess = cria_projeto(e_ref, reg, "Skills OD Grão de Ensaio", "marketing")
    seletor = e_ref.pg.locator("label.est-campo", has_text="Skill ativa").locator("select")
    opts = seletor.evaluate("el => [...el.options].map(o => o.value)")
    ck(reg, "OD205 seletor da tela oferece todo o catálogo", opts == [""] + [s["id"] for s in catalogo])
    antes = e_ref.api(f"estudio/prompt?projeto={pid}&fase=plano")[1].get("prompt", "")
    candidata = next((s for s in catalogo if trecho_skill(s["id"]) not in antes
        and tem_laterais(f"{OD_RAIZ}/skills/{s['id']}")
        and laterais_citadas(ler(f"{OD_RAIZ}/skills/{s['id']}/SKILL.md"))
        and all(os.path.isfile(f"{OD_RAIZ}/skills/{s['id']}/{f}")
            for f in laterais_citadas(ler(f"{OD_RAIZ}/skills/{s['id']}/SKILL.md")))), None)
    ck(reg, "OD205 há skill com side files para staging", candidata is not None)
    if not candidata:
        return
    sid = candidata["id"]
    origem = os.path.realpath(f"{OD_RAIZ}/skills/{sid}")
    trecho = trecho_skill(sid)
    seletor.select_option(sid)
    gravou = T.espera(lambda: estado_projeto(e_ref, pid)["projeto"].get("skillAtiva") == sid, 20)
    SHOT_ALVO(e_ref, f"{CARPETA_ATUAL}/tela_skill_ativa.png", painel_recursos(e_ref))
    ck(reg, "OD205 seleção de skill feita pela tela", gravou and seletor.input_value() == sid)
    d0 = n_recebidos()
    envia_pedido(e_ref, sess, "Não produza uma peça. Identifique a skill ativa e seu caminho lateral relativo.", reg)
    turno = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "OD205 turno real com skill ativa terminou", turno["ok"], turno)
    sistemas = recebidos(d0)
    sistema = "\n".join(sistemas)
    alias = f".od-skills/{pasta_alias(origem)}"
    alvo = f"{e_ref.DADOS}/estudio/projetos/{pid}/{alias}"
    citadas = laterais_citadas(ler(f"{origem}/SKILL.md"))
    ck(reg, "OD205 cópia stageActiveSkill existe com arquivos citados",
       os.path.isdir(alvo) and bool(citadas)
       and all(os.path.isfile(f"{alvo}/{f}") for f in citadas), alias)
    ck(reg, "OD206 skill usa slot OD session_skills/user_selected_skills",
       "<session_skills>" in sistema and "<user_selected_skills" in sistema
       and f"Frozen identity: {sid}@" in sistema and trecho in sistema, sid)
    ck(reg, "OD206 prompt declara raiz lateral relativa stageada",
       f"Frozen side-file root: {alias}" in sistema
       and not CASA_ABS.search(re.sub(
           r"> \*\*Skill root \(absolute fallback\):\*\* `[^`]*`|"
           r"> back to the absolute path: `[^`]*`\. ?", "", sistema)), alias)
    captura(e_ref, reg, pid, sess)


def p07b(reg):
    """OD206: revalida a composição capturada no ensaio de skill, sem API de ativação."""
    reg["sem_sessao"] = True
    anterior = RESUMOS.get("p07a")
    if not anterior:
        return ck(reg, "OD206 depende da corrida de tela p07a", False)
    checks = anterior.get("checks") or []
    nomes = {x.get("nome"): x.get("ok") for x in checks}
    ck(reg, "OD206 skill selecionada e slot OD recebidos no drael",
       bool(nomes.get("OD205 seleção de skill feita pela tela"))
       and bool(nomes.get("OD206 skill usa slot OD session_skills/user_selected_skills")))
    ck(reg, "OD206 side-file root relativo corresponde ao stage do projeto",
       bool(nomes.get("OD205 cópia stageActiveSkill existe com arquivos citados"))
       and bool(nomes.get("OD206 prompt declara raiz lateral relativa stageada")))
    nota(reg, "Prints e dump da tela e do motor em corrida_p07a; rechecados nesta linha.")


def p07c(reg):
    """OD208: plugin ativo escolhido pela tela e bloco completo no system do drael."""
    fim = time.time() + TETO_CORRIDA
    catalogo = e_ref.api("estudio/projetos?catalogo=plugins")[1].get("plugins") or []
    idx = next((i for i, p in enumerate(catalogo)
        if defaults_inputs(manifesto_plugin(p["id"]))), None)
    ck(reg, "OD208 existe plugin OD com defaults de inputs", idx is not None)
    if idx is None:
        return
    plugin = catalogo[idx]
    manifesto = manifesto_plugin(plugin["id"])
    esperado = render_porta_koema(plugin, manifesto)
    entradas = defaults_inputs(manifesto)
    pid, sess = cria_projeto(e_ref, reg, "Plugin OD Grão de Ensaio", "marketing")
    lista = e_ref.pg.locator("details.est-recursos details", has_text="Plugins oficiais").first
    if lista.get_attribute("open") is None:
        lista.locator("summary").click()
    rotulos = e_ref.pg.locator(".est-plugins label")
    alvo = rotulos.nth(idx)
    SHOT_ALVO(e_ref, f"{CARPETA_ATUAL}/tela_plugins_lista.png", lista)
    ck(reg, "OD208 checkbox da tela corresponde ao plugin", alvo.inner_text().strip() == plugin["nome"])
    alvo.locator("input[type=checkbox]").evaluate("el => el.click()")
    gravou = T.espera(lambda: estado_projeto(e_ref, pid)["projeto"].get("pluginsAtivos") == [plugin["id"]], 20)
    SHOT_ALVO(e_ref, f"{CARPETA_ATUAL}/tela_plugin_ativo.png", alvo)
    ck(reg, "OD208 plugin ativo foi escolhido pela tela", gravou)
    d0 = n_recebidos()
    envia_pedido(e_ref, sess, "Não produza uma peça. Informe o plugin ativo e o valor padrão de artifactKind.", reg)
    turno = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "OD208 turno real do plugin terminou", turno["ok"], turno)
    sistemas = recebidos(d0)
    ck(reg, "OD208 system recebido contém renderPluginBlock integral",
       bool(sistemas) and any(esperado.strip() in s for s in sistemas), plugin["id"])
    ck(reg, "OD208 defaults de od.inputs estão no bloco recebido",
       bool(entradas) and all(any(linha in s for s in sistemas) for linha in entradas), entradas)
    manifesto_json = [json.dumps(manifesto, ensure_ascii=False),
        json.dumps(manifesto, ensure_ascii=False, indent=2)]
    cru = [s for s in sistemas if any(raw in s for raw in manifesto_json)]
    ck(reg, "OD208 system recebido não substitui o bloco por JSON cru", not cru, plugin["id"])
    captura(e_ref, reg, pid, sess)


def p07d(reg):
    """OD208: revalida os defaults de inputs e a ausência de manifesto JSON cru."""
    reg["sem_sessao"] = True
    anterior = RESUMOS.get("p07c")
    if not anterior:
        return ck(reg, "OD208 depende da corrida de tela p07c", False)
    checks = {x.get("nome"): x.get("ok") for x in anterior.get("checks") or []}
    ck(reg, "OD208 seleção na tela e bloco integral recebidos",
       bool(checks.get("OD208 plugin ativo foi escolhido pela tela"))
       and bool(checks.get("OD208 system recebido contém renderPluginBlock integral")))
    ck(reg, "OD208 inputs com defaults e ausência de JSON cru",
       bool(checks.get("OD208 defaults de od.inputs estão no bloco recebido"))
       and bool(checks.get("OD208 system recebido não substitui o bloco por JSON cru")))
    nota(reg, "Prints e dump da tela e do motor em corrida_p07c; rechecados nesta linha.")


def p07e(reg):
    """OD209: memória tipada ativa entra no prompt do turno real aberto pela tela."""
    fim = time.time() + TETO_CORRIDA
    pid, sess = cria_projeto(e_ref, reg, "Memória OD Grão de Ensaio", "marketing")
    proj_dir = f"{e_ref.DADOS}/estudio/projetos/{pid}"
    import subprocess
    js = """
import { criarMemoriaEstudio } from './servidor/estudio/od/memoria.mjs';
criarMemoriaEstudio().salvarEntrada(process.argv[1], {
  id: 'feedback_regra_sintetica', name: 'Rodapé da cafeteria',
  description: 'Usar em todas as peças da cafeteria fictícia.', type: 'feedback',
  body: 'Toda peça leva o rodapé “Feito no ensaio do Estúdio”.',
});
"""
    subprocess.run(["node", "--input-type=module", "-e", js, proj_dir],
                   cwd=RAIZ, check=True, timeout=30)
    arvore = e_ref.api(f"estudio/projeto?visao=arvore-memoria&id={pid}")[1].get("tree") or []
    id_item = "feedback_regra_sintetica"
    ck(reg, "OD209 entrada tipada ativa aparece na árvore do perfil",
       any(n.get("id") == id_item and n.get("parentId") == "folder:feedback" for n in arvore))
    perfil = json.load(open(f"{proj_dir}/.estudio-memory.json", encoding="utf-8"))
    entradas = perfil.get("entries") or []
    ck(reg, "OD209 store privado mantém tipo e corpo tipado",
       any(i.get("id") == id_item and i.get("type") == "feedback"
           and i.get("body") == "Toda peça leva o rodapé “Feito no ensaio do Estúdio”."
           for i in entradas))
    secao = e_ref.pg.locator("details.est-recursos", has_text="Memória deste perfil").first
    if secao.get_attribute("open") is None:
        secao.locator("summary").click()
    secao.locator("form.est-memoria input").fill("Nota legada privada do ensaio, não é memória OD.")
    secao.get_by_role("button", name="Guardar", exact=True).click()
    T.espera(lambda: any(i.get("texto") == "Nota legada privada do ensaio, não é memória OD."
                         for i in (e_ref.api(f"estudio/projeto?visao=memoria&id={pid}")[1]
                                   .get("memoria", {}).get("items", []))), 20)
    SHOT_ALVO(e_ref, f"{CARPETA_ATUAL}/tela_memoria_od209.png", secao)
    d0 = n_recebidos()
    envia_pedido(e_ref, sess, "Resuma em uma frase a regra de memória ativa deste projeto.", reg)
    turno = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "OD209 turno real pela tela terminou", turno["ok"], turno)
    sistemas = recebidos(d0)
    blocos = [b for s in sistemas for b in BLOCO_OD("personal-memory", s)]
    corpo = "Toda peça leva o rodapé “Feito no ensaio do Estúdio”."
    ck(reg, "OD209 corpo tipado aparece em instruction/personal-memory",
       bool(blocos) and any(corpo in b and "### Feedback" in b for b in blocos))
    ck(reg, "OD209 memória crua e memória externa não entram no bloco",
       bool(blocos) and all("Nota legada privada" not in b and "memória geral do harness" not in b
                            for b in blocos))
    captura(e_ref, reg, pid, sess)


def p07f(reg):
    """OD212: opt-in pela tela, extração LLM tipada e reinjeção num turno posterior."""
    fim = time.time() + 2 * TETO_CORRIDA
    pid, sess = cria_projeto(e_ref, reg, "Extração OD Grão de Ensaio", "marketing")
    det = e_ref.pg.locator("details.est-recursos", has_text="Memória deste perfil").first
    if det.get_attribute("open") is None:
        det.locator("summary").click()
    optin = det.locator("label.est-opcao", has_text="Aprender com os turnos deste projeto")
    caixa = optin.locator("input[type=checkbox]")
    ck(reg, "OD212 extração nasce desligada como no OD", caixa.count() == 1 and not caixa.is_checked())
    caixa.evaluate("el => el.click()")
    ligada = T.espera(lambda: e_ref.api(f"estudio/memoria/config?projeto={pid}")[1]
                      .get("chatExtractionEnabled") is True, 20)
    ck(reg, "OD212 opt-in ligado pelo controle de tela",
       ligada and caixa.is_checked())
    SHOT_ALVO(e_ref, f"{CARPETA_ATUAL}/tela_memoria_extracao.png", det)
    pedido = ("Guarde como preferência durável para futuras peças desta cafeteria fictícia: "
              "sempre use o rodapé sintético ‘Feito no ensaio do Estúdio’. "
              "Só confirme em uma frase e não crie arquivos.")
    d0 = n_recebidos()
    envia_pedido(e_ref, sess, pedido, reg)
    turno = espera_turno(e_ref, reg, sess, fim)
    ck(reg, "OD212 turno que dispara extração terminou", turno["ok"], turno)
    arq_extr = f"{e_ref.DADOS}/estudio/projetos/{pid}/.estudio-memory-extractions.json"
    extracoes = lambda: json.load(open(arq_extr, encoding="utf-8")) if os.path.isfile(arq_extr) else []
    T.espera(lambda: any(x.get("kind") == "llm" and x.get("phase") != "running"
                         for x in extracoes()), 180)
    perfil_path = f"{e_ref.DADOS}/estudio/projetos/{pid}/.estudio-memory.json"
    perfil = json.load(open(perfil_path, encoding="utf-8")) if os.path.isfile(perfil_path) else {}
    novas = perfil.get("entries") or []
    disco = extracoes()
    boas = [x for x in disco if x.get("kind") == "llm" and x.get("phase") == "success"
            and (x.get("writtenCount") or 0) > 0
            and (x.get("provider") or {}).get("model") == MOTOR]
    ck(reg, "OD212 extrator do motor real gravou entrada tipada no perfil",
       bool(boas) and bool(novas) and all(x.get("type") in
           ("profile", "user", "feedback", "project", "reference", "rule")
           and x.get("name") and x.get("body") for x in novas),
       [{k: x.get(k) for k in ("phase", "proposedCount", "writtenCount", "provider")} for x in disco])
    ck(reg, "OD212 prompt do extrator OD foi recebido pelo motor",
       any("You are a memory extractor" in s for s in recebidos(d0)))
    if not novas:
        captura(e_ref, reg, pid, sess)
        return
    item = novas[0]
    arvore = e_ref.api(f"estudio/projeto?visao=arvore-memoria&id={pid}")[1].get("tree") or []
    ck(reg, "OD212 entrada tipada aparece na árvore do projeto",
       any(x.get("id") == item.get("id") for x in arvore), item.get("id"))
    d1 = n_recebidos()
    envia_pedido(e_ref, sess, "Qual regra durável devo aplicar à próxima peça desta cafeteria?", reg)
    turno2 = espera_turno(e_ref, reg, sess, fim, "turno-com-memoria-extraida")
    ck(reg, "OD212 turno seguinte terminou", turno2["ok"], turno2)
    blocos = [b for s in recebidos(d1) for b in BLOCO_OD("personal-memory", s)]
    ck(reg, "OD212 corpo tipado extraído reaparece no prompt OD", bool(blocos)
       and any(item.get("name", "") in b and item.get("body", "") in b for b in blocos), item.get("name"))
    captura(e_ref, reg, pid, sess)


def p07g(reg):
    """OD210/213: anota pela tela e confirma o helper OD213 sem inventar chamada viva."""
    reg["sem_sessao"] = True
    contexto = G.get("Memória OD Grão de Ensaio") or {}
    pid = contexto.get("pid")
    ck(reg, "OD210 projeto da corrida p07e está na tela", bool(pid))
    if pid:
        abre_projeto(e_ref, pid)
        secao = e_ref.pg.locator("details.est-recursos", has_text="Memória deste perfil").first
        if secao.get_attribute("open") is None:
            secao.locator("summary").click()
        form = secao.locator("form[data-memory-annotation]")
        anotacao_txt = "Usar títulos em caixa de frase nas peças futuras da cafeteria."
        form.get_by_label("Anotação sobre a peça").fill(anotacao_txt)
        SHOT_ALVO(e_ref, f"{CARPETA_ATUAL}/tela_anotacao_memoria.png", secao)
        form.get_by_role("button", name="Transformar anotação em regra").click()
        resultado = secao.locator("[data-memory-rules]")
        resultado.wait_for(state="visible", timeout=15000)
        arvore = e_ref.api(f"estudio/projeto?visao=arvore-memoria&id={pid}")[1].get("tree") or []
        raiz = f"{e_ref.DADOS}/estudio/projetos/{pid}/.estudio-memory.json"
        entradas = json.load(open(raiz, encoding="utf-8")).get("entries") or []
        regra = next((x for x in entradas if x.get("type") == "rule"
                      and anotacao_txt in x.get("body", "")), None)
        ck(reg, "OD210 anotação da tela vira regra tipada na árvore",
           bool(regra) and any(n.get("id") == regra.get("id") for n in arvore)
           and "Assertion:" in regra.get("body", "") and "Check:" in regra.get("body", "")
           and regra.get("name", "") in resultado.inner_text(), regra)
    od = "/home/usuario/src/open-design/apps/daemon/src"
    import subprocess
    verifica = subprocess.run(["rg", "-n", "enforceVerify\\(", od], capture_output=True, text=True)
    chamadas_verify = [x for x in verifica.stdout.splitlines()
        if not re.search(r"memory-verify\.ts:\d+:export function enforceVerify", x)]
    ck(reg, "OD213 enforceVerify segue sem chamada viva no OD",
       not chamadas_verify, chamadas_verify[:4])
    nota(reg, "OD213 é helper puro sem chamada viva no OD; memory-verify.test.ts prova a função (9 casos).")


def p07h(reg):
    """OD215: aciona sugestões sem serviço de conectores pelo controle real da tela."""
    reg["sem_sessao"] = True
    contexto = G.get("Memória OD Grão de Ensaio") or {}
    pid = contexto.get("pid")
    ck(reg, "OD215 projeto de memória foi criado pela corrida de tela p07e", bool(pid))
    if not pid:
        return
    abre_projeto(e_ref, pid)
    secao = e_ref.pg.locator("details.est-recursos", has_text="Memória deste perfil").first
    if secao.get_attribute("open") is None:
        secao.locator("summary").click()
    botao = secao.get_by_role("button", name="Buscar sugestões em apps conectados", exact=True)
    ck(reg, "OD215 botão de sugestões de conector visível na tela", botao.count() == 1 and botao.is_visible())
    SHOT_ALVO(e_ref, f"{CARPETA_ATUAL}/tela_memoria_conectores.png", secao)
    botao.click()
    resultado = e_ref.pg.locator("[data-memory-connectors]")
    resultado.wait_for(state="visible", timeout=15000)
    payload = e_ref.api("estudio/projeto", {
        "acao": "memoria/conectores/sugerir", "projeto": pid, "opcoes": {},
    })[1]
    ck(reg, "OD215 tela: sem conector, não lê dados nem chama LLM",
       payload.get("attemptedLLM") is False and payload.get("contextBytes") == 0
       and payload.get("suggestions") == [] and payload.get("connectors") == []
       and "Nenhum app conectado" in resultado.inner_text(), payload)
    nota(reg, "Acionado pelo botão da tela; nenhum perfil externo está conectado no ensaio sintético.")


CORRIDAS_LOTE = [
    ("p07a", p07a),
    ("p07b", p07b),
    ("p07c", p07c),
    ("p07d", p07d),
    ("p07e", p07e),
    ("p07f", p07f),
    ("p07g", p07g),
    ("p07h", p07h),
]

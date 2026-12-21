"""OD014: produção natural pelo marcador OD Next, sem retry ou pedido adulterado."""
# porta de apps/daemon/src/strategies/od-next/marker-settlement.ts:58-65 — ensaio real da liquidação do marcador.
import json
import os
import pathlib
import time


def _cria_projeto_tela(nome, reg):
    ir_entrada(e_ref)
    pagina = e_ref.pg
    pagina.get_by_role("textbox", name="Nome do projeto").fill(nome)
    pagina.locator("label.est-campo", has_text="O que vamos criar").locator("select").select_option("prototype")
    pagina.get_by_role("button", name="Criar projeto", exact=True).click()
    estado_path = os.path.join(e_ref.DADOS, "estudio", "estado.json")

    def projeto_salvo():
        try:
            with open(estado_path, encoding="utf-8") as arquivo:
                projetos = json.load(arquivo).get("projetos") or {}
        except (OSError, ValueError):
            return None
        return next((p for p in projetos.values() if p.get("nome") == nome), None)

    if not T.espera(lambda: projeto_salvo() is not None, 30):
        ck(reg, "OD014 criação pela tela persistiu projeto sintético", False, nome)
        raise RuntimeError("a tela não persistiu o projeto OD014")
    projeto = projeto_salvo()
    pid = projeto.get("id") if projeto else None
    if not pid:
        raise RuntimeError("projeto OD014 sem id persistido")
    abre_projeto(e_ref, pid)
    sess = estado_projeto(e_ref, pid).get("sessao")
    if not sess:
        raise RuntimeError("projeto OD014 sem sessão")
    modo = e_ref.api("modelos/modo", {"conversa": sess, "modo": MOTOR})
    ck(reg, f"modo da conversa fixado em {MOTOR}", modo[0] == 200, modo[1])
    sessao = proj(e_ref, sess)
    ck(reg, "OD014 sessão nasce em escrita_aprovada",
       sessao.get("modo") == "escrita_aprovada", sessao.get("modo"))
    return pid, sess


def _pedidos_od(diretorio, desde=0):
    """Recibos reais gravados pelo harness antes de cada chamada ao motor."""
    if not diretorio or not os.path.isdir(diretorio):
        return []
    arquivos = sorted(item for item in os.listdir(diretorio)
                      if item.endswith(".request.json"))
    pedidos = []
    for item in arquivos[desde:]:
        try:
            with open(os.path.join(diretorio, item), encoding="utf-8") as arquivo:
                pedido = json.load(arquivo)
            if isinstance(pedido, dict) and isinstance(pedido.get("texto"), str):
                pedidos.append(pedido)
        except (OSError, ValueError):
            continue
    return pedidos


def _nome_escrita_estudio(chamada):
    nome = chamada.get("nome") or ""
    args = chamada.get("args") or {}
    if isinstance(args, str):
        try:
            args = json.loads(args)
        except (TypeError, ValueError):
            args = {}
    if (nome == "mcp_chamar" and isinstance(args, dict)
            and args.get("servidor") == "estudio"
            and args.get("ferramenta") in ("escrever_arquivo", "editar_trecho")):
        return args["ferramenta"]
    return None


def _politica_ship_on_write():
    raiz = pathlib.Path(__file__).resolve().parents[1]
    fonte = raiz / "servidor/estudio/od/assets/general-orchestration.md"
    texto = fonte.read_text(encoding="utf-8")
    inicio = texto.index("## The ship-on-write default")
    fim = texto.index("## Choose the work from the request", inicio)
    return texto[inicio:fim].rstrip()


def _recibo_anterior_chamada(pedidos, sessao, turno, call_id):
    """O ID c_<turno>_<passo>_<indice> identifica o request que gerou a chamada."""
    partes = str(call_id or "").split("_")
    if len(partes) != 4 or partes[0] != "c":
        return None
    try:
        turno_id, passo_id = int(partes[1]), int(partes[2])
    except ValueError:
        return None
    if turno_id != turno:
        return None
    return next((p for p in pedidos if p.get("sessao") == sessao
                 and p.get("turno") == turno_id and p.get("passo") == passo_id), None)


def _recibo_tem_politica_integral(recibo):
    if not recibo or not isinstance(recibo.get("texto"), str):
        return False
    try:
        mensagens = json.loads(recibo["texto"])
    except (TypeError, ValueError):
        return False
    return isinstance(mensagens, list) and any(
        isinstance(mensagem, dict) and isinstance(mensagem.get("content"), str)
        and _politica_ship_on_write() in mensagem["content"] for mensagem in mensagens)


def _catalogo_capturado(recibo):
    return bool(recibo and isinstance(recibo.get("ferramentas"), list)
                and recibo["ferramentas"]
                and all(isinstance(item, dict) and item.get("type") == "function"
                        and isinstance(item.get("function"), dict)
                        and isinstance(item["function"].get("name"), str)
                        for item in recibo["ferramentas"]))


def _validar_checks_corrida(e):
    sess, nome = e.get("sessao"), e.get("nome")
    turno = e.get("turno_escrita")
    turnos, chamadas = e.get("turnos") or [], e.get("chamadas") or []
    mensagens, pedidos = e.get("mensagens") or [], e.get("pedidos") or []
    escrita, aprovada = e.get("escrita"), e.get("aprovada")
    resultado, estado = e.get("resultado") or {}, e.get("estado") or {}
    usuarios = [m.get("texto", "") for m in mensagens if m.get("papel") == "user"]
    erros = any(t.get("estado") == "error" for t in turnos)
    recibo = _recibo_anterior_chamada(
        pedidos, sess, turno, escrita.get("call_id") if isinstance(escrita, dict) else None)
    try:
        prompt = json.loads(recibo.get("texto", "")) if recibo else []
    except (TypeError, ValueError):
        prompt = []
    tem_nome = bool(nome and any(
        nome in str(m.get("content", "")) for m in prompt if isinstance(m, dict)))
    return {
        "turnos_sem_erro": bool(resultado.get("ok")) and not erros,
        "pedido_original_unico": usuarios == [e.get("pedido")],
        "marcador_abriu_producao": len(turnos) == 2 and all(
            t.get("estado") == "completed" for t in turnos
        ) and estado.get("fase") == "producao",
        "arquivo_sintetico_presente": "index.html" in (estado.get("arquivos") or [])
        and "Jardim de Ensaio" in e.get("html", ""),
        "escrita_aprovada": bool(e.get("aprov_count", 0) > 0 and escrita
                                  and escrita.get("ok") is True and aprovada),
        "escrita_ultima_chamada": bool(escrita and chamadas and escrita == chamadas[-1]
            and escrita.get("turno") == turno and turnos
            and turnos[-1].get("turno") == turno and turnos[-1].get("estado") == "completed"),
        "recibo_projeto_turno": bool(recibo and recibo.get("sessao") == sess
            and recibo.get("turno") == turno and tem_nome),
        "recibo_fase_producao": bool(recibo and recibo.get("fase") == "production"
                                      and tem_nome),
        "politica_integral": _recibo_tem_politica_integral(recibo),
        "catalogo_real": _catalogo_capturado(recibo),
    }


def e014a(reg):
    fim = time.time() + 2 * TETO_CORRIDA
    nome = f"Ensaio Sintético OD014 {int(time.time())}"
    pid, sess = _cria_projeto_tela(nome, reg)
    dump0 = len([item for item in os.listdir(DUMP)
                 if item.endswith(".request.json")]) if DUMP and os.path.isdir(DUMP) else 0
    pedido = (
        "Quero uma página HTML para a feira fictícia Jardim de Ensaio, com título, "
        "programação inventada e horário de visita. Faça um plano e depois produza "
        "a peça. Use somente conteúdo sintético, sem empresas ou pessoas reais."
    )
    envia_pedido(e_ref, sess, pedido, reg)
    resultado = espera_turno(e_ref, reg, sess, fim, "plano-e-producao-od014")
    estado = estado_projeto(e_ref, pid)
    sessao = proj(e_ref, sess)
    turnos = sessao.get("turnos") or []
    mensagens = sessao.get("mensagens") or []
    texto = "\n".join(m.get("texto", "") for m in mensagens)
    html = le_arquivo_projeto(e_ref, pid, "index.html") or ""
    chamadas = sessao.get("chamadas") or []
    escritas = []
    for indice, chamada in enumerate(chamadas):
        if _nome_escrita_estudio(chamada):
            escritas.append((indice, chamada))
    ultima = escritas[-1][1] if escritas else None
    indice = escritas[-1][0] if escritas else None
    depois = chamadas[indice + 1:] if indice is not None else chamadas
    turno_escrita = ultima.get("turno") if ultima else None
    aprovada = next((item for item in sessao.get("aprovacoes", [])
                     if ultima and item.get("call_id") == ultima.get("call_id")
                     and item.get("ferramenta") == "mcp_chamar"
                     and item.get("estado") in ("uma_vez", "sempre")), None)
    erros = [(t.get("turno"), t.get("erro")) for t in turnos if t.get("estado") == "error"]
    pedidos_od = _pedidos_od(DUMP, dump0)
    checks = _validar_checks_corrida({
        "sessao": sess, "nome": nome, "turno_escrita": turno_escrita,
        "turnos": turnos, "mensagens": mensagens, "chamadas": chamadas,
        "pedidos": pedidos_od, "escrita": ultima, "aprovada": aprovada,
        "pedido": pedido, "resultado": resultado, "estado": estado, "html": html,
        "aprov_count": APROV.get(sess, 0),
    })
    ck(reg, "OD014 corrida real encerrou todos os turnos sem erro",
       checks["turnos_sem_erro"], erros)
    ck(reg, "OD014 pedido original foi o único pedido do usuário",
       checks["pedido_original_unico"], mensagens)
    # gatilho OD: apps/daemon/src/strategies/od-next/marker-settlement.ts:58-65.
    ck(reg, "OD014 marcador OD abriu exatamente um turno de produção",
       checks["marcador_abriu_producao"], turnos)
    ck(reg, "OD014 arquivo da peça contém o conteúdo sintético pedido",
       checks["arquivo_sintetico_presente"], estado.get("arquivos"))
    ck(reg, "OD014 houve escrita real aprovada no cartão",
       checks["escrita_aprovada"],
       {"aprovacoes": APROV.get(sess, 0), "aprovacao_da_escrita": aprovada,
        "ultima_escrita": ultima})
    ck(reg, "OD014 escrita foi a última chamada e encerrou o mesmo turno",
       checks["escrita_ultima_chamada"] and not depois, {"depois": depois, "turnos": turnos})
    ck(reg, "OD014 prompt capturado pertence ao projeto e ao turno de produção",
       checks["recibo_projeto_turno"],
       {"sessao": sess, "turno": turno_escrita})
    prompt_da_escrita = _recibo_anterior_chamada(
        pedidos_od, sess, turno_escrita, ultima.get("call_id") if ultima else None)
    ck(reg, "OD014 chamada de escrita do motor recebeu fase de produção do OD",
       checks["recibo_fase_producao"],
       {"turno_escrita": turno_escrita,
        "turnos_capturados": [p.get("turno") for p in pedidos_od],
        "fase_escrita": prompt_da_escrita.get("fase") if prompt_da_escrita else None})
    # ship-on-write OD: plugins/_official/scenarios/od-next-strategy/assets/general-orchestration.md:13-41.
    ck(reg, "OD014 recibo final da chamada contém política ship-on-write integral do OD",
       _recibo_tem_politica_integral(prompt_da_escrita),
       {"sessao": sess, "turno": turno_escrita,
        "passo": prompt_da_escrita.get("passo") if prompt_da_escrita else None})
    ck(reg, "OD014 recibo final captura o catálogo enviado ao motor",
       _catalogo_capturado(prompt_da_escrita),
       len(prompt_da_escrita.get("ferramentas", [])) if prompt_da_escrita else None)
    captura(e_ref, reg, pid, sess)
    SHOT(e_ref, f"{CARPETA_ATUAL}/tela_e014a_final.png")
    nota(reg, "OD014: execução iniciada pela tela; conteúdo, projeto e identidade são sintéticos.")


CORRIDAS_LOTE = [("e014a", e014a)]

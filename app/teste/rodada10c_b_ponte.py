# Rodada 10C · item B (D512) pela PONTE de verdade, SEM navegador: o caminho vivo da ligação (koema-ui.mjs → harness → terminais do app).
# Leve de propósito (dois processos node e pedidos HTTP): serve para conferir a ligação quando a máquina não pode rodar Chrome nem build.
# Ponte de ensaio em 3062 (KOEMA_UI_DADOS novo, todas as variáveis de ensaio), motor de mentira em 3063, tmux próprio, fontes sintéticas.
# Uso: R10_DIR=<pasta de rascunho> python3 teste/rodada10c_b_ponte.py   (usa o dist-web que já existir; não faz build)
import json, os, re, signal, socket, subprocess, sys, time, urllib.request, urllib.error
import tmux_ensaio as TX
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
E = os.environ.get("R10_DIR") or sys.exit("defina R10_DIR (pasta de rascunho desta rodada)")
PR = os.path.realpath(f"{E}/p_{time.strftime('%H%M%S')}"); DADOS = f"{PR}/dados"; AREA = f"{DADOS}/Koema-area"; WORK = f"{DADOS}/work"; HUB = f"{PR}/hub"
PONTE, MOTOR = 3062, 3063
B = f"http://127.0.0.1:{PONTE}"
falhas, filhos = [], []
def confere(nome, ok, info=""):
    print(("ok   " if ok else "FALHA"), nome, ("-> " + str(info)) if info != "" else "", flush=True); ok or falhas.append(nome)
def livre(porta):
    with socket.socket() as s: return s.connect_ex(("127.0.0.1", porta)) != 0
def espera(fn, seg=20):
    fim = time.time() + seg
    while time.time() < fim:
        try:
            if fn(): return True
        except Exception: pass
        time.sleep(0.2)
    return False
le = lambda arq: open(arq, encoding="utf-8").read() if os.path.exists(arq) else None
casa = os.path.expanduser
koema = lambda: sorted(os.listdir(casa("~/.koema")))
def area(a=casa("~/Koema-area")):
    return sorted((os.path.relpath(os.path.join(d, n), a), os.lstat(os.path.join(d, n)).st_mtime_ns) for d, ds, fs in os.walk(a) for n in ds + fs) if os.path.isdir(a) else None
antes_koema, antes_area, antes_padrao = koema(), area(), TX.padrao()
for porta in (PONTE, MOTOR):
    if not livre(porta): sys.exit(f"porta {porta} já em uso por outro processo: este teste não se liga a ela")
if not os.path.exists(f"{RAIZ}/dist-web/index.html"): sys.exit("falta dist-web (este teste não faz build)")
for pasta in (AREA, f"{WORK}/sub", f"{HUB}/_estado", f"{E}/modelos"): os.makedirs(pasta, exist_ok=True)
json.dump({"pendencias": [], "frentes": []}, open(f"{HUB}/_estado/quadro.json", "w")); open(f"{PR}/eventos.jsonl", "w").write(""); json.dump({}, open(f"{DADOS}/raizes.json", "w"))
if not os.path.exists(f"{E}/modelos/routing-policy.json"): subprocess.run(["node", "teste/modelos_ensaio.mjs", f"{E}/modelos"], cwd=RAIZ, check=True)

def sobe(cmd, env, log):
    p = subprocess.Popen(cmd, cwd=RAIZ, env={**os.environ, **env}, stdout=open(f"{PR}/{log}", "a"), stderr=subprocess.STDOUT, start_new_session=True); filhos.append(p); return p
def derruba(p):
    try: os.killpg(p.pid, signal.SIGTERM)
    except ProcessLookupError: pass
    try: p.wait(timeout=8)
    except subprocess.TimeoutExpired: os.killpg(p.pid, signal.SIGKILL); p.wait(timeout=5)
AMB = {**TX.AMB, "KOEMA_UI_PORT": str(PONTE), "KOEMA_UI_SO_LEITURA": "0", "KOEMA_UI_SEM_DECISAO": "1", "KOEMA_UI_DADOS": DADOS, "KOEMA_UI_DIST": f"{RAIZ}/dist-web",
    "KOEMA_UI_MODELO_SIMULADO": "1", "KOEMA_LLM_URL": f"http://127.0.0.1:{MOTOR}", "KOEMA_INBOX_PORTA": "9", "KOEMA_INBOX_DIR": f"{PR}/inbox",
    "KOEMA_MODELOS_DIR": f"{PR}/modelos_estado", "KOEMA_MODELOS_POLITICA": f"{E}/modelos/routing-policy.json", "KOEMA_MODELOS_SEMENTE": f"{E}/modelos/semente.json", "KOEMA_FLUXOS_DIR": f"{PR}/fluxos",
    "KOEMA_UI_TERMINAL_PREFIXO": "kapp-teste-", "KOEMA_UI_RAIZES_TERMINAL": WORK, "KOEMA_PREDADOR_RAIZ": f"{PR}/predador", "KOEMA_PREDADOR_QUARENTENA": f"{PR}/quarentena.jsonl",
    "KOEMA_UI_HUB": HUB, "KOEMA_UI_DECISOES": f"{PR}/decisoes_nao_existe.json", "KOEMA_UI_EVENTOS": f"{PR}/eventos.jsonl"}
try:
    sobe(["node", "teste/motor_simulado_r6.mjs"], {"SIM_PORTA": str(MOTOR), "SIM_WORK": WORK}, "motor.log")
    sobe(["node", "servidor/koema-ui.mjs"], AMB, "ponte.log")
    if not espera(lambda: not livre(PONTE) and not livre(MOTOR)): sys.exit(f"ponte ou motor simulado não subiram: veja {PR}/ponte.log")
    ficha = re.search(r'name="koema-token" content="([^"]+)"', urllib.request.urlopen(B + "/", timeout=5).read().decode()).group(1)  # nunca impressa
    def api(rota, corpo=None, janela="janela-ponte-0001"):
        req = urllib.request.Request(f"{B}/api/k/{rota}", data=json.dumps(corpo).encode() if corpo is not None else None, method="POST" if corpo is not None else "GET",
            headers={"content-type": "application/json", "origin": B, "x-koema-token": ficha, "x-koema-origem": janela, "user-agent": "python-ensaio"})
        try:
            with urllib.request.urlopen(req, timeout=20) as r: return r.status, json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")
    proj = lambda s: api(f"h/sessao?id={s}&desde=999999999")[1]["projecoes"]
    def turno(s, texto):
        n = len(proj(s)["turnos"]); st, r = api("h/enviar", {"sessao": s, "texto": texto})
        espera(lambda: len(proj(s)["turnos"]) > n and proj(s)["status"] != "running", 20); return proj(s)
    pend = lambda s: [a for a in proj(s)["aprovacoes"] if a["estado"] == "pendente"]
    tela = lambda nome: TX.tmux("capture-pane", "-p", "-t", f"={nome}:").stdout

    est = api("h/estado")[1]; c = est.get("controle", {})
    confere("estado: três modos, padrão só leitura, Controle total disponível com as pastas do ENSAIO e os quatro prazos", est.get("modos") == ["leitura", "escrita_aprovada", "controle_total"] and est.get("modo_padrao") == "leitura" and c.get("disponivel") is True and c.get("pastas") == [AREA, WORK] and [z["id"] for z in c.get("prazos", [])] == ["conversa", "1h", "8h", "app"] and c.get("terminais") is True, c)
    nomes = [f["nome"] for f in est.get("ferramentas", [])]
    confere("estado: as ferramentas novas existem na ponte (editar, mover, terminal listar/ler/enviar/abrir)", all(n in nomes for n in ("editar_arquivo", "mover_arquivo", "terminal_listar", "terminal_ler", "terminal_enviar", "terminal_abrir")), nomes)
    S = api("h/sessao/nova", {})[1]["sessao"]
    st1, r1 = api("h/modo", {"sessao": S, "modo": "controle_total", "prazo": "1h"}); st2, _ = api("h/modo", {"sessao": S, "modo": "controle_total", "prazo": "1h", "confirmacao": "sim"})
    confere("ligar sem confirmação: 428 com o texto; texto errado: 409; nada ligou", st1 == 428 and WORK in r1.get("resumo", "") and "Sempre com cartão" in r1["resumo"] and st2 == 409 and proj(S)["modo"] == "leitura", (st1, st2))
    st3, r3 = api("h/modo", {"sessao": S, "modo": "controle_total", "prazo": "1h", "confirmacao": r1.get("resumo")})
    confere("ligar com o texto exato: 200, prazo de 1 h no registro", st3 == 200 and proj(S)["modo"] == "controle_total" and proj(S)["controle"]["prazo"] == "1h", (st3, r3.get("feito")))
    p = turno(S, "grave no work")
    confere("gravar, editar e mover na pasta permitida: sem cartão, arquivo no lugar", not p["aprovacoes"] and le(f"{WORK}/ct/movida.md") == "linha um\nlinha 2\n" and not os.path.exists(f"{WORK}/ct/nota.md"), [x.get("situacao") for x in p["chamadas"]])
    traj = api(f"h/trajetoria?id={S}")[1]
    confere("trajetória: três escritas automáticas por Controle total", [a["por"] for t in traj.get("turnos", []) for a in t.get("automaticas", [])] == ["controle_total"] * 3)
    st, pv = api("h/desfazer", {"sessao": S, "turno": 1}); st, df = api("h/desfazer", {"sessao": S, "turno": 1, "confirmacao": pv.get("resumo")})
    confere("desfazer turno feito em Controle total: tudo volta", st == 200 and not os.path.exists(f"{WORK}/ct/movida.md") and not os.path.exists(f"{WORK}/ct/nota.md"), st)
    p = turno(S, "fuja")
    confere("fuga por '..': recusada, sem cartão e sem arquivo", "fora das pastas permitidas" in json.dumps(p["chamadas"][-1], ensure_ascii=False) and not os.path.exists(f"{DADOS}/fora.md") and not p["aprovacoes"])
    st, pv = api("o2/terminal/abrir", {"lancador": "shell", "pasta": WORK}); st, ab = api("o2/terminal/abrir", {"lancador": "shell", "pasta": WORK, "confirmacao": pv.get("resumo")}); T = ab.get("sessao", "")
    confere("terminal do app aberto no tmux do ENSAIO (não no padrão)", st == 200 and T.startswith("kapp-teste-") and T in TX.sessoes() and T not in TX.padrao(), T)
    espera(lambda: TX.tmux("display-message", "-p", "-t", f"={T}:", "#{pane_current_path}").stdout.strip() == WORK, 10)
    p = turno(S, f"no terminal {T} rode a lista")
    confere("comando seguro (ls -la) chega ao terminal sem cartão", not p["aprovacoes"] and p["chamadas"][-1].get("situacao") == "ok" and espera(lambda: "ls -la" in tela(T), 8), p["chamadas"][-1].get("resumo") or p["chamadas"][-1].get("recusada"))
    for palavra, motivo, comando in (("sudo", "sudo", "sudo ls"), ("composto", "composto", "rm -rf sub"), ("baixe", "instala ou baixa", "curl")):
        turno(S, f"no terminal {T} {palavra}"); a = (pend(S) or [{}])[0]
        confere(f"'{comando}' abre cartão mesmo em Controle total, com o motivo, só negar ou uma vez", motivo in a.get("motivo_cartao", "") and a.get("escolhas") == ["negar", "uma_vez"] and comando in (a.get("texto") or ""), a.get("motivo_cartao"))
        api("h/aprovacao/responder", {"id": a.get("id"), "escolha": "negar", "texto": a.get("texto")}); espera(lambda: proj(S)["status"] == "idle", 15)
        confere(f"negado, '{comando}' não chegou ao terminal", comando not in tela(T))
    p = turno(S, f"leia o terminal {T}")
    confere("a conversa lê a tela do terminal do app e a resposta diz de qual terminal leu", T in p["mensagens"][-1]["texto"] and p["chamadas"][-1].get("resumo") == f"lido do terminal {T} (aberto por você no app)" and p["contaminada"] is True, p["mensagens"][-1]["texto"])
    st, fim = api("h/controle/encerrar", {"sessao": S, "motivo": "conversa"})
    confere("encerrar (conversa fechada): volta a só leitura, com o motivo", fim.get("encerrado") is True and proj(S)["modo"] == "leitura" and "conversa foi fechada" in proj(S)["controle_fim"]["motivo"])
    p = turno(S, f"no terminal {T} rode a lista")
    confere("depois de encerrado, escrever no terminal é recusado (só leitura)", "só leitura" in (p["chamadas"][-1].get("recusada") or ""))
    ev = [json.loads(l) for l in (le(f"{DADOS}/harness/sessoes/{S}.jsonl") or "").splitlines() if l.strip()]
    liga = [e for e in ev if e["type"] == "session.meta" and e["payload"].get("mode") == "controle_total"]
    esc = [json.loads(l) for l in (le(f"{DADOS}/escritas.jsonl") or "").splitlines() if l.strip()]
    nota = [n for n in esc if n.get("rota") == "/api/k/h/modo" and n.get("status") == 200]
    confere("registro: a conversa e o registro de escritas guardam a origem da janela que ligou", len(liga) == 1 and liga[0]["payload"]["origem"] == {"id": "janela-ponte-0001", "tipo": "automação"} and len(nota) == 1 and nota[0]["origem"]["id"] == "janela-ponte-0001" and "controle_total (1h)" in nota[0]["feito"], liga[0]["payload"].get("origem") if liga else None)
finally:
    for p in filhos: derruba(p)
    time.sleep(1)
    TX.derruba()
    confere("TMUX: o servidor PADRÃO não ganhou sessão de teste nem perdeu as que tinha", not TX.ganhou(antes_padrao)[0] and antes_padrao <= TX.padrao())
    confere("no fim: ponte e motor encerrados (por PID e por porta)", all(p.poll() is not None for p in filhos) and all(livre(x) for x in (PONTE, MOTOR)))
    confere("no fim: ~/.koema com a mesma lista de antes e ~/Koema-area intocada", koema() == antes_koema and area() == antes_area)
print(f"\n{len(falhas)} falha(s)" + (": " + "; ".join(falhas) if falhas else "") + f"\npasta desta rodada: {PR}")
sys.exit(1 if falhas else 0)

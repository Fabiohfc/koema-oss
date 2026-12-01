# Rodada 5 · bate de verdade em cada rota nova da ponte de teste (só leitura). Imprime só status e contagens: nunca conteúdo, nome ou número.
import json, re, sys, urllib.request, urllib.error
P = int(sys.argv[1]) if len(sys.argv) > 1 else 3031
def pede(rota, tk=None, metodo="GET", corpo=None, origem=True):
    cab = {"x-koema-token": tk} if tk else {}
    if metodo == "POST": cab.update({"content-type": "application/json", **({"origin": f"http://127.0.0.1:{P}"} if origem else {})})
    r = urllib.request.Request(f"http://127.0.0.1:{P}{rota}", method=metodo, headers=cab, data=json.dumps(corpo).encode() if corpo is not None else None)
    try:
        with urllib.request.urlopen(r, timeout=120) as x: return x.status, json.loads(x.read() or b"{}")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")
tk = re.search(r'name="koema-token" content="([0-9a-f]{64})"', urllib.request.urlopen(f"http://127.0.0.1:{P}/").read().decode()).group(1)
n = lambda d, k: (len(d[k]) if isinstance(d.get(k), (list, dict, str)) else d.get(k))
falhas = []
def linha(nome, st, esperado, info=""):
    ok = st == esperado; print(("ok   " if ok else "FALHA"), nome, "->", st, info); ok or falhas.append(nome)
svc = pede("/api/k/servicos")[1]; uns = svc.get("unidades") or []
koema = [u["nome"] for u in uns if u["nome"].startswith("koema") and u["nome"].endswith(".service")]
linha("servicos", 200 if uns else 0, 200, f"unidades={len(uns)} koema={len(koema)} falhas={sum(u['estado']=='failed' for u in uns)}")
for rota, chave in [("timers", "timers"), ("sondas", "sondas"), ("arquivos/raizes", "raizes"), ("modelos", "modelos"), ("memoria/recentes?limite=40", "notas"), ("memoria/recall?q=margem", "resultados"),
                    ("memoria/saude", "notas_raiz"), ("grafo/skills", "nos"), ("repos", "repos"), ("proveniencia", "texto"), ("mcp", "servidores"), ("agentes/manifesto", "agentes"), ("mods", "mods"),
                    ("sobre", "versao"), ("skills?limite=5", "total"), ("skills/codeps?nome=xlsx", "encontrada"), ("consumo?dias=7", "nuvem"), ("serie", "pontos"), ("perfil", "total"), ("o2/modelo/trava", "filas")]:
    st, d = pede("/api/k/" + rota); linha(rota, st, 200, f"{chave}={n(d, chave)}")
raizes = [r["nome"] for r in pede("/api/k/arquivos/raizes")[1]["raizes"]]
linha("raízes = só work", 200 if raizes == ["work"] else 0, 200, str(raizes))
# rotas com token: sem token 403, com token 200
alvo_log = next((s for s in koema if not re.search("whatsapp|telegram|gateway", s)), "")
for rota, chave in [("arquivos?raiz=work&caminho=", "entradas"), ("arquivos/busca?raiz=work&caminho=koema_canvas_v2/servidor&q=inbox", "resultados"), ("arquivo?raiz=work&caminho=koema_canvas_v2/package.json", "tamanho"),
                    (f"logs?servico={alvo_log}&linhas=20", "linhas"), ("sessoes", "antigas"), ("rastros", "total"), ("anexos", "anexos"), ("inbox/avisos", "ligado")]:
    linha(rota.split("?")[0] + " sem token", pede("/api/k/" + rota)[0], 403)
    st, d = pede("/api/k/" + rota, tk); linha(rota.split("?")[0] + " com token", st, 200, f"{chave}={n(d, chave)}" + (f" sessoes={n(d,'sessoes')}" if chave == "antigas" else "") + (f" numero_proprio={d.get('numero_proprio')} escrita={d.get('escrita')}" if chave == "ligado" else ""))
linha("arquivo fora da raiz (Documents)", pede("/api/k/arquivos?raiz=documentos&caminho=", tk)[0], 400 if pede("/api/k/arquivos?raiz=documentos&caminho=", tk)[0] == 400 else 403)
linha("arquivo com travessia", pede("/api/k/arquivo?raiz=work&caminho=../.ssh/id_rsa", tk)[0], 403)
for s in [x for x in (u["nome"] for u in uns) if re.search("whatsapp|telegram|gateway", x)][:3] or ["koema-whatsapp.service"]:
    linha("log de serviço de mensagens recusado", pede(f"/api/k/logs?servico={s}", tk)[0], 403)
# escrita recusada em modo só leitura (com token e origem certos)
if "--leitura" in sys.argv:
    for rota, corpo in [("anexo", {"nome": "a.txt", "base64": "YQ=="}), ("sessao", {"id": "t1", "titulo": "t", "mensagens": [{"role": "user", "content": "x"}]}), ("sessao/apagar", {"id": "t1"}), ("inbox/estacionar", {"chat": "1@c.us", "msg": "m"}),
                        ("inbox/pedir", {"chat": "1@c.us"}), ("inbox/preparar", {"pedido": "p", "texto": "x"}), ("inbox/enviar", {"pedido": "p", "chat": "1@c.us", "texto": "x", "confirmar": True}), ("inbox/avisos", {"ligado": True}),
                        ("o2/modelo/carregar", {"modelo": "simulado-rapido"}), ("o2/modelo/descarregar", {"modelo": "simulado-teste"})]:
        linha(f"só leitura recusa POST {rota}", pede("/api/k/" + rota, tk, "POST", corpo)[0], 403)
    linha("inbox sem token", pede("/api/k/inbox")[0], 403)
    if "--inbox-real" in sys.argv:
        st, d = pede("/api/k/inbox", tk); c = d.get("contagem", {})
        linha("inbox real (só contagens)", st, 200, f"sem_resposta={c.get('sem_resposta')} estacionadas={c.get('estacionadas')} falhas={c.get('falhas')} parcial={d.get('parcial')} envio={d.get('envio')}")
print("FALHAS:", falhas or "nenhuma"); sys.exit(1 if falhas else 0)

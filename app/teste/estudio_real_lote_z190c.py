"""Prova OD190 remota em ensaio sintético; --teste integra a bateria node:test."""
import base64
import json
import http.server
import html.parser
import os
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import ensaio_tela as T
import tmux_ensaio as TX

TOKEN = "a+b&c#d/e=f g"
RAIZ_PROVA = os.path.realpath(os.path.join(T.RAIZ, "../criar_od/enxame/PROVA_z190_d1067/corrida_z190e"))


def porta_livre():
    with socket.socket() as sock:
        sock.bind(("0.0.0.0", 0))
        return sock.getsockname()[1]


def ip_rede():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("192.0.2.1", 80))
            ip = sock.getsockname()[0]
        return ip if not ip.startswith("127.") else None
    except OSError:
        return None


def requisicao(url, authorization=None, host=None, token_header=None):
    headers = {}
    if authorization:
        headers["Authorization"] = authorization
    if host:
        headers["Host"] = host
    if token_header is not None:
        headers["x-koema-token"] = token_header
    pedido = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(pedido, timeout=8) as resposta:
            return resposta.status, resposta.read()
    except urllib.error.HTTPError as erro:
        return erro.code, erro.read()


def websocket_anonimo(ip, porta):
    chave = base64.b64encode(os.urandom(16)).decode()
    pedido = (f"GET /canvas HTTP/1.1\r\nHost: {ip}:{porta}\r\n"
              f"Origin: http://{ip}:{porta}\r\nUpgrade: websocket\r\n"
              f"Connection: Upgrade\r\nSec-WebSocket-Key: {chave}\r\n"
              "Sec-WebSocket-Version: 13\r\n\r\n")
    with socket.create_connection((ip, porta), timeout=5) as sock:
        sock.sendall(pedido.encode())
        return sock.recv(1024).split(b"\r\n", 1)[0].decode(errors="replace")


def preparar_portas():
    T.PONTE, T.MOTOR, T.CDP = porta_livre(), porta_livre(), porta_livre()
    T.B = f"http://127.0.0.1:{T.PONTE}"


def testar_rede(reg):
    endereco = ip_rede()
    if not endereco:
        return {"skip": "nenhuma interface IPv4 não-loopback"}
    preparar_portas()
    chamadas = []

    class Gateway(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            chamadas.append(self.path)
            corpo = b'{"gateway":true}'
            self.send_response(200)
            self.send_header("Content-Length", str(len(corpo)))
            self.end_headers()
            self.wfile.write(corpo)

        def log_message(self, *_args):
            pass

    gateway = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Gateway)
    thread = threading.Thread(target=gateway.serve_forever, daemon=True)
    thread.start()
    porta_gateway = gateway.server_address[1]
    resultados = {}
    with T.ensaio("z190c_auth", amb={"KOEMA_UI_HOST": "0.0.0.0",
            "KOEMA_UI_TOKEN": TOKEN, "KOEMA_GATEWAY_PORT": str(porta_gateway)},
            inspeciona_casa=False) as e:
        base = f"http://{endereco}:{T.PONTE}"
        anonimo = requisicao(base + "/")
        forjado = requisicao(base + "/", host=f"localhost:{T.PONTE}")
        chamadas_antes_anonimo = len(chamadas)
        api_anonima = requisicao(base + "/api/status")
        gateway_sem_repasse = api_anonima[0] == 401 and len(chamadas) == chamadas_antes_anonimo
        credencial = "Basic " + base64.b64encode(("open-design:" + TOKEN).encode()).decode()
        pagina_auth = requisicao(base + "/", credencial)
        html_pagina = pagina_auth[1].decode("utf-8", errors="replace")
        class MetaToken(html.parser.HTMLParser):
            valor = None
            def handle_starttag(self, tag, attrs):
                if tag == "meta" and dict(attrs).get("name") == "koema-token":
                    self.valor = dict(attrs).get("content")
        parser = MetaToken()
        parser.feed(html_pagina)
        token_pagina = parser.valor or ""
        api_k = requisicao(base + "/api/k/estudio/projetos", credencial, token_header=token_pagina)
        api_k_vazio = requisicao(base + "/api/k/estudio/projetos", credencial, token_header="")
        api_k_marcador = requisicao(base + "/api/k/estudio/projetos", credencial, token_header="__KOEMA_TOKEN__")
        chamadas_antes_auth = len(chamadas)
        api_auth = requisicao(base + "/api/status", credencial)
        gateway_com_repasse = api_auth[0] == 200 and len(chamadas) == chamadas_antes_auth + 1
        ws = websocket_anonimo(endereco, T.PONTE)
        resultados = {"url_rede": base, "pagina_anonima": anonimo[0],
            "host_forjado_anonimo": forjado[0], "api_anonima": api_anonima[0],
            "api_anonima_sem_repasse": gateway_sem_repasse,
            "pagina_bearer": pagina_auth[0], "api_status_bearer": api_auth[0],
            "api_k_token_pagina": api_k[0], "api_k_vazio": api_k_vazio[0],
            "api_k_marcador": api_k_marcador[0], "meta_token_igual": token_pagina == TOKEN,
            "api_status_bearer_repassada": gateway_com_repasse,
            "websocket_anonimo": ws}
        e.confere("página anônima pela rede recebe 401", anonimo[0] == 401)
        e.confere("Host forjado anônimo recebe 401", forjado[0] == 401)
        e.confere("/api/status anônimo recebe 401 sem repasse", gateway_sem_repasse)
        e.confere("página com Bearer recebe 200", pagina_auth[0] == 200)
        e.confere("token extraído do meta é idêntico ao sintético especial", token_pagina == TOKEN)
        e.confere("/api/k com token extraído do meta recebe 200", api_k[0] == 200)
        e.confere("/api/k com token vazio recebe 403", api_k_vazio[0] == 403)
        e.confere("/api/k com marcador recebe 403", api_k_marcador[0] == 403)
        e.confere("/api/status com Bearer recebe 200", api_auth[0] == 200)
        e.confere("/api/status com Bearer chega uma vez ao gateway", gateway_com_repasse)
        e.confere("WebSocket /canvas anônimo é recusado antes do gateway", ws.startswith("HTTP/1.1 401"), ws)
    gateway.shutdown()
    gateway.server_close()
    thread.join(timeout=3)
    return resultados


def tela_real(reg, rotulo="z190e", token=TOKEN):
    endereco = ip_rede()
    if not endereco:
        reg.confere("tela real por IP (skip: nenhuma interface IPv4 não-loopback)", True)
        return {"skip": "nenhuma interface IPv4 não-loopback"}
    preparar_portas()
    os.makedirs(RAIZ_PROVA, exist_ok=True)
    with T.ensaio(f"{rotulo}_tela", amb={"KOEMA_UI_HOST": "127.0.0.1",
            "KOEMA_UI_TOKEN": token}, inspeciona_casa=False) as e:
        sessao_teste = f"kapp-teste-{rotulo}"
        criada = TX.tmux("new-session", "-d", "-s", sessao_teste, "-c", e.WORK, "cat")
        if criada.returncode:
            raise RuntimeError("não foi possível iniciar a sessão sintética no tmux isolado")
        porta = porta_livre()
        ambiente = {**e.AMB, "OD_PORT": str(porta), "OD_BIND_HOST": "0.0.0.0",
            "KOEMA_UI_TOKEN": token}
        comando = ["node", "scripts/koema-estudio.mjs", "--host", "0.0.0.0",
            "--port", str(porta), "--no-open"]
        cli = e.sobe(comando, ambiente, f"cli_{rotulo}.log")
        url = f"http://{endereco}:{porta}/"
        if not e.espera(lambda: requisicao(url)[0] == 401, 30):
            raise RuntimeError("CLI não abriu a ponte protegida no IP de rede")
        anonima_http, corpo_anonimo = requisicao(url)
        codigo_ws = websocket_anonimo(endereco, porta)
        pagina = e.pg
        pagina.set_viewport_size({"width": 1440, "height": 960})
        anonima = e.ctx.new_page()
        respostas_anonimas = []
        anonima.on("response", lambda resposta: respostas_anonimas.append(resposta.status))
        erro_anonimo_chrome = None
        try:
            resposta_anonima = anonima.goto(url, wait_until="domcontentloaded")
            anonima_status = resposta_anonima.status
        except Exception as erro:
            erro_anonimo_chrome = str(erro).splitlines()[0][:180]
            anonima_status = respostas_anonimas[-1] if respostas_anonimas else anonima_http
        anonima.wait_for_timeout(500)
        anonima.screenshot(path=os.path.join(RAIZ_PROVA, f"{rotulo}_401_anonimo.png"), full_page=True)
        anonima.close()
        pagina.set_extra_http_headers({"Authorization": "Basic " +
            base64.b64encode(("open-design:" + token).encode()).decode()})
        autenticada = pagina.goto(url, wait_until="domcontentloaded")
        pagina.wait_for_selector("main", timeout=30000)
        api_k = pagina.evaluate("""async () => {
          const token = document.querySelector('meta[name="koema-token"]')?.content.trim() || '';
          const resposta = await fetch('/api/k/versao?kt=' + encodeURIComponent(token));
          return {status: resposta.status, tokenNaoHex: !/^[0-9a-f]{64}$/.test(token)};
        }""")
        stream = pagina.evaluate("""async () => {
          const token = document.querySelector('meta[name="koema-token"]')?.content.trim() || '';
          const nova = await fetch('/api/k/h/sessao/nova', {method: 'POST',
            headers: {'content-type': 'application/json', 'x-koema-token': token}, body: '{}'});
          if (!nova.ok) return {status: nova.status, tipo: 'sessão não criada'};
          const {sessao} = await nova.json();
          const resposta = await fetch('/api/k/h/fluxo?id=' + encodeURIComponent(sessao) +
            '&desde=0&kt=' + encodeURIComponent(token));
          return {status: resposta.status, tipo: resposta.headers.get('content-type')};
        }""")
        ws_terminal = pagina.evaluate("""async (sessao) => {
          const token = document.querySelector('meta[name="koema-token"]')?.content.trim() || '';
          const lista = await fetch('/api/k/o2/terminal/sessoes', {headers: {'x-koema-token': token}});
          const sessoes = lista.ok ? (await lista.json()).sessoes.map(s => s.nome) : [];
          const anexar = await fetch('/api/k/o2/terminal/anexar', {method: 'POST',
            headers: {'content-type': 'application/json', 'x-koema-token': token},
            body: JSON.stringify({sessao, modo: 'leitura'})});
          if (!anexar.ok) return {anexar: anexar.status, sessoes, erro: await anexar.text(), websocket: 'não tentado'};
          const d = await anexar.json();
          const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(token)))
            .replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/g, '');
          return await new Promise(resolve => {
            const ws = new WebSocket(`ws://${location.host}${d.caminho}`,
              ['koema-term', `tk64.${b64}`, `bilhete.${d.bilhete}`]);
            const timer = setTimeout(() => { ws.close(); resolve({anexar: anexar.status, websocket: 'timeout'}); }, 5000);
            ws.onopen = () => { clearTimeout(timer); ws.close(); resolve({anexar: anexar.status, websocket: 'aberto'}); };
            ws.onerror = () => { clearTimeout(timer); resolve({anexar: anexar.status, websocket: 'erro'}); };
          });
        }""", sessao_teste)
        projetos = pagina.evaluate("""async () => {
          const token = document.querySelector('meta[name="koema-token"]')?.content.trim() || '';
          const resposta = await fetch('/api/k/estudio/projetos', {headers: {'x-koema-token': token}});
          return {status: resposta.status, lista: await resposta.json()};
        }""")
        pagina.wait_for_function("!document.body.innerText.includes('Sem conexão com a ponte')", timeout=30000)
        pagina.wait_for_timeout(1200)
        pagina.screenshot(path=os.path.join(RAIZ_PROVA, f"{rotulo}_tela_app_rede.png"), full_page=True)
        resultados = {"cli": " ".join(comando), "url": url,
            "pagina_anonima": anonima_status, "pagina_basic": autenticada.status,
            "chrome_anonimo": erro_anonimo_chrome, "respostas_http_chrome_anonimo": respostas_anonimas,
            "pagina_api_k": api_k, "stream": stream, "ws_terminal": ws_terminal, "projetos": projetos,
            "websocket_anonimo": codigo_ws,
            "titulo_app": pagina.title()}
        reg.confere("CLI OD190 escuta em 0.0.0.0 pela porta efêmera", cli.poll() is None)
        reg.confere("Chrome recebe 401 antes do acesso autenticado", anonima_status == 401)
        reg.confere("Basic open-design/token fictício carrega a tela do app", autenticada.status == 200)
        reg.confere("token extraído do meta não hex autentica /api/k", api_k["tokenNaoHex"] and api_k["status"] == 200, api_k)
        reg.confere("stream aceita token especial codificado na URL", stream["status"] == 200, stream)
        reg.confere("WebSocket do terminal autentica com token especial base64url",
            ws_terminal == {"anexar": 200, "websocket": "aberto"}, ws_terminal)
        reg.confere("lista de projetos retorna pela página autenticada", projetos["status"] == 200, projetos["status"])
        reg.confere("tela autenticada não mostra aviso de desconexão", not pagina.get_by_text("Sem conexão com a ponte", exact=False).count())
        reg.confere("tentativa WebSocket anônima recebe 401", codigo_ws.startswith("HTTP/1.1 401"))
        os.makedirs(RAIZ_PROVA, exist_ok=True)
        with open(os.path.join(RAIZ_PROVA, f"dump_{rotulo}.json"), "w", encoding="utf-8") as arquivo:
            json.dump(resultados, arquivo, ensure_ascii=False, indent=2)
        return resultados


if __name__ == "__main__":
    modo_teste = "--teste" in sys.argv
    if modo_teste:
        resultado = testar_rede(T)
        print(json.dumps(resultado, ensure_ascii=False))
        if resultado.get("skip"):
            raise SystemExit(77)
        T.fim()
    else:
        os.makedirs(RAIZ_PROVA, exist_ok=True)
        build = subprocess.run(["npm", "run", "build:web"], cwd=T.RAIZ,
            capture_output=True, text=True, check=False)
        if build.returncode:
            print(build.stdout[-4000:] + build.stderr[-4000:], file=sys.stderr)
            raise SystemExit(build.returncode)
        print("CLI executada: npm run build:web", flush=True)
        tela_real(T)
        T.fim()

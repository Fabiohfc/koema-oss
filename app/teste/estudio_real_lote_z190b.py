"""Corrida OD190b pela ponte real, em 0.0.0.0 e pelo IP da interface."""
import http.server
import json
import os
import shutil
import socket
import tempfile
import threading
import urllib.error
import urllib.request

import ensaio_tela as T

TOKEN = "z190b-token-sintetico"
PORTA_PONTE = 8910
provas = os.path.join(T.RAIZ, "../criar_od/enxame/PROVA_z190_d1067/corrida_z190b")
os.makedirs(provas, exist_ok=True)
chamadas_gateway = []


class Gateway(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        chamadas_gateway.append(self.path)
        corpo = json.dumps({"ok": True, "rota": self.path}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(corpo)))
        self.end_headers()
        self.wfile.write(corpo)

    def log_message(self, *_args):
        pass


def ip_rede():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.connect(("192.0.2.1", 80))
        return sock.getsockname()[0]


def requisicao(url, token=None, host=None):
    cabecalhos = {}
    if token:
        cabecalhos["Authorization"] = "Bearer " + token
    if host:
        cabecalhos["Host"] = host
    pedido = urllib.request.Request(url, headers=cabecalhos)
    try:
        with urllib.request.urlopen(pedido, timeout=8) as resposta:
            return resposta.status, resposta.read()
    except urllib.error.HTTPError as erro:
        return erro.code, erro.read()


def z190b(reg):
    T.PONTE, T.MOTOR, T.CDP = PORTA_PONTE, 8911, 9343
    T.B = f"http://127.0.0.1:{PORTA_PONTE}"
    gateway = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Gateway)
    porta_gateway = gateway.server_address[1]
    thread = threading.Thread(target=gateway.serve_forever, daemon=True)
    thread.start()
    temporario = tempfile.mkdtemp(prefix="koema-z190b-", dir=os.environ.get("TMPDIR"))
    r10_anterior = os.environ.get("R10_DIR")
    os.environ["R10_DIR"] = temporario
    endereco = ip_rede()
    base = f"http://{endereco}:{PORTA_PONTE}"
    evidencias = {}
    try:
        ensaio = T.ensaio(
            "z190b",
            amb={
                "KOEMA_UI_HOST": "0.0.0.0",
                "KOEMA_UI_PORT": str(PORTA_PONTE),
                "KOEMA_UI_TOKEN": f" {TOKEN} ",
                "KOEMA_GATEWAY_PORT": str(porta_gateway),
            },
            inspeciona_casa=False,
        )
        try:
            with ensaio as e:
                sem = requisicao(base + "/")
                forjado = requisicao(base + "/", host=f"localhost:{PORTA_PONTE}")
                com = requisicao(base + "/", TOKEN)
                antes_api_sem = chamadas_gateway.count("/api/status")
                api_sem = requisicao(base + "/api/status")
                depois_api_sem = chamadas_gateway.count("/api/status")
                api_com = requisicao(base + "/api/status", TOKEN)
                depois_api_com = chamadas_gateway.count("/api/status")
                resultados = {
                    "endereco": base,
                    "get_raiz_sem_credencial": sem[0],
                    "host_falsificado_sem_credencial": forjado[0],
                    "get_raiz_com_bearer": com[0],
                    "api_status_sem_credencial": api_sem[0],
                    "api_status_com_bearer": api_com[0],
                    "repasses_api_status_sem_token": depois_api_sem - antes_api_sem,
                    "repasses_api_status_com_token": depois_api_com - depois_api_sem,
                }
                e.confere("IP de rede da máquina é exibido na prova", endereco in base, base)
                e.confere("GET / da rede sem credencial recebe 401", sem[0] == 401, sem[0])
                e.confere("Host forjado não contorna a autenticação", forjado[0] == 401, forjado[0])
                e.confere("GET / com Bearer recebe 200", com[0] == 200 and TOKEN.encode() in com[1], com[0])
                e.confere("/api/status sem token recebe 401", api_sem[0] == 401, api_sem[0])
                e.confere("/api/status autenticado recebe 200 do gateway", api_com[0] == 200, api_com[0])
                e.confere("/api/status sem credencial não chega ao gateway", depois_api_sem == antes_api_sem)
                e.confere("/api/status com token é repassado", depois_api_com == depois_api_sem + 1)
                e.pg.set_content(
                    "<main style='font:24px sans-serif;padding:36px'><h1>OD190b · acesso pela rede</h1>"
                    f"<p>Endereço: {base}</p><p>Sem credencial: HTTP {sem[0]} (recusado)</p>"
                    f"<p>Host forjado: HTTP {forjado[0]} (recusado)</p>"
                    f"<p>Bearer válido: HTTP {com[0]}</p><p>/api/status sem token: HTTP {api_sem[0]}</p>"
                    f"<p>/api/status com token: HTTP {api_com[0]}</p></main>"
                )
                e.pg.screenshot(path=os.path.join(provas, "z190b_acesso_rede.png"), full_page=True)
                evidencias = resultados
                with open(os.path.join(provas, "dump_z190b.json"), "w", encoding="utf-8") as arquivo:
                    json.dump(resultados, arquivo, ensure_ascii=False, indent=2)
        except BaseException:
            for pasta in os.listdir(temporario):
                for nome in ("ponte.log", "motor.log"):
                    caminho = os.path.join(temporario, pasta, nome)
                    if os.path.isfile(caminho):
                        texto = open(caminho, encoding="utf-8", errors="replace").read()
                        texto = texto.replace(TOKEN, "[TOKEN REDIGIDO]")
                        print(f"{nome} (fim):\n" + "\n".join(texto.splitlines()[-40:]), flush=True)
            raise
    finally:
        gateway.shutdown()
        gateway.server_close()
        thread.join(timeout=3)
        shutil.rmtree(temporario, ignore_errors=True)
        if r10_anterior is None:
            os.environ.pop("R10_DIR", None)
        else:
            os.environ["R10_DIR"] = r10_anterior
    return evidencias


if __name__ == "__main__":
    z190b(T)
    T.fim()

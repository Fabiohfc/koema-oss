import argparse
import json
import queue
import subprocess
import threading
from pathlib import Path
from urllib.parse import urlparse

parser = argparse.ArgumentParser()
parser.add_argument("--url", required=True)
parser.add_argument("--output", required=True)
args = parser.parse_args()
url = urlparse(args.url)
if url.scheme != "http" or url.hostname != "127.0.0.1" or url.username or url.password:
    raise SystemExit("Esta prova só abre o app local em 127.0.0.1.")
destino = Path(args.output).resolve()
destino.mkdir(parents=True, exist_ok=False)
binario = Path.home() / ".koema/vendor/craft-anything-869eb85/bin/craft-anything-cli"
mensagens = queue.Queue()
with (destino / "servidor.log").open("w") as erros:
    processo = subprocess.Popen(
        [str(binario), "--allow-run", "mcp", "--clean-room", "--project", str(destino / "captura.cany")],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=erros, text=True, bufsize=1,
    )
    def receber():
        for linha in processo.stdout:
            try:
                mensagens.put(json.loads(linha))
            except json.JSONDecodeError:
                mensagens.put({"falha": "Saída MCP inválida."})
    leitor = threading.Thread(target=receber, daemon=True)
    leitor.start()
    def enviar(dado):
        processo.stdin.write(json.dumps(dado) + "\n")
        processo.stdin.flush()
    def chamar(identificador, metodo, parametros):
        enviar({"jsonrpc": "2.0", "id": identificador, "method": metodo, "params": parametros})
        while True:
            resposta = mensagens.get(timeout=90)
            if "falha" in resposta:
                raise RuntimeError(resposta["falha"])
            if resposta.get("id") != identificador:
                continue
            if "error" in resposta:
                raise RuntimeError(str(resposta["error"]))
            return resposta["result"]
    try:
        chamar(1, "initialize", {"protocolVersion": "2024-11-05", "capabilities": {},
                                "clientInfo": {"name": "koema-captura-local", "version": "1"}})
        enviar({"jsonrpc": "2.0", "method": "notifications/initialized"})
        ferramentas = chamar(2, "tools/list", {})
        (destino / "tools.json").write_text(json.dumps(ferramentas, ensure_ascii=False), encoding="utf-8")
        nomes = {item["name"] for item in ferramentas["tools"]}
        if not {"web_site_open", "web_site_capture"} <= nomes and "enable_toolset" in nomes:
            chamar(3, "tools/call", {"name": "enable_toolset", "arguments": {"toolset": "browser"}})
            ferramentas = chamar(4, "tools/list", {})
            (destino / "tools.json").write_text(json.dumps(ferramentas, ensure_ascii=False), encoding="utf-8")
            nomes = {item["name"] for item in ferramentas["tools"]}
        assert {"web_site_open", "web_site_capture"} <= nomes, f"Ferramentas expostas: {sorted(nomes)}"
        for identificador, nome, parametros in [
            (5, "web_site_open", {"url": args.url, "headless": True, "width": 1440, "height": 900}),
            (6, "web_site_capture", {"output_directory": str(destino / "telas"),
                                     "widths": [1440, 768, 390], "include_html": False}),
        ]:
            resposta = chamar(identificador, "tools/call", {"name": nome, "arguments": parametros})
            (destino / f"{nome}.json").write_text(json.dumps(resposta, ensure_ascii=False), encoding="utf-8")
            if resposta.get("isError"):
                raise RuntimeError(f"{nome} recusou a captura; veja o recibo.")
        assert (destino / "telas/capture.json").is_file(), "Capture.json não foi produzido."
        print(json.dumps({"captura": str(destino / "telas/capture.json"), "modo": "clean-room",
                          "larguras": [1440, 768, 390]}, ensure_ascii=False))
    finally:
        processo.stdin.close()
        try:
            processo.wait(timeout=10)
        except subprocess.TimeoutExpired:
            processo.terminate()
            processo.wait(timeout=10)

"""Corrida Electron real OD123 dentro do perfil sintético de ensaio_tela."""
import os
import json
import pathlib
import shutil
import socket
import subprocess
import sys
import tempfile
import time

RAIZ = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ / "teste"))
import ensaio_tela as T


PROVA = pathlib.Path(
    os.environ.get(
        "KOEMA_PROVA_OD123",
        str(RAIZ.parent / "../criar_od/enxame/PROVA_i123e"),
    )
).resolve()
FONTES = None
CORRIDA = PROVA / f"corrida_electron_{time.strftime('%Y%m%d_%H%M%S')}"
APP_PORTA = 3177


def porta_livre(porta):
    with socket.socket() as sock:
        return sock.connect_ex(("127.0.0.1", porta)) != 0


def antes(_e):
    global FONTES
    FONTES = pathlib.Path(_e.PR) / "fontes_od123" / "pasta-sintetica"
    FONTES.mkdir(parents=True, exist_ok=True)
    (FONTES / "index.html").write_text(
        "<!doctype html><title>O123 sintético</title><h1>Página sintética O123</h1>",
        encoding="utf-8",
    )
    (FONTES / "nota.txt").write_text("Conteúdo sintético do ensaio O123.", encoding="utf-8")


def main():
    if not porta_livre(APP_PORTA):
        raise SystemExit("porta de ensaio ocupada; corrida Electron não iniciada")
    CORRIDA.mkdir(parents=True, exist_ok=True)
    falhas = []
    with tempfile.TemporaryDirectory(prefix="o123-electron-") as tmp:
        os.environ["R10_DIR"] = str(pathlib.Path(tmp) / "profiles")
        os.environ["KOEMA_PRINTS"] = str(pathlib.Path(tmp) / "prints")
        tmp_path = pathlib.Path(tmp)
        with T.ensaio(
            "electron_od123",
            antes=antes,
            motor_amb={"SIM_PEDIDOS": str(CORRIDA / "ponte_dump.jsonl")},
            inspeciona_casa=False,
        ) as e:
            electron_cache = tmp_path / "electron-cache"
            npm_cache = tmp_path / "npm-cache"
            npm_env = {
                **os.environ,
                "npm_config_cache": str(npm_cache),
                "ELECTRON_CACHE": str(electron_cache),
            }
            instalacao = subprocess.run(
                ["npm", "install", "--no-save", "--prefix", tmp, "electron@40.6.1"],
                env=npm_env,
                text=True,
                capture_output=True,
                timeout=180,
            )
            if instalacao.returncode:
                raise RuntimeError(instalacao.stderr[-1200:])
            binario = tmp_path / "node_modules/electron/dist/electron"
            ambiente = {
                **e.AMB,
                "XDG_CONFIG_HOME": str(tmp_path / "config"),
                "XDG_DATA_HOME": str(tmp_path / "data"),
                "XDG_CACHE_HOME": str(tmp_path / "cache"),
                "KOEMA_TESTE_PASTA": str(FONTES),
                "KOEMA_TESTE_PRINT": str(CORRIDA / "electron.png"),
                "KOEMA_TESTE_DUMP": str(CORRIDA / "ponte_dump.jsonl"),
                "KOEMA_TESTE_IPC_LOG": str(CORRIDA / "ipc.jsonl"),
                "KOEMA_CANVAS_PRINT": "",
                "KOEMA_CANVAS_PORTA": str(APP_PORTA),
                "KOEMA_PONTE_SCRIPT": str(RAIZ / "servidor/koema-ui.mjs"),
                "KOEMA_PONTE_NODE": shutil.which("node") or "node",
                "KOEMA_UI_PORT": str(APP_PORTA),
                "KOEMA_UI_DADOS": str(CORRIDA / "dados"),
            }
            app = e.sobe(
                [str(binario), "--no-sandbox", "teste/estudio_electron_od123_runner.cjs"],
                ambiente,
                "electron.log",
            )
            try:
                app.wait(timeout=45)
            except subprocess.TimeoutExpired:
                falhas.append("Electron excedeu 45 s")
            log_origem = pathlib.Path(e.PR) / "electron.log"
            if log_origem.is_file():
                shutil.copyfile(log_origem, CORRIDA / "electron.log")
            for origem in tmp_path.rglob("logs/*.log"):
                shutil.copyfile(origem, CORRIDA / f"app_{origem.name}")
            if app.returncode != 0:
                falhas.append(f"Electron terminou com código {app.returncode}")
            log = T.le(str(log_origem)) or ""
            if "OD123_ELECTRON_OK" not in log:
                falhas.append("marcador de corrida Electron ausente")
            if not (CORRIDA / "electron.png").is_file():
                if not (CORRIDA / "electron_falha.png").is_file():
                    falhas.append("print do Electron ausente")
            registros = [
                json.loads(linha)
                for linha in (CORRIDA / "ipc.jsonl").read_text().splitlines()
            ]
            ipc = next((item for item in registros if item.get("etapa") == "ipc"), {})
            escolha = next((item for item in registros if item.get("etapa") == "dialog"), {})
            resultado = next((item for item in registros if item.get("etapa") == "resultado"), {})
            if ipc.get("canal") != "estudio:selecionar-pasta" or ipc.get("pedido", {}).get("ativo") is not True:
                falhas.append("clique não chegou ao IPC com ativação do usuário")
            if escolha.get("caminho") != str(FONTES):
                falhas.append("o caminho absoluto escolhido não chegou ao diálogo IPC")
            if resultado.get("chamadasModelo") != 0:
                falhas.append("a corrida chamou o motor do modelo")
            dump = pathlib.Path(CORRIDA / "ponte_dump.jsonl")
            if dump.exists() and dump.stat().st_size:
                falhas.append("dump da ponte contém chamadas ao modelo")
    print("falhas:", "; ".join(falhas) if falhas else "nenhuma")
    if falhas:
        raise SystemExit(1)


if __name__ == "__main__":
    main()

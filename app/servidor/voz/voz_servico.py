#!/usr/bin/env python3
"""Serviço fino de voz do app (degrau V1): uma operação por chamada, tudo local, sem porta e sem processo residente.

  voz_servico.py estado                      diz o que está disponível, sem carregar modelo
  voz_servico.py transcrever ARQUIVO [MAX_S] áudio curto -> texto
  voz_servico.py falar SAIDA.ogg             texto na entrada padrão -> áudio OGG/Opus em SAIDA

REAPROVEITA por importação `transcrever()` e `sintetizar_ogg()` do módulo de voz que já existe na máquina
(KOEMA_VOZ_MODULO; padrão ~/.koema/telegram-voz/voz.py). Nada delas é copiado aqui.
Rodar com o Python do ambiente que tem faster-whisper e kokoro-onnx, com `-B` (não grava __pycache__ ao lado do módulo).
Resposta: UMA linha JSON na saída padrão. Tudo o que as bibliotecas imprimirem vai para a saída de erro.
"""
import importlib.util
import json
import os
import shutil
import sys
import time
from pathlib import Path

_SAIDA = os.dup(1)
os.dup2(2, 1)  # biblioteca que escreve na saída padrão não suja o JSON


def responde(obj: dict, rc: int = 0) -> None:
    os.write(_SAIDA, (json.dumps(obj, ensure_ascii=False) + "\n").encode())
    sys.exit(rc)


def falha(codigo: str, erro: str) -> None:
    responde({"ok": False, "codigo": codigo, "erro": erro[:400]}, 1)


def caminho_modulo() -> Path:
    return Path(os.environ.get("KOEMA_VOZ_MODULO") or Path.home() / ".koema/telegram-voz/voz.py")


def modulo():
    spec = importlib.util.spec_from_file_location("koema_voz_base", caminho_modulo())
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    # O módulo reaproveitado lê a credencial do canal dele ao ser importado. Este serviço não fala com a rede:
    # tira a credencial da memória logo depois da importação.
    for nome in ("TOKEN", "API"):
        if hasattr(mod, nome):
            setattr(mod, nome, "")
    if isinstance(getattr(mod, "_E", None), dict):
        mod._E.clear()
    return mod


def motivo_importacao(e: Exception) -> str:
    # mensagem de exceção de importação traz nome de chave ou caminho, nunca valor
    dica = ""
    if isinstance(e, (KeyError, FileNotFoundError)):
        dica = ". O módulo pede configuração de outro serviço só para importar: aponte um módulo de voz separado (KOEMA_VOZ_MODULO ou voz.json)"
    return f"o módulo de voz não importou ({caminho_modulo().name}): {type(e).__name__}: {str(e)[:160]}{dica}"


def carrega():
    """O módulo, ou a recusa "modulo" (a ponte responde 503 com o motivo, em vez de falha genérica)."""
    try:
        return modulo()
    except Exception as e:
        falha("modulo", motivo_importacao(e))


def tem(pacote: str) -> bool:
    try:
        return importlib.util.find_spec(pacote) is not None
    except Exception:
        return False


def estado() -> None:
    avisos = []
    try:
        mod = modulo()
    except Exception as e:
        motivo = motivo_importacao(e)
        return responde({"ok": True, "transcrever": {"ok": False, "motivo": motivo}, "falar": {"ok": False, "motivo": motivo}, "avisos": []})
    if callable(getattr(mod, "prontidao_local", None)):
        return responde(mod.prontidao_local())
    falta_t = [p for p in ("faster_whisper",) if not tem(p)]
    falta_f = [p for p in ("kokoro_onnx", "soundfile") if not tem(p)]
    if not shutil.which("ffmpeg"):
        falta_f.append("ffmpeg (programa)")
    if not hasattr(mod, "transcrever"):
        falta_t.append("função transcrever() no módulo")
    if not hasattr(mod, "sintetizar_ogg"):
        falta_f.append("função sintetizar_ogg() no módulo")
    # Presença dos pesos: indício, não portão (o nome do modelo é detalhe interno do módulo reaproveitado).
    try:
        from huggingface_hub.constants import HF_HUB_CACHE
        if not any(Path(HF_HUB_CACHE).glob("models--*faster-whisper*/snapshots/*/model.bin")):
            avisos.append("não achei modelo de transcrição no cache local; a primeira transcrição pode falhar")
    except Exception:
        pass
    base = getattr(mod, "BASE", None)
    if base is not None and not any((Path(base) / "modelos").glob("*.onnx")):
        avisos.append("não achei o modelo de fala na pasta modelos/ do módulo; a síntese pode falhar")
    fmt = lambda falta: {"ok": not falta, "motivo": ("falta: " + ", ".join(falta)) if falta else None}
    responde({"ok": True, "transcrever": fmt(falta_t), "falar": fmt(falta_f), "avisos": avisos})


def duracao(arquivo: Path):
    try:
        from faster_whisper.audio import decode_audio
    except ImportError:
        return None  # sem o decodificador não há como medir; o teto de bytes da ponte segue valendo
    return len(decode_audio(str(arquivo), sampling_rate=16000)) / 16000


def transcrever(arquivo: str, max_s: float) -> None:
    arq = Path(arquivo)
    if not arq.is_file():
        falha("entrada", "arquivo de áudio não encontrado")
    try:
        dur = duracao(arq)
    except Exception as e:
        falha("audio", f"não consegui ler o áudio: {type(e).__name__}")
    if dur is not None and dur > max_s:
        responde({"ok": False, "codigo": "longo", "erro": f"áudio de {dur:.0f} s; o teto é {max_s:.0f} s", "duracao_s": round(dur, 1)}, 1)
    if dur is not None and dur < 0.2:
        responde({"ok": False, "codigo": "vazio", "erro": "áudio vazio ou curto demais"}, 1)
    mod = carrega()
    t = time.time()
    texto = mod.transcrever(arq)
    responde({"ok": True, "texto": texto, "duracao_s": None if dur is None else round(dur, 1), "segundos": round(time.time() - t, 2)})


def falar(saida: str) -> None:
    texto = sys.stdin.read().strip()
    if not texto:
        falha("vazio", "nada para falar")
    mod = carrega()
    if hasattr(mod, "limpar_para_fala") and not mod.limpar_para_fala(texto):
        falha("vazio", "depois de tirar a marcação não sobrou texto para falar")
    t = time.time()
    mod.sintetizar_ogg(texto, Path(saida))
    responde({"ok": True, "bytes": Path(saida).stat().st_size, "segundos": round(time.time() - t, 2)})


if __name__ == "__main__":
    a = sys.argv[1:]
    try:
        if a[:1] == ["estado"]:
            estado()
        elif a[:1] == ["transcrever"] and len(a) >= 2:
            transcrever(a[1], float(a[2]) if len(a) > 2 else 60.0)
        elif a[:1] == ["falar"] and len(a) == 2:
            falar(a[1])
        else:
            falha("uso", "uso: estado | transcrever ARQUIVO [MAX_S] | falar SAIDA.ogg")
    except SystemExit:
        raise
    except Exception as e:
        falha("erro", f"{type(e).__name__}: {str(e)[:300]}")

"""Adaptador de voz do app, sem configuração ou credencial de mensageria."""
from importlib.util import find_spec
from pathlib import Path
import re
import shutil
import subprocess

REPO_STT = "mobiuslabsgmbh/faster-whisper-large-v3-turbo"


def modelo():
    if find_spec("faster_whisper") is None:
        return None
    from huggingface_hub import try_to_load_from_cache
    peso = try_to_load_from_cache(REPO_STT, "model.bin")
    if isinstance(peso, str) and Path(peso).is_file():
        d = Path(peso).parent
        if all((d / n).is_file() for n in ("config.json", "tokenizer.json")):
            return str(d)
    return None


def prontidao_local():
    local = modelo()
    tts = bool(shutil.which("espeak-ng") and shutil.which("ffmpeg"))
    return {"ok": True,
            "transcrever": {"ok": bool(local), "motivo": None if local else "falta o checkpoint local de português no ambiente Whisper"},
            "falar": {"ok": tts, "motivo": None if tts else "faltam eSpeak NG ou FFmpeg nesta máquina"},
            "avisos": []}


def transcrever(arq):
    from faster_whisper import WhisperModel
    caminho = modelo()
    if not caminho:
        raise RuntimeError("checkpoint local de Whisper indisponível")
    motor = WhisperModel(caminho, device="cpu", compute_type="int8", cpu_threads=4, local_files_only=True)
    segmentos, _ = motor.transcribe(str(arq), language="pt", beam_size=3, condition_on_previous_text=False)
    return " ".join(s.text.strip() for s in segmentos if s.text.strip())


def limpar_para_fala(texto):
    return re.sub(r"[\x00-\x1f\x7f]+", " ", texto).strip()


def sintetizar_ogg(texto, saida):
    fala, ffmpeg = shutil.which("espeak-ng"), shutil.which("ffmpeg")
    if not fala or not ffmpeg:
        raise RuntimeError("síntese local indisponível: faltam eSpeak NG ou FFmpeg")
    wav = subprocess.run([fala, "-v", "pt-br", "--stdout", "--stdin"],
                         input=limpar_para_fala(texto).encode("utf-8"), stdout=subprocess.PIPE,
                         stderr=subprocess.DEVNULL, check=True, timeout=15).stdout
    subprocess.run([ffmpeg, "-nostdin", "-v", "error", "-f", "wav", "-i", "pipe:0",
                    "-c:a", "libopus", "-b:a", "32k", str(saida)], input=wav,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True, timeout=20)

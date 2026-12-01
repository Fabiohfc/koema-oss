#!/usr/bin/env python3
"""Grava vídeo 8-10 s da demo AvatarVivo + 3 PNG em instantes diferentes.
Uso: python3 teste/avatar_vivo_gravar.py
Requer: playwright (Python) — já instalado como binário /home/usuario/.local/bin/playwright
"""
import os
import glob
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

DEMO = Path(__file__).resolve().parent / "avatar_vivo_demo.html"
OUT_DIR = Path(os.environ.get("KOEMA_PRINTS", Path.home() / "work/koema_claude8/prints_onda16_G"))
OUT_DIR.mkdir(parents=True, exist_ok=True)
VIDEO_DST = OUT_DIR / "avatar_vivo.webm"

with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path="/usr/bin/google-chrome",
        args=["--no-sandbox", "--disable-gpu-sandbox", "--use-gl=swiftshader"],
    )
    ctx = browser.new_context(
        record_video_dir=str(OUT_DIR),
        record_video_size={"width": 1280, "height": 900},
        viewport={"width": 1280, "height": 900},
    )
    page = ctx.new_page()
    page.goto(f"file://{DEMO}", wait_until="networkidle")
    page.wait_for_timeout(2000)

    # PNG 1: parado
    page.screenshot(path=str(OUT_DIR / "avatar_vivo_01_parado.png"))

    # Trabalhando
    page.evaluate("window.__avatarVivoDemo?.setState('trabalhando')")
    page.wait_for_timeout(1500)
    page.screenshot(path=str(OUT_DIR / "avatar_vivo_02_trabalhando.png"))

    # Esperando
    page.evaluate("window.__avatarVivoDemo?.setState('esperando')")
    page.wait_for_timeout(1500)
    page.screenshot(path=str(OUT_DIR / "avatar_vivo_03_esperando.png"))

    # Dormindo até completar ~10 s
    page.evaluate("window.__avatarVivoDemo?.setState('encerrado')")
    page.wait_for_timeout(3000)

    fps = page.evaluate("window.__avatarVivoDemo?.getFPS() ?? 0")
    print(f"FPS medido: {fps}")

    ctx.close()
    browser.close()

# Renomeia vídeo gravado
webms = sorted(glob.glob(str(OUT_DIR / "*.webm")))
src = next((f for f in webms if not f.endswith("avatar_vivo.webm")), None)
if src:
    shutil.move(src, str(VIDEO_DST))
    print(f"Vídeo salvo: {VIDEO_DST}")
else:
    print("AVISO: nenhum .webm encontrado")
print(f"PNGs salvos em: {OUT_DIR}")
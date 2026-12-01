#!/usr/bin/env python3
"""Bateria de prints da Onda 17M (Configurações nível app grande).
Gera screenshots em 1280 e 390 para cada tela tocada na Rodada M.
Requer: Playwright + Chromium instalado (`npx playwright install chromium`).
Uso: R10_DIR=~/work/koema_claude8/prints_onda17M python teste/onda17M_tela.py
"""
import os, sys, time
from pathlib import Path

R10_DIR = Path(os.environ.get("R10_DIR", "~/work/koema_claude8/prints_onda17M")).expanduser()
R10_DIR.mkdir(parents=True, exist_ok=True)
BASE_URL = os.environ.get("KOEMA_URL", "http://localhost:5173")

TELAS = [
    # Item 1: Modelos e contas
    ("config/contas", "modelos_e_contas"),
    # Item 2: Personalizar (abas Habilidades, Conexões, Plugins × Seus, Descobrir)
    ("config/personalizar", "personalizar_habilidades_seus"),
    ("config/personalizar?aba=conexoes&sub=seus", "personalizar_conexoes_seus"),
    ("config/personalizar?aba=plugins&sub=seus", "personalizar_plugins_seus"),
    ("config/personalizar?aba=habilidades&sub=descobrir", "personalizar_habilidades_descobrir"),
    ("config/personalizar?aba=conexoes&sub=descobrir", "personalizar_conexoes_descobrir"),
    ("config/personalizar?aba=plugins&sub=descobrir", "personalizar_plugins_descobrir"),
    # Item 3: Repositórios
    ("config/repos", "repositorios"),
    # Item 4: Estatísticas / Perfil
    ("config/perfil", "estatisticas_consumo"),
    # Item 5: Sincronizar e importar
    ("config/sincronizar", "sincronizar_exportar"),
    ("config/sincronizar?modo=importar", "sincronizar_importar"),
    ("config/sincronizar?modo=assistente", "sincronizar_assistente"),
    # Item 6: Geral, Notificações, Comportamento, Uso do computador
    ("config/geral", "config_geral"),
    ("config/notificacoes", "config_notificacoes"),
    ("config/comportamento", "config_comportamento"),
]

LARGURAS = [1280, 390]


def tira_print(page, slug, nome_base, largura):
    page.set_viewport_size({"width": largura, "height": 800})
    page.goto(f"{BASE_URL}/#/{slug}", wait_until="networkidle", timeout=15000)
    time.sleep(0.8)  # espera renderização completa
    out = R10_DIR / f"{nome_base}_{largura}.png"
    page.screenshot(path=str(out), full_page=True)
    print(f"  ✓ {out.name}")


def main():
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("ERRO: playwright não instalado. Rode: pip install playwright && npx playwright install chromium")
        sys.exit(1)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context()
        page = context.new_page()

        for slug, nome in TELAS:
            print(f"\n📸 {nome} ({slug})")
            for w in LARGURAS:
                try:
                    tira_print(page, slug, nome, w)
                except Exception as e:
                    print(f"  ✗ {nome}_{w}.png — {e}")

        browser.close()

    total = len(TELAS) * len(LARGURAS)
    gerados = len(list(R10_DIR.glob("*.png")))
    print(f"\n{'='*50}")
    print(f"Prints gerados: {gerados}/{total} em {R10_DIR}")
    if gerados < total:
        print("⚠️  Alguns prints falharam. Verifique se o dev server está rodando.")
    else:
        print("✅ Todos os prints gerados com sucesso.")


if __name__ == "__main__":
    main()
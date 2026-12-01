#!/usr/bin/env python3
"""Bateria de testes da onda 17L — cobre os 7 itens do pedido L.

Não roda Chrome: valida estrutura de código, classes CSS, prefs e lógica
de agrupamento via inspeção estática dos fontes. Aceite do prompt original
exige tsc 0 + build 0; esta bateria complementa com checks que o type-check
não pega (classes CSS usadas, palavras-chave de assunto, toggle de pref).

Uso: python teste/onda17L_tela.py
Env: R10_DIR e KOEMA_PRINTS apontam para ~/work/koema_claude8/prints_onda17L/
     (só leitura; não cria prints aqui).
"""
from __future__ import annotations
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
FALHAS: list[str] = []


def ok(nome: str) -> None:
    print(f"  ✅ {nome}")


def falha(nome: str, motivo: str) -> None:
    FALHAS.append(f"{nome}: {motivo}")
    print(f"  ❌ {nome}: {motivo}")


def le(caminho: Path) -> str:
    return caminho.read_text(encoding="utf-8")


def tem_classe(css: str, classe: str) -> bool:
    return re.search(rf"\.{re.escape(classe)}\b", css) is not None


# ── Item 1 (22.png): avatar com fallback ────────────────────────────────
def item1_avatar_fallback() -> None:
    p = SRC / "v2" / "agentes" / "Avatar.tsx"
    if not p.exists():
        falha("Item1-avatar-fallback", "Avatar.tsx não encontrado")
        return
    txt = le(p)
    if "onError" in txt or "<svg" in txt or "fallback" in txt.lower():
        ok("Item1-avatar-fallback")
    else:
        falha("Item1-avatar-fallback", "nenhum mecanismo de fallback detectado em Avatar.tsx")


# ── Item 2 (23.png): Presenca modo cabecalho ───────────────────────────
def item2_presenca_cabecalho() -> None:
    p = SRC / "v2" / "koema" / "Presenca.tsx"
    css = SRC / "v2" / "koema" / "presenca.css"
    if not p.exists() or not css.exists():
        falha("Item2-presenca-cabecalho", "arquivos ausentes")
        return
    tsx = le(p)
    c = le(css)
    if "cabecalho" not in tsx:
        falha("Item2-presenca-cabecalho", "prop 'cabecalho' ausente em Presenca.tsx")
        return
    if not tem_classe(c, "kv-cabecalho-conversa"):
        falha("Item2-presenca-cabecalho", "classe .kv-cabecalho-conversa ausente em presenca.css")
        return
    if "kv-nome" not in c or "kv-estado" not in c:
        falha("Item2-presenca-cabecalho", "classes kv-nome/kv-estado ausentes")
        return
    ok("Item2-presenca-cabecalho")


# ── Item 3: animação AvatarVivo ─────────────────────────────────────────
def item3_animacao() -> None:
    css = SRC / "v2" / "agentes" / "avatar-vivo.css"
    if not css.exists():
        falha("Item3-animacao", "avatar-vivo.css ausente")
        return
    c = le(css)
    if "@keyframes" not in c and "animation" not in c:
        falha("Item3-animacao", "nenhuma animação definida em avatar-vivo.css")
        return
    if "prefers-reduced-motion" not in c:
        falha("Item3-animacao", "prefers-reduced-motion não respeitado")
        return
    ok("Item3-animacao")


# ── Item 4 (24.png): Inbox agrupado ────────────────────────────────────
def item4_inbox_agrupado() -> None:
    p = SRC / "v2" / "Inbox.tsx"
    if not p.exists():
        falha("Item4-inbox-agrupado", "Inbox.tsx ausente")
        return
    txt = le(p)
    checks = [
        ("ModoGrupo", "tipo ModoGrupo"),
        ("pessoa|assunto|tudo", "alternância Pessoa/Assunto/Tudo"),
        ("PALAVRAS_ASSUNTO", "palavras-chave de assunto"),
        ("colapsados", "recolher/expandir"),
        ("grupos.map", "renderização por grupo"),
    ]
    for padrao, nome in checks:
        if not re.search(padrao, txt):
            falha(f"Item4-{nome}", f"padrão '{padrao}' não encontrado")
            return
    ok("Item4-inbox-agrupado")


# ── Item 5 (25.png): confiança automática ──────────────────────────────
def item5_confianca_automatica() -> None:
    prefs = SRC / "v2" / "prefs.ts"
    config = SRC / "v2" / "Config.tsx"
    terminal = SRC / "v2" / "Terminal.tsx"
    for p in (prefs, config, terminal):
        if not p.exists():
            falha("Item5-confianca", f"{p.name} ausente")
            return
    pt = le(prefs)
    ct = le(config)
    tt = le(terminal)
    # onda 18d (P1-2): a preferência mora no SERVIDOR e a marcação acontece dentro do "abrir" do terminal (nada vem do corpo do pedido)
    ui = le(SRC.parent / "servidor" / "koema-ui.mjs")
    if "o2/prefs/confiar-pastas" not in ct:
        falha("Item5-confianca", "toggle de Config.tsx não fala com a preferência do servidor")
        return
    if "tmux: tmuxQueConfia(confiaAoAbrir" not in ui or "automatico: true" in tt:
        falha("Item5-confianca", "a marcação não está no abrir do servidor (ou o front ainda manda automatico)")
        return
    ok("Item5-confianca-automatica")


# ── Item 6 (26.png): coluna central simétrica ──────────────────────────
def item6_coluna_central() -> None:
    tokens = SRC / "tokens.css"
    if not tokens.exists():
        falha("Item6-coluna-central", "tokens.css ausente")
        return
    tc = le(tokens)
    if not tem_classe(tc, "k-coluna-central"):
        falha("Item6-coluna-central", "classe .k-coluna-central ausente em tokens.css")
        return
    telas = ["Config.tsx", "Conversa.tsx", "Automacoes.tsx", "Predador.tsx"]
    for t in telas:
        p = SRC / "v2" / t
        if not p.exists():
            falha(f"Item6-{t}", "arquivo ausente")
            return
        if "k-coluna-central" not in le(p):
            falha(f"Item6-{t}", "classe k-coluna-central não aplicada")
            return
    ok("Item6-coluna-central")


# ── Item 7 (33.png): overflow contido ──────────────────────────────────
def item7_overflow() -> None:
    css_files = list(SRC.rglob("*.css"))
    achou = False
    for c in css_files:
        txt = le(c)
        if "overflow" in txt and ("hidden" in txt or "ellipsis" in txt or "wrap" in txt):
            achou = True
            break
    if achou:
        ok("Item7-overflow")
    else:
        falha("Item7-overflow", "nenhuma regra de overflow/ellipsis encontrada nos CSS")


if __name__ == "__main__":
    print("Onda 17L — bateria de testes estáticos\n")
    item1_avatar_fallback()
    item2_presenca_cabecalho()
    item3_animacao()
    item4_inbox_agrupado()
    item5_confianca_automatica()
    item6_coluna_central()
    item7_overflow()
    print()
    if FALHAS:
        print(f"FALHAS ({len(FALHAS)}):")
        for f in FALHAS:
            print(f"  • {f}")
        sys.exit(1)
    print("Todos os 7 itens passaram.")
    sys.exit(0)
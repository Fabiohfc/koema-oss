"""Onda 18b · avatar da Koema no topo da lateral: primeiro quadro ao abrir (imagem certa, nunca quebrada), ícone de 28 px com espaço até
"em silêncio" em 1280 e 390, e um webm de 4 s do avatar (quadros capturados do Chrome sem janela, montados com ffmpeg, ampliados 8x)."""
import os, subprocess, shutil
import ensaio_tela as T

GEOM = """() => { const a = [...document.querySelectorAll('aside .kv-compacta .kv-avatar')].find((x) => x.offsetParent), t = a && a.closest('.kv-compacta').querySelector('.kv-status');
  if (!a || !t) return null; const r = a.getBoundingClientRect(), s = t.getBoundingClientRect();
  const img = a.querySelector('img'), c = a.querySelector('canvas'), q = a.querySelector('.kv-avatar-quadro'), vivo = { width: q.offsetWidth, height: q.offsetHeight };
  return { av: [r.left, r.top, r.width, r.height], vivo: [vivo.width, vivo.height], texto: [s.left, s.width], folga: s.left - r.right,
    img: img ? { completa: img.complete, largura: img.naturalWidth } : null, canvas: !!c, pronto: a.querySelector('.av-pronto') != null }; }"""

def confere_lateral(pg, rotulo):
    g = pg.evaluate(GEOM)
    T.confere(f"{rotulo}: avatar é ícone de 28x28 (nem cortado nem esticado)", g and round(g["av"][2]) == 28 and round(g["av"][3]) == 28 and round(g["vivo"][0]) == 28 and round(g["vivo"][1]) == 28, g)
    T.confere(f"{rotulo}: texto começa depois do avatar, com pelo menos 6 px de espaço", g and g["folga"] >= 6, g and g["folga"])
    T.confere(f"{rotulo}: a imagem não está quebrada", g and (g["img"] is None or not g["img"]["completa"] or g["img"]["largura"] > 0), g and g["img"])
    return g

with T.ensaio("onda18b_lateral") as e:
    pg = e.pg; OUT = os.environ.get("KOEMA_PRINTS")
    # primeiro quadro: página nova, foto assim que o avatar existe (antes de a textura do WebGL subir)
    novo = e.ctx.new_page(); novo.set_viewport_size({"width": 1280, "height": 820})
    novo.goto(e.B + "/#/", wait_until="commit"); novo.wait_for_selector("aside .kv-compacta .av-vivo", timeout=15000)
    novo.screenshot(path=f"{OUT}/onda18b_lateral_primeiro_quadro_1280.png", clip={"x": 0, "y": 0, "width": 260, "height": 44})
    g = confere_lateral(novo, "1280 primeiro quadro")
    T.confere("primeiro quadro: já há imagem (estática enquanto a animação carrega, ou o canvas pronto)", g and (g["pronto"] or (g["img"] is not None)), g)
    novo.wait_for_timeout(1500)
    T.confere("depois de carregar: animação WebGL pronta (canvas) e a imagem estática saiu", novo.evaluate("() => !!document.querySelector('aside .kv-compacta .av-pronto canvas') && !document.querySelector('aside .kv-compacta img')"))
    confere_lateral(novo, "1280 carregado")
    novo.screenshot(path=f"{OUT}/onda18b_lateral_carregada_1280.png", clip={"x": 0, "y": 0, "width": 260, "height": 44})
    # 4 s de quadros do avatar, ampliados no ffmpeg
    pasta = os.path.join(e.PR, "quadros"); os.makedirs(pasta, exist_ok=True)
    caixa = novo.locator("aside .kv-compacta .kv-avatar").bounding_box(); clip = {"x": caixa["x"] - 2, "y": caixa["y"] - 2, "width": 120, "height": caixa["height"] + 4}
    import time; t0 = time.time(); n = 0
    while time.time() - t0 < 4.0:
        novo.screenshot(path=f"{pasta}/q{n:04d}.png", clip=clip); n += 1
    fps = max(1, round(n / (time.time() - t0)))
    webm = f"{OUT}/onda18b_lateral_avatar_4s.webm"
    r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(fps), "-i", f"{pasta}/q%04d.png", "-vf", "scale=iw*8:ih*8:flags=neighbor", "-c:v", "libvpx-vp9", "-pix_fmt", "yuv420p", webm], capture_output=True, text=True)
    T.confere(f"webm de 4 s gravado ({n} quadros, {fps} q/s)", r.returncode == 0 and os.path.getsize(webm) > 0, r.stderr[:200])
    diferentes = len({open(f"{pasta}/q{i:04d}.png", "rb").read() for i in range(n)})
    T.confere("o avatar se mexe: os quadros não são todos iguais", diferentes > n // 3, f"{diferentes} quadros distintos de {n}")
    novo.close()
    # Electron (user agent simulado no Chrome): sem WebGL, imagem do personagem carregada e se mexendo em CSS
    el = e.ctx.new_page(); el.set_viewport_size({"width": 1280, "height": 820})
    e.ctx.new_cdp_session(el).send("Emulation.setUserAgentOverride", {"userAgent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/138.0 Electron/37.2.0 Safari/537.36"})
    el.goto(e.B + "/#/"); el.wait_for_selector("aside .kv-compacta .av-vivo", timeout=15000); el.wait_for_timeout(1200)
    g = confere_lateral(el, "Electron 1280")
    T.confere("Electron: sem canvas, imagem carregada (naturalWidth > 0)", g and not g["canvas"] and g["img"] and g["img"]["largura"] > 0, g)
    el.screenshot(path=f"{OUT}/onda18b_lateral_electron_1280.png", clip={"x": 0, "y": 0, "width": 260, "height": 44})
    qs = []
    for i in range(12): qs.append(el.screenshot(clip=clip)); el.wait_for_timeout(250)
    T.confere("Electron: o avatar se mexe em CSS (quadros diferentes)", len(set(qs)) > 4, len(set(qs)))
    el.close()
    # 390: a lateral abre por cima; mesmo ícone, mesma folga
    pg.set_viewport_size({"width": 390, "height": 844}); pg.goto(e.B + "/#/"); pg.wait_for_timeout(1500)
    pg.get_by_role("button", name="Abrir menu").first.click(); pg.wait_for_timeout(800)
    confere_lateral(pg, "390")
    pg.screenshot(path=f"{OUT}/onda18b_lateral_390.png", clip={"x": 0, "y": 0, "width": 330, "height": 44})
    pg.set_viewport_size({"width": 1280, "height": 820})
T.fim()

# Portão de bake-off das baterias de tela (onda de tela 1): régua única, lida por todas.
# Recusa se existe processo `--alias bench` OU se alguma fila VIVA (há um `fila.sh` rodando na pasta dela) tem rodada em curso.
# Fila viva passa quando a última linha do `fila.log` diz "aguardando" ou "espera" (parada no portão dela ou esperando outra fila) ou é o
# fecho da rodada anterior ("nota:", "FIM", "PAUSA"): rodada em curso tem sempre a bancada no ar, que é o primeiro sinal conferido.
# Fila sem processo (terminada) não conta. Antes: a régua lia uma fila só, que terminou e nunca mais escreveria "aguardando".
import glob, os, subprocess, sys
def motivo():
    bancada = subprocess.run(["pgrep", "-f", "--", "--alias benc[h]"], capture_output=True, text=True).stdout.split()
    if bancada: return f"bancada no ar (pid {bancada})"
    vivas = set()
    for pid in subprocess.run(["pgrep", "-f", r"fila\.sh"], capture_output=True, text=True).stdout.split():
        try: vivas.add(os.path.realpath(os.readlink(f"/proc/{pid}/cwd")))
        except OSError: pass
    for log in sorted(glob.glob(os.path.expanduser("~/work/bakeoff_*/fila.log"))):
        if os.path.realpath(os.path.dirname(log)) not in vivas: continue
        ultima = (open(log, errors="replace").read().strip().splitlines() or [""])[-1]
        # entre duas rodadas a fila fica no portão dela sem escrever nada (a máquina já está calma): a última linha é a nota ou o fim da rodada anterior
        if not any(x in ultima for x in ("aguardando", "espera", "nota:", "FIM", "PAUSA")): return f"rodada em curso em {os.path.basename(os.path.dirname(log))}: {ultima[:80]}"
    return None
def confere():
    m = motivo()
    if m: sys.exit(f"bake-off ocupado ({m}): espere e rode de novo")
if __name__ == "__main__": m = motivo(); print(m or "livre"); sys.exit(1 if m else 0)

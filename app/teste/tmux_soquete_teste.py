# Onda de tela 1 · prova da correção do incidente de 13/11/2026: com a pasta do soquete INEXISTENTE, os ajudantes de tmux dos testes e o
# script da prévia RECUSAM, sem chamar o tmux (antes, por TMUX_TMPDIR, o tmux 3.6 caía no servidor padrão de quem roda).
# Não derruba nem toca servidor nenhum: um `tmux` de MENTIRA vai na frente do PATH e só anota com que argumentos foi chamado.
# Uso: python3 teste/tmux_soquete_teste.py
import os, shutil, subprocess, sys, tempfile
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
T = tempfile.mkdtemp(prefix="tmux_soquete_"); LOG = f"{T}/chamadas.log"; falhas = []
def confere(nome, ok, info=""):
    print(("ok   " if ok else "FALHA"), nome, ("-> " + str(info)) if info != "" else "", flush=True); ok or falhas.append(nome)
os.makedirs(f"{T}/bin"); open(f"{T}/bin/tmux", "w").write(f'#!/bin/sh\necho "$@" >> {LOG}\nexit 1\n'); os.chmod(f"{T}/bin/tmux", 0o755)
os.environ["PATH"] = f"{T}/bin:" + os.environ["PATH"]; os.environ["R10_TMUX_DIR"] = f"{T}/tx"
chamadas = lambda: open(LOG).read().splitlines() if os.path.exists(LOG) else []
sys.path.insert(0, f"{RAIZ}/teste"); import tmux_ensaio as TX
TX.tmux("list-sessions")
confere("tmux_ensaio: com a pasta no lugar, a chamada sai pelo soquete explícito (-S <soquete do ensaio>)", chamadas() == [f"-S {TX.SOQUETE} list-sessions"], chamadas())
shutil.rmtree(f"{T}/tx"); antes = len(chamadas())
r = TX.tmux("kill-server"); r2 = TX.derruba()
confere("tmux_ensaio: sem a pasta do soquete, kill-server é RECUSADO e o tmux nem é chamado", r.returncode == 97 and "recusado" in r.stderr and len(chamadas()) == antes, [r.returncode, chamadas()[antes:]])
confere("tmux_ensaio: nenhuma chamada do ensaio usa TMUX_TMPDIR", "TMUX_TMPDIR" not in TX._limpo and r2 is True)
p = subprocess.run(["bash", "teste/previa_tela1.sh", "estado"], cwd=RAIZ, capture_output=True, text=True, env={**os.environ, "KOEMA_PREVIA_DIR": f"{T}/previa_que_nao_existe"})
confere("previa_tela1.sh: com a pasta da prévia inexistente, o script não chama o tmux", len(chamadas()) == antes and p.returncode == 0, [p.returncode, chamadas()[antes:], p.stderr[:120]])
fonte = "".join(open(f"{RAIZ}/teste/{n}", encoding="utf-8").read() for n in ("tmux_ensaio.py", "rodada6.py", "previa_tela1.sh", "controle_total_teste.mjs", "onda2_teste.mjs"))
import re
soltos = [l.strip()[:110] for l in fonte.splitlines() if "kill-server" in l and not l.lstrip().startswith(("#", "//")) and "-S" not in l and "derrubou" not in l and not re.search(r"\btx kill-server|tmux\(\"kill-server\"\)|x\(\['kill-server'\]\)|tmuxDoTeste\(\['kill-server'\]|c\.manda\(", l)]
confere("nenhum kill-server dos testes sai sem passar por um ajudante de soquete explícito", soltos == [], soltos)
shutil.rmtree(T, ignore_errors=True)
print(f"\n{len(falhas)} falha(s)"); sys.exit(1 if falhas else 0)

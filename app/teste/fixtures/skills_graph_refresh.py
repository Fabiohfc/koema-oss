#!/usr/bin/env python3
r"""SessionStart hook: regenerate the skill co-dependency graph ONLY when the
skill set changed (new SKILL.md via `git pull`, edited body, etc.).

Cheap guard: signature = count + newest mtime of every SKILL.md under the repo
clone and the installed skills. If it matches the stored signature and the json
exists, do nothing (fast). Otherwise re-run skills_codep_graph.py --apply and
store the new signature. Keeps the connection chain fed without paying the full
2268-node rebuild on every boot.
"""
import os, glob, sys, subprocess

IDX = os.path.join(os.path.expanduser("~"), ".claude", "koema-index")
GEN = os.path.join(IDX, "skills_codep_graph.py")
SIG = os.path.join(IDX, ".skills_sig")
CODEP = os.path.join(os.path.expanduser("~"), ".claude", "koema-memory", "skills_codep.json")
ROOTS = [os.path.join(os.path.expanduser("~"), "Documents", "Antigravity", "KOEMA", ".agent", "skills"),
         os.path.join(os.path.expanduser("~"), ".claude", "skills")]

def signature():
    n, newest = 0, 0.0
    for root in ROOTS:
        for p in glob.glob(os.path.join(root, "**", "SKILL.md"), recursive=True):
            try:
                m = os.path.getmtime(p)
            except OSError:
                continue
            n += 1
            if m > newest:
                newest = m
    return f"{n}:{newest:.0f}"

WRITER_ID = "64209b5ea8d4cd0a"   # maquina-a Fedora (D472)

def writer_node():
    """D55 (25-10-2026): so o Windows do maquina-a regenera o grafo. maquina-a e maquina-b regenerando
    os mesmos _familia_* geravam copias de conflito no Syncthing. KOEMA_HUB_WRITER=1/0 forca."""
    env = os.environ.get("KOEMA_HUB_WRITER")
    if env in ("0", "1"):
        return env == "1"
    # D472 (12-11-2026): o Windows do maquina-a acabou; o unico escritor e o maquina-a Fedora, reconhecido
    # pelo sha256 do /etc/machine-id (so o prefixo do hash fica aqui, nunca o id). Qualquer
    # outro no (maquina-b, Windows) recusa. Hostname nao serve: aqui ele vem vazio/IP.
    try:
        import hashlib
        with open("/etc/machine-id", "rb") as f:
            return hashlib.sha256(f.read().strip()).hexdigest()[:16] == WRITER_ID
    except OSError:
        return False

def main():
    if not writer_node():
        print("skills graph: regenera so no maquina-a (D55)")
        return
    force = "--force" in sys.argv
    sig = signature()
    old = ""
    if os.path.exists(SIG):
        try:
            old = open(SIG, encoding="utf-8").read().strip()
        except OSError:
            pass
    if not force and sig == old and os.path.exists(CODEP):
        print(f"skills graph fresh ({sig})")
        return
    r = subprocess.run([sys.executable, GEN, "--apply"], capture_output=True, text=True, timeout=120)
    sys.stdout.write(r.stdout)
    if r.returncode == 0:
        with open(SIG, "w", encoding="utf-8") as f:
            f.write(sig)
        print(f"skills graph regenerated ({sig})")
    else:
        sys.stderr.write(r.stderr[:500])

if __name__ == "__main__":
    main()

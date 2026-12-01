# Servidor tmux PRÓPRIO dos testes (rodada 10, correção). Incidente: a produção do dono lista as sessões do servidor tmux padrão e mostrou
# uma sessão `r10fora-…` de teste. Agora a ponte de ensaio (KOEMA_UI_DADOS) e os testes falam só com o servidor desta pasta (TMUX_TMPDIR);
# o servidor padrão é apenas fotografado (antes/depois) para provar que não ganhou nada. `derruba()` é `kill-server` DESTE soquete, nunca do padrão.
import os, re, subprocess
# pasta curta de propósito: caminho de soquete tem teto de ~107 bytes
DIR = os.environ.get("R10_TMUX_DIR", "/tmp/claude-1000/-home-usuario/6d9fc74d-e7f7-4902-a4c1-718a722acca3/scratchpad/tx")
SOQUETE = f"{DIR}/tmux-{os.getuid()}/default"
assert len(SOQUETE.encode()) <= 100 and os.path.realpath(DIR) not in ("/tmp", os.path.realpath(os.environ.get("TMUX_TMPDIR", "/tmp"))), "pasta do tmux de ensaio longa demais ou igual à do servidor padrão"
os.makedirs(os.path.dirname(SOQUETE), mode=0o700, exist_ok=True)  # a pasta do soquete nasce aqui (0700), antes de qualquer chamada
AMB = {"KOEMA_UI_TMUX_DIR": DIR}  # entra no ambiente da ponte de ensaio
_limpo = {k: v for k, v in os.environ.items() if k not in ("TMUX", "TMUX_TMPDIR")}
DE_TESTE = re.compile(r"kapp-teste-|r10fora-|r10c-")

def tmux(*a):
    """tmux do ENSAIO (servidor próprio), SEMPRE pelo soquete explícito (-S). Nunca por TMUX_TMPDIR: com a pasta inexistente o tmux 3.6 cai
    no servidor PADRÃO de quem roda (um kill-server derrubou as sessões do dono em 13/11/2026). Sem a pasta do soquete, recusa sem chamar o tmux."""
    if not os.path.isdir(os.path.dirname(SOQUETE)): return subprocess.CompletedProcess(["tmux", *a], 97, "", "recusado: a pasta do soquete do ensaio não existe; não falo com o servidor padrão")
    return subprocess.run(["tmux", "-S", SOQUETE, *a], capture_output=True, text=True, env=_limpo)
def sessoes():
    return set(tmux("list-sessions", "-F", "#{session_name}").stdout.split())
def padrao():
    """Retrato do servidor PADRÃO (só leitura: list-sessions). Nada além disso é feito nele."""
    return set(subprocess.run(["tmux", "list-sessions", "-F", "#{session_name}"], capture_output=True, text=True, env=_limpo).stdout.split())
def ganhou(antes):
    """O que o servidor padrão ganhou desde o retrato `antes`: (sessões com nome de teste, todas as novas). Outro agente pode abrir a dele no meio."""
    novas = padrao() - antes
    return sorted(x for x in novas if DE_TESTE.match(x)), sorted(novas)
def derruba():
    """Encerra o servidor tmux do ensaio (só o deste soquete) e devolve True se ele não responde mais."""
    tmux("kill-server")
    return tmux("list-sessions").returncode != 0

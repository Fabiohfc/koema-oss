"""Koema · CLI-Anything como MCP (stdio), só biblioteca padrão.

O CLI-Anything (HKUDS, Apache-2.0) não traz servidor MCP: é um método (HARNESS.md + comandos) que um agente segue para escrever uma
CLI Click "agent-native" para um sistema, mais o catálogo do CLI-Hub. Este adaptador expõe isso à ponte da Koema:
  hub_listar   catálogo embarcado (registry.json), filtro por texto/categoria
  metodo       o texto do método (HARNESS.md ou um dos comandos do plugin), para o agente seguir
  criar_cli    esqueleto de uma CLI no layout do HARNESS.md, em <dados>/clis/<nome>/agent-harness, com o SKILL.md gerado por análise estática
  listar_clis  as CLIs já criadas nesta máquina
  rodar_cli    roda uma CLI criada (com o Python embarcado). A ponte só chama depois da aprovação do dono.
Dados só em KOEMA_CLI_ANYTHING_DADOS. Nada aqui instala pacote, baixa ou abre rede.
"""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
PLUGIN = AQUI / "cli-anything" / "plugin"
REGISTRO = AQUI / "cli-anything" / "registry.json"
DADOS = Path(os.environ.get("KOEMA_CLI_ANYTHING_DADOS") or (Path.home() / ".koema" / "predador" / "cli-anything"))
CLIS = DADOS / "clis"
VERSAO = "0.4.0+34f5195"
NOME = re.compile(r"^[a-z][a-z0-9_]{1,39}$")
METODOS = {"harness": "HARNESS.md", "cli-anything": "commands/cli-anything.md", "refine": "commands/refine.md",
           "test": "commands/test.md", "validate": "commands/validate.md", "list": "commands/list.md"}

FERRAMENTAS = [
    {"name": "hub_listar", "description": "Lista as CLIs do catálogo CLI-Hub embarcado (nome, categoria, o que exige, como instala).",
     "inputSchema": {"type": "object", "properties": {"busca": {"type": "string"}, "categoria": {"type": "string"}}}},
    {"name": "metodo", "description": "Devolve o método do CLI-Anything para montar uma CLI de um sistema (HARNESS.md ou um comando do plugin).",
     "inputSchema": {"type": "object", "properties": {"parte": {"type": "string", "enum": list(METODOS)}}}},
    {"name": "criar_cli", "description": "Cria o esqueleto de uma CLI agent-native (Click, --json) no layout do HARNESS.md e gera o SKILL.md.",
     "inputSchema": {"type": "object", "required": ["nome", "descricao"], "properties": {
         "nome": {"type": "string", "description": "minúsculas, dígitos e _ (2 a 40)"}, "descricao": {"type": "string"}}}},
    {"name": "listar_clis", "description": "Lista as CLIs criadas nesta máquina.", "inputSchema": {"type": "object", "properties": {}}},
    {"name": "rodar_cli", "description": "Roda uma CLI criada com os argumentos dados (executa código: exige aprovação do dono na Koema).",
     "inputSchema": {"type": "object", "required": ["nome"], "properties": {"nome": {"type": "string"},
                     "args": {"type": "array", "items": {"type": "string"}}}}},
]


def texto(obj):
    return {"content": [{"type": "text", "text": obj if isinstance(obj, str) else json.dumps(obj, ensure_ascii=False, indent=1)}]}


def nome_valido(nome):
    if not isinstance(nome, str) or not NOME.match(nome):
        raise ValueError("nome inválido: use minúsculas, dígitos e _ (2 a 40, começando por letra)")
    return nome


def hub_listar(a):
    clis = json.loads(REGISTRO.read_text(encoding="utf-8"))["clis"]
    busca, cat = str(a.get("busca") or "").lower(), str(a.get("categoria") or "").lower()
    achou = [c for c in clis if (not cat or c.get("category", "").lower() == cat)
             and (not busca or busca in " ".join(str(c.get(k, "")) for k in ("name", "display_name", "description", "category")).lower())]
    return {"total": len(achou), "clis": [{k: c.get(k) for k in ("name", "display_name", "category", "description", "requires", "install_cmd", "entry_point")} for c in achou[:80]]}


def metodo(a):
    parte = a.get("parte") or "harness"
    if parte not in METODOS:
        raise ValueError("parte desconhecida")
    return (PLUGIN / METODOS[parte]).read_text(encoding="utf-8")


CLI_PY = '''"""cli-anything-{nome}: {descricao}"""
import json
import click


@click.group()
@click.option("--json", "como_json", is_flag=True, help="Saída em JSON para agentes.")
@click.pass_context
def cli(ctx, como_json):
    """{descricao}"""
    ctx.obj = {{"json": como_json}}


@cli.command()
@click.pass_context
def info(ctx):
    """Mostra o que esta CLI cobre."""
    dado = {{"cli": "cli-anything-{nome}", "descricao": {descricao_repr}, "comandos": sorted(cli.commands)}}
    click.echo(json.dumps(dado, ensure_ascii=False) if ctx.obj["json"] else "\\n".join(f"{{k}}: {{v}}" for k, v in dado.items()))


def main():
    cli()


if __name__ == "__main__":
    main()
'''


def criar_cli(a):
    nome = nome_valido(a.get("nome"))
    descricao = " ".join(str(a.get("descricao") or "").split())[:300]
    if len(descricao) < 3:
        raise ValueError("descreva o sistema (3 a 300 caracteres)")
    raiz = CLIS / nome / "agent-harness"
    if raiz.exists():
        raise ValueError(f"a CLI {nome} já existe")
    pacote = raiz / "cli_anything" / nome
    for d in (pacote / "core", pacote / "utils", pacote / "tests"):
        d.mkdir(parents=True)
    arquivos = {
        raiz / f"{nome.upper()}.md": f"# {nome}\n\n{descricao}\n\nAnálise e SOP: siga o HARNESS.md (ferramenta `metodo`).\n",
        raiz / "setup.py": ("from setuptools import setup, find_namespace_packages\n\nsetup(name=\"cli-anything-%s\", version=\"0.1.0\", "
                            "packages=find_namespace_packages(include=[\"cli_anything.*\"]), install_requires=[\"click>=8\"],\n"
                            "      entry_points={\"console_scripts\": [\"cli-anything-%s=cli_anything.%s.%s_cli:main\"]})\n") % (nome, nome, nome, nome),
        pacote / "__init__.py": "", pacote / "core" / "__init__.py": "", pacote / "utils" / "__init__.py": "",
        pacote / "__main__.py": f"from cli_anything.{nome}.{nome}_cli import main\n\nmain()\n",
        pacote / "README.md": f"# cli-anything-{nome}\n\n{descricao}\n\n    python -m cli_anything.{nome} --json info\n",
        pacote / f"{nome}_cli.py": CLI_PY.format(nome=nome, descricao=descricao.replace('"', "'"), descricao_repr=repr(descricao)),
        pacote / "tests" / "TEST.md": "# Plano de teste\n\nA preencher seguindo o HARNESS.md.\n",
    }
    for caminho, conteudo in arquivos.items():
        caminho.write_text(conteudo, encoding="utf-8")
    (pacote / "utils" / "repl_skin.py").write_text((PLUGIN / "repl_skin.py").read_text(encoding="utf-8"), encoding="utf-8")
    sys.path.insert(0, str(PLUGIN))
    import skill_generator  # do próprio plugin: lê o código por AST, não executa a CLI
    skill = skill_generator.generate_skill_file(str(raiz), str(CLIS / nome / "SKILL.md"))
    return {"criada": nome, "pasta": str(raiz), "skill": skill,
            "arquivos": sorted(str(p.relative_to(raiz)) for p in raiz.rglob("*") if p.is_file())}


def listar_clis(_a):
    if not CLIS.is_dir():
        return {"clis": []}
    return {"clis": [{"nome": d.name, "pasta": str(d / "agent-harness"), "skill": (d / "SKILL.md").is_file()}
                     for d in sorted(CLIS.iterdir()) if (d / "agent-harness").is_dir()]}


def rodar_cli(a):
    nome = nome_valido(a.get("nome"))
    args = a.get("args") or []
    if not isinstance(args, list) or not all(isinstance(x, str) for x in args) or len(args) > 40:
        raise ValueError("args deve ser lista de textos (até 40)")
    raiz = CLIS / nome / "agent-harness"
    if not raiz.is_dir():
        raise ValueError(f"a CLI {nome} não existe")
    env = {k: v for k, v in os.environ.items() if not re.search(r"KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH", k, re.I)}
    env["PYTHONPATH"] = str(raiz)
    r = subprocess.run([sys.executable, "-I", "-c", f"import sys; sys.path.insert(0, {str(raiz)!r}); "
                        f"sys.argv[0] = 'cli-anything-{nome}'; from cli_anything.{nome}.{nome}_cli import main; main()", *args],
                       cwd=str(raiz), env=env, capture_output=True, text=True, timeout=60)
    return {"codigo": r.returncode, "saida": r.stdout[-20000:], "erro": r.stderr[-8000:]}


ACOES = {"hub_listar": hub_listar, "metodo": metodo, "criar_cli": criar_cli, "listar_clis": listar_clis, "rodar_cli": rodar_cli}


def responder(msg):
    metodo_rpc, ident = msg.get("method"), msg.get("id")
    if ident is None:
        return None  # notificação
    if metodo_rpc == "initialize":
        versao = (msg.get("params") or {}).get("protocolVersion") or "2025-06-18"
        res = {"protocolVersion": versao, "capabilities": {"tools": {}},
               "serverInfo": {"name": "koema-cli-anything", "version": VERSAO}}
    elif metodo_rpc == "ping":
        res = {}
    elif metodo_rpc == "tools/list":
        res = {"tools": FERRAMENTAS}
    elif metodo_rpc == "tools/call":
        p = msg.get("params") or {}
        acao = ACOES.get(p.get("name"))
        if not acao:
            return {"jsonrpc": "2.0", "id": ident, "error": {"code": -32602, "message": "ferramenta desconhecida"}}
        try:
            res = texto(acao(p.get("arguments") or {}))
        except Exception as erro:  # erro da ferramenta volta como resultado, como o MCP pede
            res = {**texto(f"{type(erro).__name__}: {erro}"), "isError": True}
    else:
        return {"jsonrpc": "2.0", "id": ident, "error": {"code": -32601, "message": "método não suportado"}}
    return {"jsonrpc": "2.0", "id": ident, "result": res}


def main():
    DADOS.mkdir(parents=True, exist_ok=True)
    for linha in sys.stdin:
        if not linha.strip():
            continue
        try:
            resposta = responder(json.loads(linha))
        except ValueError:
            resposta = {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "JSON inválido"}}
        if resposta is not None:
            sys.stdout.write(json.dumps(resposta, ensure_ascii=False) + "\n")
            sys.stdout.flush()


if __name__ == "__main__":
    main()

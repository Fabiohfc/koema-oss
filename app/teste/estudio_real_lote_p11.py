import json, os, pathlib, subprocess, time, urllib.error, urllib.request

MCP_NODE = r'''
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { criarMcpEstudio, iniciarServidorMcpEstudio } from './servidor/estudio/mcp/index.mjs';

const base = process.env.P11_BASE;
const pid = process.env.P11_PID;
const sess = process.env.P11_SESS;
const root = path.join(process.env.P11_DADOS, 'estudio', 'projetos', pid);
const status = new Map();
const runs = new Map();
const timers = new Map();
const headers = {
  'content-type': 'application/json',
  'origin': base,
  'x-koema-token': process.env.P11_TOKEN,
};

async function api(route, body) {
  const response = await fetch(`${base}/api/k/${route}`, {
    method: body ? 'POST' : 'GET', headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.erro || `HTTP ${response.status}`);
  return data;
}

function target(rel) {
  if (typeof rel !== 'string' || !rel || rel.includes('\\') || rel.includes('\0')
    || path.isAbsolute(rel) || rel.split('/').some(x => !x || x === '.' || x === '..')) {
    throw new Error('path is outside the synthetic project');
  }
  const file = path.resolve(root, rel);
  if (!file.startsWith(root + path.sep)) throw new Error('path is outside the synthetic project');
  return file;
}

const projects = [{ id: pid, nome: 'Ensaio sintético P11', kind: 'document' }];
const estudio = {
  listarProjetos: () => ({ projetos: projects }),
  obter: id => ({ projeto: projects.find(item => item.id === id), arquivos: [], fase: 'producao', sessao: sess }),
};

const mcp = criarMcpEstudio({
  estudio,
  raizProjetos: () => root,
  idleMs: 0,
  catalogos: {
    agentes: [{ id: 'agente-ensaio-p11', name: 'Agente de ensaio P11', available: true,
      models: Array.from({ length: 12 }, (_, i) => `modelo-sintetico-${i + 1}`), version: '1' }],
    skills: { skills: [{ id: 'skill-ensaio-p11', name: 'skill-ensaio-p11' }] },
    plugins: [{ id: 'plugin-ensaio-p11', title: 'Plugin de ensaio P11',
      sourceKind: 'synthetic', manifest: { title: 'Plugin de ensaio P11',
        description: 'Conteúdo sintético do ensaio P11.', tags: ['ensaio'], od: { kind: 'scenario' } } }],
  },
  executarRun: async args => {
    if (args.agent && args.agent !== 'agente-ensaio-p11') throw new Error('agente de ensaio inválido');
    const runId = randomUUID();
    const antes = (await api(`h/sessao?id=${encodeURIComponent(sess)}&desde=999999999`)).projecoes;
    const turnosAntes = (antes.turnos || []).length;
    await api('h/enviar', { sessao: sess, texto: args.prompt || 'Responda com uma frase sintética.' });
    status.set(runId, 'running');
    const run = {
      id: runId, projectId: pid, conversationId: sess,
      get status() { return status.get(runId) || 'running'; },
      cancelar: async () => {
        await api('h/parar', { sessao: sess });
        status.set(runId, 'cancelled');
        clearInterval(timers.get(runId));
        return { ok: true, status: 'cancelled' };
      },
    };
    runs.set(runId, run);
    const timer = setInterval(async () => {
      if (status.get(runId) !== 'running') {
        clearInterval(timer);
        return;
      }
      try {
        const state = (await api(`h/sessao?id=${encodeURIComponent(sess)}&desde=999999999`)).projecoes;
        const turnos = state.turnos || [];
        if (turnos.length <= turnosAntes || state.status !== 'idle') return;
        const ultimo = turnos.at(-1);
        status.set(runId, ultimo.estado === 'error' ? 'failed' : 'succeeded');
        clearInterval(timer);
      } catch { clearInterval(timer); status.set(runId, 'failed'); }
    }, 300);
    timers.set(runId, timer);
    timer.unref?.();
    return run;
  },
  runtimes: {
    obter: id => runs.get(id) || null,
    cancelar: id => runs.get(id)?.cancelar?.() ?? false,
  },
  gate: async pedido => {
    const args = pedido.argumentos || {};
    const file = target(args.name || args.path || args.caminho);
    if (pedido.ferramenta === 'excluir_arquivo') {
      if (!fs.existsSync(file) || !fs.lstatSync(file).isFile()) throw new Error('arquivo não encontrado no projeto.');
      fs.unlinkSync(file);
      return { ok: true, resumo: `excluído: ${args.caminho}` };
    }
    const content = args.content ?? args.conteudo;
    if (typeof content !== 'string') throw new Error('content must be text');
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, content, { mode: 0o600 });
    if (args.artifactManifest) {
      fs.writeFileSync(`${file}.artifact.json`, JSON.stringify(args.artifactManifest, null, 2), { mode: 0o600 });
    }
    return { ok: true, resumo: `gravado: ${path.relative(root, file)}` };
  },
});

const server = await iniciarServidorMcpEstudio({ mcp, port: 0, host: '127.0.0.1' });
process.stdout.write(`${JSON.stringify({ endpoint: server.endpoint })}\n`);
process.on('SIGTERM', async () => { await server.close(); mcp.fechar(); process.exit(0); });
'''


class MCPClient:
    def __init__(self, e, pid, sess):
        token = e.pg.locator("meta[name=koema-token]").get_attribute("content")
        env = {
            **os.environ,
            "P11_BASE": e.B,
            "P11_PID": pid,
            "P11_SESS": sess,
            "P11_DADOS": e.DADOS,
            "P11_TOKEN": token,
        }
        self.proc = subprocess.Popen(
            ["node", "--input-type=module", "-e", MCP_NODE],
            cwd=pathlib.Path(RAIZ), env=env,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, start_new_session=True,
        )
        try:
            linha = self.proc.stdout.readline()
            if not linha:
                erro = self.proc.stderr.read(2000)
                raise RuntimeError(f"servidor MCP p11 não subiu: {erro}")
            self.endpoint = json.loads(linha)["endpoint"]
            self.seq = 0
            hello = self.rpc("initialize", {"protocolVersion": "2024-11-05"})
            if hello.get("serverInfo", {}).get("name") != "koema-estudio":
                raise RuntimeError(f"handshake MCP divergente: {hello}")
            self.registradas = {
                item["name"] for item in self.rpc("tools/list", {}).get("tools", [])
            }
        except Exception:
            self.close()
            raise

    def rpc(self, method, params):
        self.seq += 1
        body = json.dumps({"jsonrpc": "2.0", "id": self.seq, "method": method, "params": params}).encode()
        request = urllib.request.Request(
            self.endpoint, data=body, method="POST",
            headers={"content-type": "application/json"},
        )
        with urllib.request.urlopen(request, timeout=45) as response:
            result = json.loads(response.read())
        if "error" in result:
            raise RuntimeError(result["error"].get("message", "erro MCP"))
        return result.get("result", {})

    def call(self, name, args=None):
        if name not in self.registradas:
            raise AssertionError(f"ferramenta MCP ausente: {name}")
        result = self.rpc("tools/call", {"name": name, "arguments": args or {}})
        textos = [item.get("text", "") for item in result.get("content", [])]
        value = json.loads(textos[0]) if textos and textos[0].startswith(("{", "[")) else result
        return value, result

    def close(self):
        if self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=8)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait(timeout=5)
        if self.proc.stdout:
            self.proc.stdout.close()
        if self.proc.stderr:
            self.proc.stderr.close()


def _projeto(reg, nome):
    pid, sess = cria_projeto(e_ref, reg, nome, "document")
    return pid, sess


def _cliente(reg, nome):
    pid, sess = _projeto(reg, nome)
    cliente = MCPClient(e_ref, pid, sess)
    reg["mcp"] = {"endpoint": cliente.endpoint, "handshake": "koema-estudio", "tools": sorted(cliente.registradas)}
    return pid, sess, cliente


def _salva_chamadas(reg, chamadas):
    with open(f"{CARPETA_ATUAL}/mcp_chamadas.json", "w", encoding="utf-8") as arquivo:
        json.dump(chamadas, arquivo, ensure_ascii=False, indent=2)


def _arquivos_mcp(resposta):
    return resposta if isinstance(resposta, list) else resposta.get("files", [])


def _captura(reg, pid, sess):
    captura(e_ref, reg, pid, sess)


def p11a(reg):
    reg["sem_sessao"] = True
    pid, sess, mcp = _cliente(reg, "Ensaio sintético P11 arquivos")
    try:
        criado, rpc = mcp.call("create_artifact", {
            "project": pid, "name": "ensaio/entrada.html",
            "content": "<!doctype html><title>Artefato P11</title><h1>Conteúdo sintético</h1>",
        })
        lista, rpc = mcp.call("list_files", {"project": pid})
        nomes = [item["name"] for item in _arquivos_mcp(lista)]
        item = next((x for x in _arquivos_mcp(lista) if x["name"] == "ensaio/entrada.html"), {})
        ck(reg, "OD178 list_files mostra artefato MCP criado e metadados", "ensaio/entrada.html" in nomes
           and item.get("localPath", "").endswith("/ensaio/entrada.html")
           and item.get("mime") == "text/html; charset=utf-8", {"arquivo": item.get("name"), "mime": item.get("mime")})
        ck(reg, "OD178 filtro since exclui arquivo anterior ao marco", not _arquivos_mcp(mcp.call("list_files", {
            "project": pid, "since": time.time_ns() // 1_000_000 + 60_000,
        })[0]))
        ck(reg, "OD178 manifesto inferido aponta para a entrada HTML", item.get("artifactManifest", {}).get("entry") == "ensaio/entrada.html")
        reg["efeito"] = {"create_artifact": criado, "list_files": item}
        _salva_chamadas(reg, reg["efeito"])
        _captura(reg, pid, sess)
        abre_projeto(e_ref, pid)
        SHOT(e_ref, f"{CARPETA_ATUAL}/tela_arquivos_listados.png")
    finally:
        mcp.close()


def p11b(reg):
    reg["sem_sessao"] = True
    pid, sess, mcp = _cliente(reg, "Ensaio sintético P11 artefato")
    try:
        manifesto = {"version": 1, "kind": "html", "title": "Entrada P11", "entry": "peca.html",
                     "renderer": "html", "status": "complete", "exports": ["html"]}
        resultado, rpc = mcp.call("create_artifact", {
            "project": pid, "name": "peca.html",
            "content": "<!doctype html><title>P11</title><p>Arquivo sintético aprovado.</p>",
            "artifactManifest": manifesto,
        })
        projeto = estado_projeto(e_ref, pid)
        arquivo = pathlib.Path(e_ref.DADOS) / "estudio" / "projetos" / pid / "peca.html"
        manifesto_lido = json.loads(pathlib.Path(f"{arquivo}.artifact.json").read_text(encoding="utf-8"))
        ck(reg, "OD179 create_artifact grava a entrada no projeto", arquivo.is_file()
           and "Arquivo sintético aprovado" in arquivo.read_text(encoding="utf-8"), resultado)
        ck(reg, "OD179 preserva manifesto e entryFile", manifesto_lido.get("entry") == "peca.html"
           and projeto.get("arquivos") and "peca.html" in projeto["arquivos"])
        _salva_chamadas(reg, {"create_artifact": resultado, "manifesto": manifesto_lido})
        _captura(reg, pid, sess)
        abre_projeto(e_ref, pid)
        SHOT(e_ref, f"{CARPETA_ATUAL}/tela_artefato_criado.png")
    finally:
        mcp.close()


def p11c(reg):
    reg["sem_sessao"] = True
    pid, sess, mcp = _cliente(reg, "Ensaio sintético P11 escrita")
    try:
        primeiro, rpc = mcp.call("write_file", {"project": pid, "path": "rascunho.txt", "content": "versão sintética inicial"})
        segundo, rpc = mcp.call("write_file", {"project": pid, "path": "rascunho.txt", "content": "versão sintética revisada"})
        arquivo = pathlib.Path(e_ref.DADOS) / "estudio" / "projetos" / pid / "rascunho.txt"
        lista, rpc = mcp.call("list_files", {"project": pid})
        item = next((x for x in _arquivos_mcp(lista) if x["name"] == "rascunho.txt"), {})
        ck(reg, "OD180 write_file substitui conteúdo existente", arquivo.read_text(encoding="utf-8") == "versão sintética revisada", segundo)
        ck(reg, "OD180 list_files mantém uma entrada e tamanho atualizado", sum(x["name"] == "rascunho.txt" for x in _arquivos_mcp(lista)) == 1
           and item.get("size") == len("versão sintética revisada".encode()), item)
        _salva_chamadas(reg, {"criação": primeiro, "overwrite": segundo, "arquivo": item})
        _captura(reg, pid, sess)
        abre_projeto(e_ref, pid)
        SHOT(e_ref, f"{CARPETA_ATUAL}/tela_arquivo_atualizado.png")
    finally:
        mcp.close()


def p11d(reg):
    reg["sem_sessao"] = True
    pid, sess, mcp = _cliente(reg, "Ensaio sintético P11 exclusão")
    try:
        mcp.call("write_file", {"project": pid, "path": "descartavel.txt", "content": "texto temporário sintético"})
        antes, rpc = mcp.call("list_files", {"project": pid})
        apagado, resposta = mcp.call("delete_file", {"project": pid, "path": "descartavel.txt"})
        depois, rpc = mcp.call("list_files", {"project": pid})
        arquivo = pathlib.Path(e_ref.DADOS) / "estudio" / "projetos" / pid / "descartavel.txt"
        ck(reg, "OD181 delete_file remove arquivo existente", not arquivo.exists() and "descartavel.txt" not in [
            x["name"] for x in _arquivos_mcp(depois)], apagado)
        ck(reg, "OD181 resposta confirma sucesso e listagem atualizada", apagado.get("ok") is True
           and "descartavel.txt" in [x["name"] for x in _arquivos_mcp(antes)]
           and "descartavel.txt" not in [x["name"] for x in _arquivos_mcp(depois)], resposta.get("isError", False))
        _salva_chamadas(reg, {"antes": antes, "delete_file": apagado, "depois": depois})
        _captura(reg, pid, sess)
        abre_projeto(e_ref, pid)
        SHOT(e_ref, f"{CARPETA_ATUAL}/tela_arquivo_excluido.png")
    finally:
        mcp.close()


def _aguarda_sessao(sess, timeout=300):
    ok = T.espera(lambda: (proj(e_ref, sess).get("status") == "idle"
                           and bool(proj(e_ref, sess).get("turnos"))), timeout)
    return ok, proj(e_ref, sess)


def p11e(reg):
    pid, sess, mcp = _cliente(reg, "Ensaio sintético P11 corrida")
    try:
        iniciada, rpc = mcp.call("start_run", {
            "project": pid,
            "prompt": "Responda exatamente: corrida sintética P11 concluída. Não crie nem edite arquivos.",
        })
        ck(reg, "OD182 start_run abre turno real na sessão drael-v2", bool(iniciada.get("id"))
           and iniciada.get("projectId") == pid and iniciada.get("status") in ("running", "succeeded"), iniciada)
        terminou, estado = _aguarda_sessao(sess)
        ck(reg, "OD182 turno criado pelo run termina sem erro", terminou and estado.get("turnos", [])[-1].get("estado") == "completed",
           estado.get("turnos", [])[-1:] )
        _salva_chamadas(reg, {"start_run": iniciada, "estado": estado})
        _captura(reg, pid, sess)
        abre_projeto(e_ref, pid)
        SHOT(e_ref, f"{CARPETA_ATUAL}/tela_corrida_iniciada.png")
    finally:
        mcp.close()


def p11f(reg):
    pid, sess, mcp = _cliente(reg, "Ensaio sintético P11 status")
    try:
        iniciada, rpc = mcp.call("start_run", {
            "project": pid,
            "prompt": "Responda exatamente: status sintético pronto. Não crie nem edite arquivos.",
        })
        terminou, _ = _aguarda_sessao(sess)
        estado, rpc = mcp.call("get_run", {"runId": iniciada.get("id")})
        limite = time.time() + 45
        while estado.get("status") != "succeeded" and time.time() < limite:
            time.sleep(0.4)
            estado, rpc = mcp.call("get_run", {"runId": iniciada.get("id")})
        ck(reg, "OD183 get_run retorna status terminal da corrida real", terminou
           and estado.get("status") == "succeeded" and estado.get("projectId") == pid, estado)
        ck(reg, "OD183 status concluído inclui orientação para ler artifacts", "get_artifact" in estado.get("hint", ""), estado.get("hint"))
        _salva_chamadas(reg, {"start_run": iniciada, "get_run": estado})
        _captura(reg, pid, sess)
        abre_projeto(e_ref, pid)
        SHOT(e_ref, f"{CARPETA_ATUAL}/tela_status_corrida.png")
    finally:
        mcp.close()


def p11g(reg):
    pid, sess, mcp = _cliente(reg, "Ensaio sintético P11 cancelamento")
    try:
        iniciada, rpc = mcp.call("start_run", {
            "project": pid,
            "prompt": "Escreva uma resposta longa com 18000 palavras sobre categorias totalmente inventadas. Não crie arquivos.",
        })
        cancelada, resposta = mcp.call("cancel_run", {"runId": iniciada.get("id")})
        T.espera(lambda: proj(e_ref, sess).get("status") in ("idle", "interrupted"), 30)
        estado = proj(e_ref, sess)
        ck(reg, "OD184 cancel_run cancela o turno iniciado nesta corrida", bool(iniciada.get("id"))
           and cancelada.get("status") == "cancelled" and estado.get("status") in ("idle", "interrupted"), cancelada)
        _salva_chamadas(reg, {"start_run": iniciada, "cancel_run": cancelada, "resposta": resposta})
        _captura(reg, pid, sess)
        abre_projeto(e_ref, pid)
        SHOT(e_ref, f"{CARPETA_ATUAL}/tela_corrida_cancelada.png")
    finally:
        mcp.close()


def p11h(reg):
    reg["sem_sessao"] = True
    pid, sess, mcp = _cliente(reg, "Ensaio sintético P11 agentes")
    try:
        dados, rpc = mcp.call("list_agents")
        agentes = dados.get("agents", [])
        ck(reg, "OD185 list_agents filtra disponíveis e limita modelos exibidos", bool(agentes)
           and all(a.get("available") is not False and len(a.get("models", [])) <= 10
                   and a.get("modelsCount", 0) >= len(a.get("models", [])) for a in agentes),
           {"quantidade": len(agentes), "limite": max((len(a.get("models", [])) for a in agentes), default=0)})
        _salva_chamadas(reg, {"agentes": {"quantidade": len(agentes), "campos": sorted(agentes[0]) if agentes else []}})
        _captura(reg, pid, sess)
        SHOT(e_ref, f"{CARPETA_ATUAL}/tela_catalogo_agentes.png")
    finally:
        mcp.close()


def p11i(reg):
    reg["sem_sessao"] = True
    pid, sess, mcp = _cliente(reg, "Ensaio sintético P11 skills")
    try:
        dados, rpc = mcp.call("list_skills")
        ck(reg, "OD186 list_skills preserva payload do catálogo", dados == {
            "skills": [{"id": "skill-ensaio-p11", "name": "skill-ensaio-p11"}],
        }, dados)
        _salva_chamadas(reg, {"list_skills": dados})
        _captura(reg, pid, sess)
        SHOT(e_ref, f"{CARPETA_ATUAL}/tela_catalogo_skills.png")
    finally:
        mcp.close()


def p11j(reg):
    reg["sem_sessao"] = True
    pid, sess, mcp = _cliente(reg, "Ensaio sintético P11 plugins")
    try:
        dados, rpc = mcp.call("list_plugins")
        plugin = (dados.get("plugins") or [{}])[0]
        ck(reg, "OD187 list_plugins achata os campos públicos do manifesto", plugin == {
            "id": "plugin-ensaio-p11", "title": "Plugin de ensaio P11",
            "description": "Conteúdo sintético do ensaio P11.", "kind": "scenario", "tags": ["ensaio"],
        }, plugin)
        ck(reg, "OD187 omite metadados internos do catálogo", not {"sourceKind", "fsPath", "installedAt"}.intersection(plugin), sorted(plugin))
        _salva_chamadas(reg, {"list_plugins": dados})
        _captura(reg, pid, sess)
        SHOT(e_ref, f"{CARPETA_ATUAL}/tela_catalogo_plugins.png")
    finally:
        mcp.close()


CORRIDAS_LOTE = [
    ("p11a", p11a), ("p11b", p11b), ("p11c", p11c), ("p11d", p11d),
    ("p11e", p11e), ("p11f", p11f), ("p11g", p11g), ("p11h", p11h),
    ("p11i", p11i), ("p11j", p11j),
]

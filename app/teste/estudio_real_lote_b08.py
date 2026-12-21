import json


def b08a(reg):
    pg = e_ref.pg
    entrada_fresca(e_ref)
    pid, sess = cria_projeto(e_ref, reg, "Rotina sintética b08", "prototype")
    pg.wait_for_selector("textarea[aria-label='Pedido para o Estúdio']", timeout=20000)
    token = pg.locator('meta[name="koema-token"]').get_attribute("content")
    result = pg.evaluate("""async ({ token, projectId }) => {
      const headers = { 'x-koema-token': token, 'content-type': 'application/json' };
      const call = async (url, method = 'GET', body) => {
        const response = await fetch(url, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
        return { status: response.status, data: response.status === 204 ? null : await response.json() };
      };
      const listed = await call('/api/routines');
      if (listed.status !== 200) return { listed, created: null, run: null, history: null, removed: null };
      const created = await call('/api/routines', 'POST', {
        name: 'Rotina sintética b08', prompt: 'Responda somente: ensaio sintético concluído.',
        schedule: { kind: 'hourly', minute: 5 }, target: { mode: 'reuse', projectId },
        enabled: true, context: { skillIds: [], pluginIds: [] },
      });
      const id = created.data?.routine?.id;
      if (created.status !== 201 || !id) return { listed, created, run: null, history: null, removed: null };
      const run = await call(`/api/routines/${encodeURIComponent(id)}/run`, 'POST', {});
      const history = await call(`/api/routines/${encodeURIComponent(id)}/runs?limit=1`);
      const removed = await call(`/api/routines/${encodeURIComponent(id)}`, 'DELETE');
      return { listed, created, run, history, removed };
    }""", {"token": token, "projectId": pid})
    created = result.get("created") or {}
    run = result.get("run") or {}
    history = result.get("history") or {}
    ck(reg, "OD195 GET /api/routines responde pela tela do Estúdio",
       result["listed"]["status"] == 200 and "routines" in result["listed"]["data"], result["listed"])
    ck(reg, "OD195 POST /api/routines persiste rotina sintética pela tela",
       created.get("status") == 201 and created.get("data", {}).get("routine", {}).get("name") == "Rotina sintética b08", created)
    ck(reg, "OD195 POST /run retorna execução e projeto",
       run.get("status") == 202 and bool(run.get("data", {}).get("agentRunId")), run)
    ck(reg, "OD195 o histórico grava estado terminal da execução",
       history.get("status") == 200 and history.get("data", {}).get("runs", [{}])[0].get("status") in {"succeeded", "failed"}, history)
    ck(reg, "OD195 DELETE /api/routines remove a rotina do ensaio",
       (result.get("removed") or {}).get("status") == 204, result.get("removed"))
    turno = espera_turno(e_ref, reg, sess, time.time() + TETO_CORRIDA, "automation")
    ck(reg, "OD195 a rotina completa turno no projeto criado pela tela", turno["ok"], turno)
    captura(e_ref, reg, pid, sess)
    ck(reg, "OD195 o ensaio não cria perfis nem dados além da instância sintética",
       "automation-routines.json" not in e_ref.AMB["HOME"] and
       e_ref.AMB["KOEMA_UI_DADOS"].startswith(e_ref.PR), e_ref.AMB["KOEMA_UI_DADOS"])
    SHOT(e_ref, f"{CARPETA_ATUAL}/b08a_automation_route.png")


CORRIDAS_LOTE = [("b08a", b08a)]

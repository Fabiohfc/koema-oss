// porta de apps/daemon/src/routines.ts:155 — schedule and routine service.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { criarAppHttp, comTravasKoema } from './marca/rotas-http.mjs';

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

function validSchedule(value) {
  if (!value || typeof value !== 'object') fail(400, 'schedule must be an object');
  if (value.kind === 'hourly') {
    if (!Number.isInteger(value.minute) || value.minute < 0 || value.minute > 59) {
      fail(400, 'Invalid time: hourly.minute must be an integer 0-59');
    }
    return value;
  }
  if (!['daily', 'weekdays', 'weekly'].includes(value.kind)) {
    fail(400, `Unsupported schedule kind: ${value.kind}`);
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value.time || '')) {
    fail(400, `Invalid time: ${value.time}`);
  }
  if (typeof value.timezone !== 'string' || !value.timezone.trim()) {
    fail(400, 'Invalid timezone: timezone is required');
  }
  try { new Intl.DateTimeFormat('en', { timeZone: value.timezone }); }
  catch { fail(400, `Invalid timezone: ${value.timezone}`); }
  if (value.kind === 'weekly' && (!Number.isInteger(value.weekday)
    || value.weekday < 0 || value.weekday > 6)) {
    fail(400, 'weekly.weekday must be an integer 0-6');
  }
  return { ...value };
}

function validTarget(value) {
  if (!value || typeof value !== 'object') fail(400, 'target is required');
  if (value?.mode === 'create_each_run') return { mode: 'create_each_run' };
  if (value.mode === 'reuse') {
    if (typeof value.projectId !== 'string' || !value.projectId) {
      fail(400, 'Reuse target requires a projectId');
    }
    return { mode: 'reuse', projectId: value.projectId };
  }
  fail(400, `Unsupported routine target mode: ${value.mode}`);
}

function parseJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}

// porta de apps/daemon/src/routines.ts:161-373 — cálculo de parede com DST.
function partsInTimezone(timezone, at) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, hour12: false, year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    weekday: 'short',
  }).formatToParts(new Date(at));
  const get = type => parts.find(part => part.type === type)?.value ?? '0';
  const days = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const hour = Number(get('hour'));
  return { year: Number(get('year')), month: Number(get('month')), day: Number(get('day')),
    hour: hour === 24 ? 0 : hour, minute: Number(get('minute')),
    second: Number(get('second')), weekday: days[get('weekday')] ?? 0 };
}

function tzOffsetMinutes(timezone, at) {
  const parts = partsInTimezone(timezone, at);
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day,
    parts.hour, parts.minute, parts.second);
  return Math.round((wall - at) / 60000);
}

function candidates(timezone, year, month, day, hour, minute) {
  try {
    const wall = Date.UTC(year, month - 1, day, hour, minute);
    const result = new Set([-12, 0, 12].map(offset =>
      wall - tzOffsetMinutes(timezone, wall + offset * 3600000) * 60000));
    return [...result].filter(at => {
      const parts = partsInTimezone(timezone, at);
      return parts.year === year && parts.month === month && parts.day === day
        && parts.hour === hour && parts.minute === minute;
    }).sort((a, b) => a - b);
  } catch { return []; }
}

function gapFallback(timezone, year, month, day, hour, minute) {
  try {
    const wall = Date.UTC(year, month - 1, day, hour, minute);
    const first = wall - tzOffsetMinutes(timezone, wall) * 60000;
    const second = wall - tzOffsetMinutes(timezone, first) * 60000;
    return Math.max(first, second);
  } catch { return null; }
}

function nextRunAt(schedule, now) {
  if (!schedule) return null;
  if (schedule.kind === 'hourly') {
    const next = new Date(now);
    next.setSeconds(0, 0);
    next.setMinutes(schedule.minute);
    if (next.getTime() <= now) next.setHours(next.getHours() + 1);
    return next.getTime();
  }
  const [hour, minute] = schedule.time.split(':').map(Number);
  const today = partsInTimezone(schedule.timezone, now);
  const start = new Date(Date.UTC(today.year, today.month - 1, today.day));
  for (let offset = 0; offset < 8; offset += 1) {
    const day = new Date(start.getTime() + offset * 86400000);
    const weekday = day.getUTCDay();
    if (schedule.kind === 'weekdays' && (weekday === 0 || weekday === 6)) continue;
    if (schedule.kind === 'weekly' && weekday !== schedule.weekday) continue;
    const sameDay = candidates(schedule.timezone, day.getUTCFullYear(),
      day.getUTCMonth() + 1, day.getUTCDate(), hour, minute);
    const future = sameDay.find(at => at > now);
    if (future) return future;
    if (!sameDay.length) {
      const fallback = gapFallback(schedule.timezone, day.getUTCFullYear(),
        day.getUTCMonth() + 1, day.getUTCDate(), hour, minute);
      if (fallback == null) return null;
      if (fallback > now) return fallback;
    }
  }
  return null;
}

// porta de apps/daemon/src/orbit.ts:122-129 — nome local da conversa/projeto.
function formatLocalTimestamp(at) {
  const date = new Date(at);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day} ${hour}:${minute}`;
}

// porta de apps/daemon/src/routes/routine.ts:75 — durable routine contract.
export function criarAutomacoes({ arquivo, estudio, aguardarTurno = estudio?.aguardarTurno,
  agora = () => Date.now() }) {
  let timer = null;
  const emExecucao = new Map();
  const ler = () => parseJson(arquivo, { routines: [], runs: [], packets: [], proposals: [] });
  // porta de apps/daemon/src/routines.ts:121 — atualiza apenas a execução persistida.
  const salvarRun = (id, patch) => {
    const atual = ler();
    const run = atual.runs.find(item => item.id === id);
    if (!run) return null;
    Object.assign(run, patch);
    gravar(atual);
    return run;
  };
  const comTravaAgenda = operacao => {
    const lock = `${arquivo}.scheduler-lock`;
    fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
    try {
      fs.mkdirSync(lock, { mode: 0o700 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs < 30_000) return null;
        fs.rmSync(lock, { recursive: true, force: true });
        fs.mkdirSync(lock, { mode: 0o700 });
      } catch { return null; }
    }
    try { return operacao(); }
    finally { fs.rmSync(lock, { recursive: true, force: true }); }
  };
  const gravar = data => {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true, mode: 0o700 });
    const temp = `${arquivo}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(data, null, 2), { flag: 'wx', mode: 0o600 });
    fs.renameSync(temp, arquivo);
  };
  const routine = (data, id) => data.routines.find(item => item.id === id) || null;
  const contract = (data, item) => {
    const latest = data.runs.find(run => run.routineId === item.id);
    return { ...item, nextRunAt: item.enabled ? item.nextRunAt ?? null : null,
      lastRun: latest ? { runId: latest.id, status: latest.status,
        trigger: latest.trigger, startedAt: latest.startedAt,
        completedAt: latest.completedAt, summary: latest.summary,
        error: latest.error, errorCode: latest.errorCode } : null };
  };
  const mustRoutine = (data, id) => routine(data, id) || fail(404, 'routine not found');
  const normalize = (input, partial) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      fail(400, 'Request body must be an object');
    }
    const out = {};
    if (!partial || input.name !== undefined) {
      if (typeof input.name !== 'string' || !input.name.trim()) fail(400, 'name is required');
      out.name = input.name.trim();
    }
    if (!partial || input.prompt !== undefined) {
      if (typeof input.prompt !== 'string' || !input.prompt.trim()) fail(400, 'prompt is required');
      out.prompt = input.prompt;
    }
    if (!partial || input.schedule !== undefined) out.schedule = validSchedule(input.schedule);
    if (!partial || input.target !== undefined) out.target = validTarget(input.target);
    if (input.enabled !== undefined) out.enabled = Boolean(input.enabled);
    if (input.skillId !== undefined) out.skillId = input.skillId || null;
    if (input.agentId !== undefined) out.agentId = input.agentId || null;
    if (input.context !== undefined) {
      if (!input.context || typeof input.context !== 'object' || Array.isArray(input.context)) {
        fail(400, 'context must be an object');
      }
      out.context = input.context;
    }
    return out;
  };
  const service = {
    list() { const data = ler(); return data.routines.map(item => contract(data, item)); },
    get(id) { const data = ler(); return contract(data, mustRoutine(data, id)); },
    create(input) {
      const fields = normalize(input, false), data = ler(), time = agora();
      if (fields.target.mode === 'reuse') {
        try { estudio.obter(fields.target.projectId); }
        catch { fail(400, `target project ${fields.target.projectId} not found`); }
      }
      const item = { id: `routine-${crypto.randomUUID()}`, enabled: true, ...fields,
        createdAt: time, updatedAt: time, nextRunAt: nextRunAt(fields.schedule, time) };
      data.routines.push(item);
      gravar(data);
      return contract(data, item);
    },
    update(id, input) {
      const data = ler(), item = mustRoutine(data, id), patch = normalize(input, true);
      if (!Object.keys(patch).length) return contract(data, item);
      if (patch.target?.mode === 'reuse') {
        try { estudio.obter(patch.target.projectId); }
        catch { fail(400, `target project ${patch.target.projectId} not found`); }
      }
      Object.assign(item, patch, { updatedAt: agora() });
      item.nextRunAt = item.enabled ? nextRunAt(item.schedule, agora()) : null;
      gravar(data);
      return contract(data, item);
    },
    remove(id) {
      const data = ler(), item = mustRoutine(data, id);
      data.routines = data.routines.filter(candidate => candidate.id !== item.id);
      gravar(data);
    },
    runs(id, limit = 20) {
      const data = ler(); mustRoutine(data, id);
      const count = Math.min(100, Math.max(1, Number(limit) || 20));
      return data.runs.filter(run => run.routineId === id).slice(0, count);
    },
    async run(id, trigger = 'manual', scheduledSlotAt = null) {
      if (!['manual', 'scheduled'].includes(trigger)) {
        fail(400, 'trigger must be manual or scheduled');
      }
      if (emExecucao.has(id)) return emExecucao.get(id);
      const dispatch = (async () => {
        const data = ler(), item = mustRoutine(data, id), runId = crypto.randomUUID();
        const stamp = formatLocalTimestamp(agora());
        let projectId = item.target.mode === 'reuse' ? item.target.projectId : null;
        let conversationId = null, agentRunId = null;
        if (!projectId) {
          const context = item.context || {};
          const created = estudio.criarProjetoAutomacao({
            nome: `${item.name} · ${stamp}`.slice(0, 120), kind: 'other',
            metadata: { kind: 'other', intent: 'automation', automationId: item.id,
              routineId: item.id, trigger },
            skillAtiva: item.skillId,
            modoSessao: 'escrita_aprovada',
            skillsAtivas: context.skillIds || [], pluginsAtivos: context.pluginIds || [],
          });
          projectId = created.id;
          conversationId = created.sessao;
        } else {
          try { conversationId = estudio.obter(projectId).sessao; }
          catch { fail(400, `target project ${projectId} not found`); }
          if (typeof estudio.novaConversaAutomacao !== 'function') {
            fail(500, 'automation conversation creation is unavailable');
          }
          conversationId = estudio.novaConversaAutomacao(
              projectId, `${item.name} · ${stamp}`, 'escrita_aprovada',
          ).sessao;
        }
        const run = { id: runId, routineId: id, status: 'running', trigger,
          startedAt: agora(), projectId, conversationId, agentRunId,
          ...(trigger === 'scheduled' ? { scheduledSlotAt } : {}),
          completedAt: null, summary: null, error: null, errorCode: null };
        data.runs.unshift(run);
        gravar(data);
        try {
          // porta de apps/daemon/src/server.ts:18147-18170 — toda execução usa o pedido autônomo nomeado.
          const started = await estudio.enviar({ projeto: projectId, texto: item.prompt,
            origem: { id: `automation-${item.id}`, tipo: 'automação' },
            execucaoAutonoma: true,
            instrucoesSistema: [
              `You are running an unattended scheduled routine named "${item.name}".`,
              'Do not ask follow-up questions, do not emit <question-form>, and do not wait for user input. Pick reasonable defaults and finish the task.',
            ].join('\n') });
          conversationId = started.sessao;
          agentRunId = `${started.sessao}:${started.turno}`;
          const startedPatch = { conversationId, agentRunId };
          Object.assign(run, startedPatch);
          const startedRun = salvarRun(runId, startedPatch);
          const current = ler();
          const currentRoutine = routine(current, id);
          const response = { routine: currentRoutine ? contract(current, currentRoutine) : null,
            run: { ...(startedRun || run) },
            projectId, conversationId, agentRunId };
          Promise.resolve().then(async () => {
            if (typeof aguardarTurno !== 'function') {
              throw new Error('automation run terminal state is unavailable');
            }
            // porta de apps/daemon/src/server.ts:18219-18264 — só grava terminal após o run completo.
            const terminal = await aguardarTurno(started.sessao, started.turno);
            const completedAt = agora();
            const failure = terminal.reason === 'completed' ? null
              : String(terminal.error || `automation turn ended: ${terminal.reason || 'unknown'}`).trim();
            const failureSummary = terminal.error
              ? `Routine "${item.name}" failed: ${failure}` : `Routine "${item.name}" failed.`;
            salvarRun(runId, {
              status: terminal.reason === 'completed' ? 'succeeded' : 'failed',
              completedAt,
              summary: terminal.reason === 'completed'
                ? terminal.summary || `Routine "${item.name}" succeeded.` : failureSummary,
              error: failure,
              errorCode: terminal.errorCode || null,
            });
          }).catch(error => {
            const failure = String(error?.message || error).trim();
            salvarRun(runId, { status: 'failed', completedAt: agora(),
              summary: failure ? `Routine "${item.name}" failed: ${failure}` : `Routine "${item.name}" failed.`,
              error: failure || null, errorCode: null });
          }).finally(() => {
            estudio.encerrarExecucaoAutonoma?.(started.sessao);
            emExecucao.delete(id);
          });
          return response;
        } catch (error) {
          const failure = String(error?.message || error).trim();
          salvarRun(runId, { status: 'failed', completedAt: agora(),
            summary: failure ? `Routine "${item.name}" failed: ${failure}` : `Routine "${item.name}" failed.`,
            error: failure || null, errorCode: null });
          throw error;
        }
      })();
      emExecucao.set(id, dispatch);
      try {
        const response = await dispatch;
        if (emExecucao.get(id) === dispatch) emExecucao.delete(id);
        return response;
      }
      catch (error) { emExecucao.delete(id); throw error; }
    },
    // porta de apps/daemon/src/routines.ts:498-540 — fireAt vence mesmo com tick atrasado.
    tick: async () => {
      if (!fs.existsSync(arquivo)) return 0;
      const due = comTravaAgenda(() => {
        const now = agora();
        const data = ler();
        const items = data.routines.filter(item => item.enabled
          && Number.isFinite(item.nextRunAt) && item.nextRunAt <= now)
          .map(item => ({ id: item.id, slotAt: item.nextRunAt }));
        for (const item of data.routines.filter(candidate =>
          items.some(dueItem => dueItem.id === candidate.id))) {
          item.nextRunAt = nextRunAt(item.schedule, now);
        }
        if (items.length) gravar(data);
        return items;
      }) || [];
      for (const item of due) {
        try { await service.run(item.id, 'scheduled', item.slotAt); }
        catch { /* terminal failure is persisted by run */ }
      }
      return due.length;
    },
    iniciarAgenda() {
      if (!timer) {
        const data = ler();
        if (data.routines.length) {
          for (const item of data.routines) {
            item.nextRunAt = item.enabled ? nextRunAt(item.schedule, agora()) : null;
          }
          gravar(data);
        }
        timer = setInterval(() => { void service.tick(); }, 1_000);
        timer.unref?.();
      }
    },
    pararAgenda() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
  return service;
}

// porta de apps/daemon/src/routes/routine.ts:205 — HTTP route contract.
export function registrarRotasAutomacoes({ arquivo, estudio, hosts, token, soLeitura = false,
  aguardarTurno }) {
  // porta de app/servidor/koema-ui.mjs:1346 — espera do turno injetada pelo servidor.
  const service = criarAutomacoes({ arquivo, estudio, aguardarTurno });
  if (!soLeitura) service.iniciarAgenda();
  const app = criarAppHttp();
  const sendError = (res, error, fallback = 400) => res.status(error.status || fallback)
    .json({ error: String(error.message || error) });
  app.get('/api/routines', (_req, res) => {
    try { res.json({ routines: service.list() }); }
    catch (error) { sendError(res, error, 500); }
  });
  app.post('/api/routines', (req, res) => {
    try { res.status(201).json({ routine: service.create(req.body) }); }
    catch (error) { sendError(res, error); }
  });
  app.get('/api/routines/:id', (req, res) => {
    try { res.json({ routine: service.get(req.params.id) }); }
    catch (error) { sendError(res, error); }
  });
  app.get('/api/routines/:id/runs', (req, res) => {
    try { res.json({ runs: service.runs(req.params.id, req.query.limit) }); }
    catch (error) { sendError(res, error); }
  });
  app.post('/api/routines/:id/run', async (req, res) => {
    try { res.status(202).json(await service.run(req.params.id, 'manual')); }
    catch (error) { sendError(res, error, 500); }
  });
  app.patch('/api/routines/:id', (req, res) => {
    try { res.json({ routine: service.update(req.params.id, req.body) }); }
    catch (error) { sendError(res, error); }
  });
  app.delete('/api/routines/:id', (req, res) => {
    try { service.remove(req.params.id); res.status(204).end(); }
    catch (error) { sendError(res, error); }
  });
  return comTravasKoema(app, { hosts, token, soLeitura });
}

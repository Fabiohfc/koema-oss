import crypto from 'node:crypto';
import { serializeOdNextRequestTurnV1 } from '../estrategias/contratos/od-next-prompt-bundle.mjs';

// porta de apps/daemon/src/strategies/od-next/production-marker.ts:2
export class ProductionMarkerStream {
    constructor(key) {
        this.key = key;
        this.pending = '';
        this.fence = null;
        this.passthroughLine = false;
        this.discardingLine = false;
        this.matches = 0;
        this.lastWasMarker = false;
        this.lineTrusted = true;
    }
    push(chunk, finishing = false, assistantText = true) {
        this.lineTrusted &&= assistantText;
        this.pending += chunk;
        let output = '';
        let end;
        while ((end = this.pending.indexOf('\n')) >= 0) {
            const line = this.pending.slice(0, end + 1);
            this.pending = this.pending.slice(end + 1);
            output += this.line(line);
            this.lineTrusted = assistantText;
        }
        if (finishing) {
            output += this.line(this.pending);
            this.pending = '';
        }
        else if (this.pending.length > 4096) {
            const reserved = /^ {0,3}<?od-production-ready\b/i.test(this.pending);
            this.fence ??= /^ {0,3}(`{3,}|~{3,})/.exec(this.pending)?.[1] ?? null;
            this.discardingLine ||= reserved;
            this.passthroughLine = true;
            this.lastWasMarker = false;
            if (!this.discardingLine)
                output += this.pending;
            this.pending = '';
        }
        return output;
    }
    get ready() {
        return this.matches >= 1 && this.lastWasMarker;
    }
    line(line) {
        if (this.passthroughLine) {
            this.passthroughLine = false;
            const discard = this.discardingLine;
            this.discardingLine = false;
            return discard ? '' : line;
        }
        const trimmed = line.trim();
        const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
        const inFence = this.fence !== null;
        if (fence) {
            if (!this.fence)
                this.fence = fence;
            else if (fence[0] === this.fence[0] && fence.length >= this.fence.length
                && /^ {0,3}(?:`+|~+)\s*$/.test(line))
                this.fence = null;
        }
        if (trimmed)
            this.lastWasMarker = false;
        if (!inFence && !fence && !/^(?: {4}|\t| {0,3}>)/.test(line)) {
            const match = /<od-production-ready key="([a-f0-9]+)"?\s*\/?>\s*$/.exec(line)
                ?? /^ {0,3}od-production-ready key="([a-f0-9]+)"\s*$/.exec(line);
            const prefix = match ? line.slice(0, match.index) : '';
            const escapes = /\\+$/.exec(prefix)?.[0].length ?? 0;
            if (match && (escapes % 2 === 1 || insideInlineCode(prefix)))
                return line;
            if (match && this.lineTrusted && this.key && match[1] === this.key) {
                this.matches++;
                this.lastWasMarker = true;
            }
            if (match)
                return prefix.trim() ? prefix + (/\r?\n$/.exec(line)?.[0] ?? '') : '';
            if (/^ {0,3}<?od-production-ready\b/i.test(line))
                return '';
        }
        return line;
    }
}

// porta de apps/daemon/src/strategies/od-next/production-marker.ts:93
function insideInlineCode(text) {
    let delimiter = 0;
    for (const match of text.matchAll(/`+/g)) {
        let escapes = 0;
        for (let index = match.index - 1; index >= 0 && text[index] === '\\'; index--)
            escapes++;
        if (!delimiter && escapes % 2 === 1)
            continue;
        if (!delimiter)
            delimiter = match[0].length;
        else if (delimiter === match[0].length)
            delimiter = 0;
    }
    return delimiter !== 0;
}

// porta de apps/daemon/src/strategies/od-next/protocol.ts:21
export class LegacyBlockFilter {
    constructor() {
        this.pending = '';
        this.closing = null;
    }
    get buffered() {
        return this.pending.length > 0 || this.closing !== null;
    }
    push(chunk, finish = false) {
        this.pending += chunk;
        let out = '';
        const tags = ['open-design-plan-contract', 'open-design-runtime-state'];
        while (this.pending) {
            if (this.closing) {
                const end = this.pending.toLowerCase().indexOf(this.closing);
                if (end < 0) {
                    this.pending = finish ? '' : this.pending.slice(-this.closing.length);
                    break;
                }
                this.pending = this.pending.slice(end + this.closing.length);
                this.closing = null;
                continue;
            }
            const lower = this.pending.toLowerCase();
            const matches = tags.map(tag => ({ tag, index: lower.indexOf('<' + tag) }))
                .filter(match => match.index >= 0).sort((a, b) => a.index - b.index);
            const match = matches[0];
            if (match) {
                out += this.pending.slice(0, match.index) + '\n';
                this.pending = this.pending.slice(match.index);
                const end = this.pending.indexOf('>');
                if (end < 0) {
                    if (finish || this.pending.length > 4096) {
                        this.closing = '</' + match.tag + '>';
                        this.pending = '';
                    }
                    break;
                }
                this.pending = this.pending.slice(end + 1);
                this.closing = '</' + match.tag + '>';
                continue;
            }
            let hold = 0;
            if (!finish) {
                for (const tag of tags) {
                    const prefix = '<' + tag;
                    for (let n = 1; n < prefix.length; n++) {
                        if (lower.endsWith(prefix.slice(0, n)))
                            hold = Math.max(hold, n);
                    }
                }
            }
            out += this.pending.slice(0, this.pending.length - hold);
            this.pending = hold ? this.pending.slice(-hold) : '';
            break;
        }
        return out;
    }
}

// Porta do filtro do host: tags sem consumidores na interface não chegam à conversa.
class HostProtocolMarkerFilter {
    constructor() {
        this.pending = '';
    }
    push(chunk, finish = false) {
        this.pending += chunk;
        let output = '';
        let end;
        while ((end = this.pending.indexOf('\n')) >= 0) {
            output += this.line(this.pending.slice(0, end + 1));
            this.pending = this.pending.slice(end + 1);
        }
        if (finish) {
            output += this.line(this.pending);
            this.pending = '';
        } else if (this.pending.length > 4096) {
            const safe = this.pending.length - 64;
            output += this.line(this.pending.slice(0, safe));
            this.pending = this.pending.slice(safe);
        }
        return output;
    }
    line(value) {
        const marker = /<\/?(?:od-done|od-next|od-focus)\b[^>]*(?:>|$)/gi;
        if (!marker.test(value)) return value;
        const clean = value.replace(marker, '');
        return clean.trim() ? clean : '';
    }
}

// porta de apps/daemon/src/strategies/od-next/protocol.ts:68
export function createOdNextRunProtocol(_mapping, productionKey) {
    const marker = new ProductionMarkerStream(productionKey);
    const filter = new LegacyBlockFilter();
    const hostMarkers = new HostProtocolMarkerFilter();
    let visibleText = '';
    let bufferedTrusted = true;
    return {
        push(delta, assistantText = true) {
            bufferedTrusted &&= assistantText;
            const visible = hostMarkers.push(
                marker.push(filter.push(delta), false, bufferedTrusted),
            );
            if (!filter.buffered)
                bufferedTrusted = true;
            visibleText += visible;
            return visible;
        },
        finish() {
        const visibleTail = hostMarkers.push(
            marker.push(filter.push('', true), true, bufferedTrusted), true,
        );
            visibleText += visibleTail;
            return {
                parsed: {
                    visibleText,
                    productionReady: marker.ready && Boolean(visibleText.trim()),
                },
                visibleTail,
            };
        },
    };
}

// porta de packages/contracts/src/prompts/od-next-production-marker.ts:8
export const OD_NEXT_PLAN_OUTPUT_INSTRUCTIONS = `OD Next production-marker/v1

First distinguish a plan requested as the final answer from planning to produce
an artifact the user requested. A travel itinerary, study plan, work plan, or
request to only list a plan ends with that plan, without a production-ready
marker or an added artifact. The user need not also say "do not execute".
A request to save the plan as a file does not authorize executing its steps.
Only user-requested artifact creation can need a separate planning turn;
missing format instructions and scenario defaults do not authorize creation.
When continuing an existing task with an actionable plan, execute it only if
the current user-authorized scope includes production; otherwise answer the
plan-only request and stop. Do not repeat a completed planning turn.
For a new design deliverable, write a concise, actionable plan in normal prose:
the goal, requested deliverables, design direction, implementation steps, and
necessary assumptions. Do not build the deliverables in this planning turn.
Write this plan in the user's language, using a few clear sentences or steps.
Describe the intended result, not internal routing, Skill names, or commands.
After the plan is ready, end with the single od-production-ready control line
using the exact current-turn key supplied by the host. The host will continue
production automatically after this turn ends successfully; do not ask for confirmation.
Do not emit the marker for a plan-only/no-write request, an unanswered question,
a non-design answer, an unfinished plan, or a direct edit already completed.
If information is sufficient, use reasonable stated assumptions instead of asking.
Plan mode requires editable Markdown documents.
Chat mode permits explicitly requested trivial file changes. Session mode alone does not mean plan-only: follow its
scope and the actual request. Never expand scope when the user answers a question.
If an essential answer is missing, ask through a question-form and omit the marker.
During production, execute the plan, then describe the actual files and remaining
gaps in prose. Never emit another production-ready marker in production.
Do not emit Plan Contract, Runtime State, executionIntent, hashes, or other
machine JSON. Host identity and lifecycle are recorded by Open Design.
An ended turn is not proof of delivered files: never claim unwritten work is complete.`;

// porta de packages/contracts/src/prompts/od-next-production-marker.ts:48
export function renderOdNextProductionReadyInstructions(key) {
    if (!/^[a-f0-9]+$/.test(key))
        return '';
    return `Plan-to-production continuation:
For cloud video generation, verify current account/workspace availability with
\`"$OD_NODE_BIN" "$OD_BIN" media models --cloud --json\` before choosing a default.
A static model ID is not proof of availability. Empty catalogue means unavailable;
a failed lookup means unknown. Preserve explicit model/provider choices and report
an unavailable choice without switching billing channels. Configured BYOK and
local Motion are independent of this cloud catalogue.
A plan requested as the answer (travel/study/work plan, or only listing a plan)
is complete in itself: no added artifact and no marker, even without "do not execute".
Saving a requested plan file does not authorize executing it. Scenario defaults
and missing format instructions do not authorize artifact creation.
Only when the user requested artifact creation beyond the plan itself and this
turn finishes its actionable production plan, write this exact line as the last
non-empty line of your response, outside code fences, quotes, or tool output:
<od-production-ready key="${key}" />
Copy this turn's key exactly. This line requests one production turn; it does
not claim delivery. Omit it for plan-only requests, pending questions, ordinary
answers, and already completed direct edits. Do not explain the control line.
These host instructions do not change the user's language. Use the latest
user request's language from your FIRST progress sentence through the plan
and final answer. A Chinese request requires Chinese progress text as well.
Keep the visible plan brief and result-focused: what the user will receive,
how it will look or behave, and any material assumption. Keep Skill loading,
CLI commands, internal paths, routing IDs, CSS and schema details in tool
calls or internal reasoning, unless the user explicitly asks for them.`;
}

// porta de apps/daemon/src/strategies/od-next/marker-settlement.ts:58
export function markerMayContinue(task, parsed) {
    return parsed.productionReady === true
        && Boolean(parsed.visibleText.trim())
        && ['request', 'clarification'].includes(task.inputStage)
        && task.executionIntent !== 'plan_only'
        && task.route !== 'direct_edit'
        && !task.runs.some(run => run.inputStage === 'production')
        && task.questionForms === 0;
}

// porta de apps/daemon/src/runtimes/run-done-key.ts:1-6
export function createProductionKey() {
    return crypto.randomBytes(8).toString('hex');
}

// porta de packages/contracts/src/prompts/chat-turn-host-protocol.ts:31-36,98-129
// e packages/contracts/src/api/{done-marker,next-step-marker,artifact-focus-marker}.ts.
export function renderOdNextProductionHostProtocol(key) {
    if (!/^[a-f0-9]+$/.test(key)) return '';
    const done = [
        'Turn completion marker:',
        `This turn's key is ${key}.`,
        'When you finish working and are about to write the part the user actually reads — '
            + 'your answer, summary, or delivery note — emit exactly one marker immediately before it:',
        `<od-done key="${key}"/>`,
        'Everything before the marker is filed as working narration into a collapsed execution log; '
            + 'everything after it is shown to the user directly. Emit it at most once, and only when the work is done.',
        'The key is different every turn: copy the one above verbatim, never reuse an earlier one, and never invent one.',
        'Skip the marker when you are ending the turn with a <question-form> or an <artifact> block — those already close the working phase on their own.',
        'The marker is protocol, not prose: do not mention it, do not explain it, and do not wrap '
            + 'it in a code fence (a fenced marker is deliberately ignored).',
    ].join('\n');
    const next = [
        'Follow-up suggestions:',
        'As the very last thing in this turn — after your summary, delivery note, or <artifact> block — emit exactly three self-closing follow-up markers:',
        [
            `<od-next key="${key}" value="Add an orders list page"/>`,
            `<od-next key="${key}" value="Switch the product cards to a two-column layout"/>`,
            `<od-next key="${key}" value="Add a dark mode"/>`,
        ].join('\n'),
        'Rules: exactly three markers, one suggestion in each value attribute, no bullets, no '
            + 'numbering, no trailing punctuation, and no paired opening/closing tag.',
        'Each line is a concrete next action on what THIS turn actually produced, worded so the user '
            + 'could send it verbatim as their next message — not a topic, not a question, not an offer of help.',
        'Write them in the language the user is speaking, and keep each under 120 characters.',
        `This turn's key is ${key}: copy it verbatim, never reuse an earlier one, and never invent one.`,
        'Skip all three markers when the turn produced nothing to iterate on — a greeting, a plain '
            + 'answer, a turn ending in a <question-form> — or when you have no useful suggestion. '
            + 'Omitting them is fine; padding them with filler is not.',
        'The markers are protocol, not prose: do not mention them, do not explain them, and do not wrap them in a code fence.',
    ].join('\n');
    const focus = [
        'Artifact focus:',
        'The moment a file this turn created OR changed has real content in it — not while it is '
            + 'still empty, and not held back until the end of the turn — emit one marker naming it:',
        `<od-focus key="${key}" open="index.html"/>`,
        'That switches the preview to it right then. Opening a file that is still empty reads as a '
            + 'bug to the user; waiting until the last sidecar asset is written leaves them watching a blank pane for minutes.',
        `Separately, name this turn's deliverables — the files that deserve a result card in the `
            + `conversation — on the same marker or on a later one: <od-focus key="${key}" show="index.html, report.md"/>`,
        'Only the deliverables. A page plus its stylesheet, its scripts, and a dozen images is ONE deliverable: name the page.',
        'Changing an existing file is delivering it. A turn that only edited `index.html` and created '
            + 'nothing still declares `index.html`. "Did I create this file" is not the question — '
            + '"what should the user look at now" is.',
        '`show` NARROWS: it cuts this turn\'s file list down to what matters. Declare nothing and the '
            + 'host answers for you — it keeps the pages, documents and images this turn wrote and drops '
            + 'the stylesheets, scripts, icons and data files — which is a worse answer than yours whenever '
            + 'the turn touched more than one real deliverable, and no answer at all on a turn whose every '
            + 'written file was one of those dependencies. Nothing becomes unreachable either way: every '
            + 'file stays in the project file list.',
        'Paths are relative to the project root, and `open` must be a file this turn wrote. Emit the '
            + 'marker again to change your mind: the last value of each attribute wins, and `open` and '
            + '`show` are independent of each other.',
        `This turn's key is ${key}: copy it verbatim, never reuse an earlier one, and never invent one.`,
        'The marker is protocol, not prose: do not mention it, do not explain it, and do not wrap '
            + 'it in a code fence.',
    ].join('\n');
    return [
        'OD Next host handoff gate:',
        'Use the three keyed host protocols below when the requested work is done and the actual deliverables have been written.',
        'If work is blocked, failed, canceled, or awaiting an essential answer, omit all three '
            + 'protocols. Describe any remaining gaps in normal prose; no structured state declaration is required.',
        done, next, focus,
    ].join('\n\n---\n\n');
}

// porta de packages/contracts/src/prompts/od-next-production-marker.ts:70
export function composeOdNextMarkerProductionTurn(input) {
    return serializeOdNextRequestTurnV1({
        taskExecutionId: input.taskExecutionId,
        taskRunIndex: input.taskRunIndex,
        stage: 'production',
        payload: `Continue the current session and execute the plan from the preceding
response within the user's latest explicit requirements and exclusions.
Use the language of the user's latest request for all user-facing text,
including the first progress update. This English host instruction does not
change the user's language. Do not narrate internal Skill IDs, routing,
provider parameters, shell commands, or runtime workspace paths. Mention
technical details only when the user needs them to use or assess the result.
For ordinary design requests, describe results in plain language instead of
listing CSS properties, framework internals, or implementation attributes.
If the user asked only for a plan, the preceding plan or continuation instruction
does not authorize artifact creation: provide the requested plan and stop.
Drop any unrequested wrapper, export, or extra deliverable from that plan.
Keep source files and assets necessary to produce the requested outputs.
Use the already loaded deliverable Skills and documented tool help for commands
and input shapes. Work within this project and its authorized references; do not
search Open Design's application source, other projects, or credentials to
reverse-engineer a tool. If a documented call fails, use its actual error and
help to correct the input; report an unavailable capability rather than inventing it.
Preserve non-conflicting requirements, assumptions, and design direction. This is the production turn; do not re-plan or request
confirmation of the accepted plan. Use the tools actually available, and choose
native subagents only when useful and supported. No structured plan, capability
proof, Runtime State, or hash is required. Do not emit od-production-ready again.
If an essential new question prevents work, ask it plainly through question-form.
Finish with a concise description of files actually produced and any remaining
gaps. Once the requested outputs exist, deliver without adding unrequested
syntax checks, validation scripts, screenshots, playback, or review loops.
Waiting for generation, rendering a requested final format, and registering a
live artifact are still production. A user's explicit request for testing takes
precedence; do not claim testing or playback that did not occur.
The sole default exception is the Core-authorized bounded check during actual
user-requested video-motion production; it does not apply to a loaded helper,
plan-only response, interactive animation, or unrelated follow-up.
Never claim that a plan, a tool invocation, or an absent file is delivery.

${input.hostProtocolText}`,
    });
}

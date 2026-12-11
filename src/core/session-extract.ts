import type { FindKind, SessionTurn, ToolKind } from '../shared/api.js';
import { parseDurationMs, type RawStep } from '../host/schemas.js';
import { stepState, toolKind, uriToDisplay } from '../agents/steps.js';
import { hostEnums } from '../host/enums.js';

/**
 * What the local search index keeps from a conversation: the user's
 * messages, the agent's visible replies, commands, file paths and code. Each
 * piece is capped so one pasted log or generated file cannot bloat the index.
 * Tool output (file contents, command output) is never kept.
 */
export interface IndexItem {
  /** kind */
  k: FindKind;
  /** step index */
  s: number;
  /** text */
  t: string;
  /** step time */
  a?: string;
  /** code language, or read / edit / search for a path */
  x?: string;
}

export const CAPS: Record<FindKind, number> = { message: 4000, reply: 6000, command: 600, path: 400, code: 4000 };
const PROMPT_PREVIEW = 400;
const REPLY_PREVIEW = 240;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);

const cap = (text: string, kind: FindKind) => (text.length > CAPS[kind] ? `${text.slice(0, CAPS[kind] - 1)}…` : text);
const oneLine = (text: string, max: number) => {
  const s = text.replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

function args(step: Obj): Obj | undefined {
  const json = str(obj(obj(step.metadata)?.toolCall)?.argumentsJson);
  if (!json) return undefined;
  try {
    return obj(JSON.parse(json));
  } catch {
    return undefined;
  }
}

const FENCE = /```([\w+#.-]*)[^\n]*\n([\s\S]*?)```/g;

/** Fenced code blocks in a Markdown reply. */
export function codeBlocks(text: string): { lang: string; code: string }[] {
  const out: { lang: string; code: string }[] = [];
  for (const m of text.matchAll(FENCE)) {
    const code = m[2]!.replace(/\s+$/, '');
    if (code.trim()) out.push({ lang: m[1] || '', code });
  }
  return out;
}

const PATH_KEYS = ['AbsolutePath', 'Path', 'path', 'TargetFile', 'File', 'file_path', 'DirectoryPath', 'SearchPath'];
const CODE_KEYS = ['Content', 'CodeContent', 'Replacement', 'ReplacementContent'];

/** Language from a file extension, for code written by a tool. */
const langOf = (path: string | undefined) => /\.([a-z0-9]+)$/i.exec(path ?? '')?.[1]?.toLowerCase() ?? '';

/** Search items of a run of steps whose first step has index `base`. */
export function extractItems(steps: readonly RawStep[], base = 0): IndexItem[] {
  const items: IndexItem[] = [];
  const seenPaths = new Set<string>();
  for (let j = 0; j < steps.length; j++) {
    const i = base + j;
    const step = steps[j] as Obj;
    const type = hostEnums.note('stepType', str(step.type));
    const at = str(obj(step.metadata)?.createdAt);
    const push = (k: FindKind, t: string | undefined, x?: string) => {
      if (t && t.trim()) items.push({ k, s: i, t: cap(t, k), ...(at ? { a: at } : {}), ...(x ? { x } : {}) });
    };

    if (type === 'USER_INPUT') push('message', str(obj(step.userInput)?.userResponse));
    const planner = obj(step.plannerResponse);
    if (planner) {
      const reply = str(planner.response) ?? str(planner.modifiedResponse);
      if (reply) {
        push('reply', reply);
        for (const b of codeBlocks(reply)) push('code', b.code, b.lang || undefined);
      }
    }

    const a = args(step);
    const toolName = str(obj(obj(step.metadata)?.toolCall)?.name);
    const run = obj(step.runCommand);
    const command = str(run?.commandLine) ?? str(run?.proposedCommandLine) ?? (toolName && toolKind(toolName) === 'command' ? str(a?.CommandLine) ?? str(a?.Command) : undefined);
    if (command) push('command', command);

    const kind: ToolKind | undefined = toolName ? toolKind(toolName) : undefined;
    const viewed = str(obj(step.viewFile)?.absolutePathUri);
    const action = obj(obj(step.codeAction)?.actionResult);
    const edited = str(obj(action?.edit)?.absoluteUri);
    const fromArgs = PATH_KEYS.map((key) => str(a?.[key])).find(Boolean);
    const path = viewed ?? edited ?? (kind === 'read' || kind === 'edit' || kind === 'search' ? fromArgs : undefined);
    if (path) {
      const display = uriToDisplay(path);
      const pathKind = viewed ? 'read' : edited ? 'edit' : kind!;
      const key = `${pathKind}|${display}`;
      // One hit per file and action is enough; the first step locates it.
      if (!seenPaths.has(key)) {
        seenPaths.add(key);
        push('path', display, pathKind);
      }
    }

    if (kind === 'edit') {
      const code = CODE_KEYS.map((key) => str(a?.[key])).find(Boolean);
      if (code) push('code', code, langOf(fromArgs) || undefined);
    }
  }
  return items;
}

/** Index of the first step that is not finished yet: everything before it will not change. */
export function settledSteps(steps: readonly RawStep[]): number {
  for (let i = 0; i < steps.length; i++) {
    const st = stepState(str((steps[i] as Obj).status));
    if (st === 'running' || st === 'pending' || st === 'waiting') return i;
  }
  return steps.length;
}

/** Markdown reduced to its words for a one-line preview: no code blocks, headings or emphasis marks. */
export function plain(md: string): string {
  return md
    .replace(FENCE, ' ')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/(\*\*|__|~~)(.+?)\1/g, '$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
}

/**
 * User turns: each user message and everything the agent did until the next
 * one. `steps` starts at absolute index `base`; turn numbers start at `first`.
 */
export function extractTurns(steps: readonly RawStep[], base = 0, first = 0): SessionTurn[] {
  const turns: SessionTurn[] = [];
  let cur: SessionTurn | undefined;
  let lastTime: string | undefined;
  const close = () => {
    if (!cur) return;
    const start = Date.parse(cur.at ?? '');
    const end = Date.parse(lastTime ?? '');
    if (Number.isFinite(start) && Number.isFinite(end) && end >= start) cur.durationMs = end - start;
    turns.push(cur);
  };
  steps.forEach((raw, j) => {
    const i = base + j;
    const step = raw as Obj;
    const type = hostEnums.note('stepType', str(step.type));
    const meta = obj(step.metadata);
    const at = str(meta?.createdAt);
    if (type === 'USER_INPUT') {
      close();
      const text = str(obj(step.userInput)?.userResponse) ?? '';
      cur = { index: first + turns.length, step: i, endStep: i, at, prompt: oneLine(text, PROMPT_PREVIEW), steps: 0, tools: {} };
      lastTime = str(meta?.completedAt) ?? at;
      return;
    }
    if (!cur) return;
    cur.endStep = i;
    cur.steps++;
    lastTime = str(meta?.completedAt) ?? at ?? lastTime;
    const toolName = str(obj(meta?.toolCall)?.name);
    if (toolName) {
      const k = toolKind(toolName, str(meta?.toolSource));
      cur.tools[k] = (cur.tools[k] ?? 0) + 1;
    }
    const reply = str(obj(step.plannerResponse)?.response);
    if (reply && !cur.reply) cur.reply = oneLine(plain(reply), REPLY_PREVIEW);
  });
  close();
  return turns;
}

/** A text lowercased for search, made once and kept with the index rather than on every query. */
export interface Folded {
  lower: string;
  /**
   * Only when lowercasing changed the length (`İ` becomes `i` plus a combining dot): for each
   * position in `lower`, and one past its end, where its character starts in the original text.
   */
  from?: Uint32Array;
}

export function fold(text: string): Folded {
  const lower = text.toLowerCase();
  // Most text is lowercase already (paths, commands, code): keep one string, not two.
  if (lower === text) return { lower: text };
  if (lower.length === text.length) return { lower };
  // No character gets shorter when lowercased, so only those that grow need mapping back. So far
  // that is İ alone, one code unit longer each time: when that accounts for all the growth, the
  // map is made without lowercasing again, character by character.
  const from = new Uint32Array(lower.length + 1);
  let dotted = 0;
  for (let i = text.indexOf('\u0130'); i >= 0; i = text.indexOf('\u0130', i + 1)) dotted++;
  if (lower.length - text.length === dotted) {
    let to = 0;
    for (let at = 0; at < text.length; at++) {
      from[to++] = at;
      if (text.charCodeAt(at) === 0x130) from[to++] = at;
    }
  } else {
    let at = 0;
    let to = 0;
    for (const ch of text) {
      const end = to + ch.toLowerCase().length;
      from.fill(at, to, Math.min(end, lower.length));
      at += ch.length;
      to = end;
    }
  }
  from[lower.length] = text.length;
  return { lower, from };
}

/** A range in `folded.lower` as the same range of the original text, whole characters only. */
function unfold(folded: Folded, a: number, b: number): [number, number] {
  const from = folded.from;
  if (!from) return [a, b];
  // A match that ends inside what one character became covers that whole character.
  let end = b;
  while (end < folded.lower.length && from[end] === from[b - 1]) end++;
  return [from[a]!, from[end]!];
}

/**
 * Case-insensitive AND of whitespace-separated, lowercased terms; returns match ranges in `text`.
 * `folded` is `fold(text)`, passed in by callers that keep it.
 */
export function matchTerms(text: string, terms: readonly string[], folded: Folded = fold(text)): [number, number][] | null {
  const ranges: [number, number][] = [];
  for (const term of terms) {
    const at = folded.lower.indexOf(term);
    if (at < 0) return null;
    ranges.push(unfold(folded, at, at + term.length));
  }
  return ranges.sort((a, b) => a[0] - b[0]);
}

/**
 * An excerpt that starts shortly before the first match (so a one-line view
 * still shows it), with ranges moved into it.
 */
export function excerpt(text: string, ranges: [number, number][], before = 24, span = 180): { text: string; ranges: [number, number][] } {
  const flat = text.replace(/\s/g, ' ');
  const first = ranges[0] ?? [0, 0];
  const start = Math.max(0, first[0] - before);
  const end = Math.min(flat.length, Math.max(first[1], start + span));
  const lead = start > 0 ? '…' : '';
  const tail = end < flat.length ? '…' : '';
  const shift = start - lead.length;
  return {
    text: `${lead}${flat.slice(start, end)}${tail}`,
    ranges: ranges.filter(([a, b]) => a >= start && b <= end).map(([a, b]) => [a - shift, b - shift] as [number, number]),
  };
}

export interface ExportedStep {
  step: number;
  type: string;
  state: string;
  at?: string;
  role?: 'user' | 'agent';
  text?: string;
  /** The agent's thinking, only when asked for and only where Antigravity kept it. */
  thinking?: string;
  thinkingMs?: number;
  tool?: string;
  target?: string;
  command?: string;
  exitCode?: number;
}

/** What goes into an export besides what the user wrote and what the agent replied. */
export interface ExportOptions {
  /** The agent's thinking, where Antigravity kept it. Off by default. */
  thinking?: boolean;
  /** Each tool call with what it acted on (never its output). On by default. */
  tools?: boolean;
}

function exportStep(raw: RawStep, i: number): ExportedStep {
  const step = raw as Obj;
  const meta = obj(step.metadata);
  const type = hostEnums.note('stepType', str(step.type)) || 'UNKNOWN';
  const out: ExportedStep = { step: i, type, state: stepState(str(step.status)) };
  const at = str(meta?.createdAt);
  if (at) out.at = at;
  if (type === 'USER_INPUT') {
    out.role = 'user';
    out.text = str(obj(step.userInput)?.userResponse);
  }
  const planner = obj(step.plannerResponse);
  const reply = str(planner?.response);
  if (reply) {
    out.role = 'agent';
    out.text = reply;
  }
  const thought = str(planner?.thinking);
  if (thought) {
    out.thinking = thought.trim();
    const ms = parseDurationMs(str(planner?.thinkingDuration));
    if (ms !== undefined) out.thinkingMs = Math.round(ms);
  }
  const call = obj(meta?.toolCall);
  const name = str(call?.name);
  if (name) {
    out.tool = name;
    const a = args(step);
    const target = PATH_KEYS.map((k) => str(a?.[k])).find(Boolean) ?? str(a?.Query) ?? str(a?.query) ?? str(a?.Url) ?? str(a?.url);
    if (target) out.target = uriToDisplay(target);
  }
  const run = obj(step.runCommand);
  const command = str(run?.commandLine) ?? str(run?.proposedCommandLine) ?? (name && toolKind(name) === 'command' ? str(args(step)?.CommandLine) : undefined);
  if (command) out.command = command;
  const exit = run?.exitCode;
  if (typeof exit === 'number') out.exitCode = exit;
  const viewed = str(obj(step.viewFile)?.absolutePathUri);
  if (viewed && !out.target) out.target = uriToDisplay(viewed);
  return out;
}

/**
 * A conversation as structured JSON: what the user wrote, what the agent
 * replied, and each tool call with what it acted on. File contents and command
 * output are left out on purpose — they are large and often sensitive. Steps
 * keep Antigravity's own numbers, also when tool calls are left out.
 */
export function exportSteps(steps: readonly RawStep[], opts: ExportOptions = {}): ExportedStep[] {
  const out: ExportedStep[] = [];
  steps.forEach((raw, i) => {
    const s = exportStep(raw, i);
    if (!opts.thinking) {
      delete s.thinking;
      delete s.thinkingMs;
    }
    if (opts.tools === false && !s.text && !s.thinking) return;
    if (opts.tools === false) {
      for (const k of ['tool', 'target', 'command', 'exitCode'] as const) delete s[k];
    }
    out.push(s);
  });
  return out;
}

/** What a Markdown export says about the conversation above its first message. */
export interface MarkdownHead {
  title: string;
  /** The workspace folder; only its last part is written. */
  workspace?: string;
  createdAt?: string;
}

/** A code span that survives backticks in the text. */
export function codeSpan(text: string): string {
  const one = text.replace(/\s*\n\s*/g, ' ').trim();
  const longest = Math.max(0, ...[...one.matchAll(/`+/g)].map((m) => m[0].length));
  const ticks = '`'.repeat(longest + 1);
  const pad = one.startsWith('`') || one.endsWith('`') ? ' ' : '';
  return `${ticks}${pad}${one}${pad}${ticks}`;
}

/** A fence longer than any backtick run inside the text. */
function fenced(text: string, indent: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`{3,}/g)].map((m) => m[0].length));
  const fence = '`'.repeat(longest + 1);
  return [fence, ...text.split('\n'), fence].map((l) => (l ? indent + l : l)).join('\n');
}

const COMMAND_LINES = 20;
const COMMAND_CHARS = 2000;
const TARGET_CHARS = 400;

/** A long command (a heredoc can carry a whole file) is shortened; the JSON export keeps it whole. */
function clipCommand(command: string): string {
  let lines = command.replace(/\s+$/, '').split('\n');
  let cut = false;
  if (lines.length > COMMAND_LINES) {
    lines = lines.slice(0, COMMAND_LINES);
    cut = true;
  }
  let text = lines.join('\n');
  if (text.length > COMMAND_CHARS) {
    text = text.slice(0, COMMAND_CHARS);
    cut = true;
  }
  return cut ? `${text}\n…` : text;
}

const VERBS: Record<string, string> = { command: 'Ran', read: 'Read', edit: 'Edited', search: 'Searched', browser: 'Opened' };
/** Antigravity's own tools that act on the conversation rather than on a target, in words. */
const NAMED: Record<string, string> = { invoke_subagent: 'Started a subagent', manage_subagents: 'Managed subagents', ask_question: 'Asked a question' };

function toolLine(s: ExportedStep): string | undefined {
  const kind = toolKind(s.tool!);
  if (kind === 'plan') return undefined;
  const state = s.exitCode !== undefined ? `exit ${s.exitCode}` : s.state === 'error' ? 'failed' : s.state === 'cancelled' ? 'cancelled' : s.state === 'waiting' ? 'waiting for approval' : s.state === 'done' ? '' : 'not finished';
  const tail = state ? ` · ${state}` : '';
  const command = kind === 'command' ? s.command : undefined;
  if (command) {
    const text = clipCommand(command);
    if (!text.includes('\n')) return `- Ran ${codeSpan(text)}${tail}`;
    return `- Ran${tail}\n\n${fenced(text, '  ')}`;
  }
  const target = s.target ? codeSpan(s.target.length > TARGET_CHARS ? `${s.target.slice(0, TARGET_CHARS - 1)}…` : s.target) : '';
  const named = NAMED[s.tool!];
  if (named) return `- ${named}${tail}`;
  const verb = VERBS[kind];
  if (verb) return `- ${verb} ${target || codeSpan(s.tool!)}${tail}`;
  return `- ${kind === 'mcp' ? 'Called' : 'Used'} ${codeSpan(s.tool!)}${target ? ` ${target}` : ''}${tail}`;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
function localStamp(iso: string | undefined): string | undefined {
  const d = iso ? new Date(iso) : undefined;
  if (!d || Number.isNaN(d.getTime())) return undefined;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function seconds(ms: number): string {
  if (ms < 1000) return '<1 s';
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

/**
 * A conversation as Markdown, laid out like Antigravity's own export (### User
 * Input / ### Planner Response) but with its real title, one answer block per
 * turn, the files each tool call acted on and, when asked for, the thinking in
 * a folded block. Like the JSON export it never holds file contents or command
 * output.
 */
export function conversationMarkdown(head: MarkdownHead, steps: readonly RawStep[], opts: ExportOptions = {}): string {
  const lines: string[] = [`# ${head.title.replace(/\s+/g, ' ').trim() || 'Conversation'}`];
  const about = ['Antigravity', head.workspace?.split(/[\\/]/).filter(Boolean).pop(), localStamp(head.createdAt)].filter(Boolean);
  lines.push('', `_${about.join(' · ')}_`);
  let section: 'user' | 'agent' | undefined;
  let last: 'block' | 'item' | undefined;
  const open = (who: 'user' | 'agent') => {
    if (section === who && who === 'agent') return;
    lines.push('', who === 'user' ? '### User Input' : '### Planner Response');
    section = who;
    last = undefined;
  };
  const block = (text: string) => {
    lines.push('', text);
    last = 'block';
  };
  const item = (text: string) => {
    if (last !== 'item') lines.push('');
    lines.push(text);
    last = 'item';
  };
  for (const s of exportSteps(steps, { thinking: opts.thinking, tools: opts.tools !== false })) {
    if (s.role === 'user') {
      if (!s.text) continue;
      open('user');
      block(s.text.trim());
      continue;
    }
    if (s.thinking) {
      open('agent');
      const took = s.thinkingMs !== undefined ? ` · ${seconds(s.thinkingMs)}` : '';
      block(`<details>\n<summary>Thinking${took}</summary>\n\n${s.thinking}\n\n</details>`);
    }
    if (s.role === 'agent' && s.text) {
      open('agent');
      block(s.text.trim());
    }
    if (s.tool && opts.tools !== false) {
      const line = toolLine(s);
      if (line) {
        open('agent');
        item(line);
      }
    }
  }
  return `${lines.join('\n')}\n`;
}

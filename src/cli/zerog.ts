// `zerog`: ZeroG on the command line, while ZeroG runs inside Antigravity.
//
//   zerog status | quota | accounts | usage [--range today|7d|30d] | tasks   [--json]
//   zerog switch <account id | masked address prefix> --yes [--force]
//   zerog help | --version
//
// Built to sidecars/hub/app/<version>/bin/zerog.mjs; ~/.zerog/bin/zerog(.cmd) starts it
// (src/server/cli-shims.ts).
import {
  CLI_VERSION,
  ClientError,
  clean,
  fmtLocal,
  fmtRelative,
  fmtTokens,
  fmtUsd,
  fmtWhen,
  getAccounts,
  getQuota,
  getStatus,
  getSwitchCheck,
  getTasks,
  getUsage,
  isUsageRange,
  matchAccounts,
  startSwitch,
  USAGE_RANGES,
  ZeroGClient,
  type AccountView,
  type ClientOptions,
} from './client.js';

declare const __ZEROG_CLI_ENTRY__: string;

export interface CliIO {
  /** Standard output and error; each call gets complete lines. */
  out: (text: string) => void;
  err: (text: string) => void;
  env: NodeJS.ProcessEnv;
  /** Colours only on a terminal (and never with NO_COLOR). */
  isTTY: boolean;
  home?: string;
  now?: () => Date;
  /** Passed to the client (tests). */
  client?: Omit<ClientOptions, 'env' | 'home'>;
}

const USAGE = `zerog ${CLI_VERSION}: ZeroG-AGY-Toolkit from the command line (ZeroG must be running in Antigravity)

Usage: zerog <command> [options]

Commands
  status                 ZeroG version, connection to Antigravity, account and plan
  quota                  Quota left in every group and window, and when each resets
  accounts               Accounts ZeroG has seen: plan, last quota, saved sign-in, current
  usage [--range R]      Calls, tokens and estimated cost; R = today (default), 7d or 30d
  tasks                  Conversations whose agent is running or waiting for approval
  switch <account> --yes Switch Antigravity to another account with a saved sign-in
                         (<account> = id or the start of the masked address). Antigravity
                         closes and starts again. Without --yes it only shows what would
                         happen. --force also switches while tasks are running.
  help                   This text

Options
  --json                 Print JSON instead of a table
  --version              Print the version

The connection details are read from ~/.zerog/endpoint.json (ZEROG_ENDPOINT_FILE overrides).
`;

interface Args {
  command: string;
  positional: string[];
  json: boolean;
  yes: boolean;
  force: boolean;
  help: boolean;
  version: boolean;
  range?: string;
  unknown: string[];
}

function parseArgs(argv: readonly string[]): Args {
  const a: Args = { command: '', positional: [], json: false, yes: false, force: false, help: false, version: false, unknown: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--json') a.json = true;
    else if (arg === '--yes' || arg === '-y') a.yes = true;
    else if (arg === '--force') a.force = true;
    else if (arg === '--help' || arg === '-h') a.help = true;
    else if (arg === '--version' || arg === '-v' || arg === '-V') a.version = true;
    else if (arg === '--range') a.range = argv[++i] ?? '';
    else if (arg.startsWith('--range=')) a.range = arg.slice('--range='.length);
    else if (arg.startsWith('-') && arg !== '-') a.unknown.push(arg);
    else if (!a.command) a.command = arg;
    else a.positional.push(arg);
  }
  return a;
}

// ── Output ──────────────────────────────────────────────────────────────────

interface Paint {
  bold: (s: string) => string;
  dim: (s: string) => string;
  red: (s: string) => string;
  yellow: (s: string) => string;
  green: (s: string) => string;
}

const sgr = (on: number, off: number) => (s: string) => `\u001b[${on}m${s}\u001b[${off}m`;
const COLOURS: Paint = { bold: sgr(1, 22), dim: sgr(2, 22), red: sgr(31, 39), yellow: sgr(33, 39), green: sgr(32, 39) };
const PLAIN: Paint = { bold: (s) => s, dim: (s) => s, red: (s) => s, yellow: (s) => s, green: (s) => s };

/** Columns a string takes in a terminal: East Asian wide characters and emoji count twice. */
export function displayWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u.test(ch) ? 2 : 1;
  return w;
}

function clip(s: string, max: number): string {
  const text = clean(s).trim();
  if (displayWidth(text) <= max) return text;
  let out = '';
  for (const ch of text) {
    if (displayWidth(out + ch) > max - 1) break;
    out += ch;
  }
  return `${out}…`;
}

type Cell = string | { text: string; paint?: (s: string) => string; right?: boolean };

/** A plain table: header row, columns padded to the widest cell, two spaces apart. */
export function table(headers: readonly string[], rows: readonly Cell[][], paint: Paint): string {
  const cells = rows.map((r) => r.map((c) => (typeof c === 'string' ? { text: c } : c)));
  const widths = headers.map((h, i) => Math.max(displayWidth(h), ...cells.map((r) => displayWidth(r[i]?.text ?? ''))));
  const line = (parts: string[]) => parts.join('  ').replace(/\s+$/, '');
  const head = line(headers.map((h, i) => paint.bold(h) + ' '.repeat(widths[i]! - displayWidth(h))));
  const body = cells.map((r) =>
    line(
      headers.map((_, i) => {
        const c = r[i] ?? { text: '' };
        const pad = ' '.repeat(widths[i]! - displayWidth(c.text));
        const text = c.paint ? c.paint(c.text) : c.text;
        return c.right ? pad + text : text + pad;
      }),
    ),
  );
  return `${[head, ...body].join('\n')}\n`;
}

const pctPaint = (pct: number, p: Paint) => (pct <= 10 ? p.red : pct <= 30 ? p.yellow : undefined);

function keyValues(pairs: Array<[string, string]>, paint: Paint): string {
  const w = Math.max(...pairs.map(([k]) => k.length));
  return pairs.map(([k, v]) => `${paint.dim(k.padEnd(w))}  ${v}`).join('\n') + '\n';
}

// ── Commands ────────────────────────────────────────────────────────────────

export async function run(argv: readonly string[], io: CliIO): Promise<number> {
  const args = parseArgs(argv);
  const paint = io.isTTY && !io.env.NO_COLOR ? COLOURS : PLAIN;
  const now = io.now ?? (() => new Date());
  const say = (text: string) => io.out(text.endsWith('\n') ? text : `${text}\n`);
  const fail = (text: string, code = 1) => {
    io.err(`zerog: ${clean(text)}\n`);
    return code;
  };
  const json = (data: unknown) => say(JSON.stringify(data, null, 2));
  const emit = (data: unknown) => {
    json(data);
    return 0;
  };

  if (args.version) {
    say(CLI_VERSION);
    return 0;
  }
  if (args.help || !args.command || args.command === 'help') {
    say(USAGE);
    return 0;
  }
  if (args.unknown.length) return fail(`unknown option ${args.unknown.join(', ')} (see "zerog help")`, 2);

  const client = new ZeroGClient({ ...io.client, env: io.env, ...(io.home ? { home: io.home } : {}) });

  try {
    switch (args.command) {
      case 'status': {
        const s = await getStatus(client);
        if (args.json) return emit(s);
        const pairs: Array<[string, string]> = [
          ['ZeroG', `${s.version} (${s.mode})`],
          ['Antigravity', s.connected ? paint.green(`connected${s.antigravity ? ` (language server ${s.antigravity})` : ''}`) : paint.red(`not connected (${clean(s.problem ?? 'unknown')})`)],
          ['Account', s.account ? clean(s.account.masked) : s.connected ? 'nobody signed in' : 'unknown'],
        ];
        if (s.account) pairs.push(['Plan', s.account.plan ? clean(s.account.plan) : 'unknown']);
        if (s.account?.signInValid === false) pairs.push(['Sign-in', paint.red('no longer valid: sign in again in Antigravity')]);
        say(keyValues(pairs, paint));
        return 0;
      }

      case 'quota': {
        const q = await getQuota(client);
        if (args.json) return emit(q);
        if (!q.windows.length) {
          say('Antigravity reported no quota.');
          return 0;
        }
        const t = now();
        const rows = q.windows.map((w): Cell[] => [
          clip(w.group, 32),
          clip(w.window || w.label, 16),
          { text: `${w.remainingPct}%`, right: true, paint: pctPaint(w.remainingPct, paint) },
          w.resetsAt ? fmtWhen(w.resetsAt, t) : '',
          w.runsOutAt ? { text: `~${fmtLocal(w.runsOutAt, t)} (est.)`, paint: paint.yellow } : '',
        ]);
        if (q.account) say(paint.dim(`Quota of ${clean(q.account)}`));
        say(table(['GROUP', 'WINDOW', 'LEFT', 'RESETS', 'RUNS OUT'], rows, paint));
        return 0;
      }

      case 'accounts': {
        const a = await getAccounts(client);
        if (args.json) return emit(a);
        if (!a.accounts.length) {
          say('ZeroG has not seen any account yet.');
          return 0;
        }
        const t = now();
        const rows = a.accounts.map((acc): Cell[] => [
          acc.current ? { text: '*', paint: paint.green } : '',
          acc.id,
          clip(acc.masked, 40),
          clip(acc.plan ?? '', 20),
          clip(acc.quota ? acc.quota.groups.map((g) => `${g.name} ${g.remainingPct}%`).join(', ') : '', 48),
          acc.quota ? fmtRelative(acc.quota.at, t) : '',
          acc.savedSignIn === null ? '-' : acc.savedSignIn ? 'yes' : 'no',
        ]);
        say(table(['', 'ID', 'ACCOUNT', 'PLAN', 'LAST QUOTA', 'AS OF', 'SAVED SIGN-IN'], rows, paint));
        say(paint.dim(`* signed in now${a.switchSupported ? '' : ' · saved sign-ins and switching are not available here'}`));
        return 0;
      }

      case 'usage': {
        const range = args.range ?? 'today';
        if (!isUsageRange(range)) return fail(`--range must be one of ${USAGE_RANGES.join(', ')}`, 2);
        const u = await getUsage(client, range);
        if (args.json) return emit(u);
        const t = now();
        const tk = u.tokens;
        const pairs: Array<[string, string]> = [
          ['Range', `${range} (${fmtLocal(u.from, t)} – ${fmtLocal(u.to, t)})`],
          ['Calls', String(u.calls)],
          ['Tokens', `${fmtTokens(tk.total)}  (input ${fmtTokens(tk.input)} + output ${fmtTokens(tk.output)}, of it thinking ${fmtTokens(tk.thinking)})`],
          ['Cache reads', `${fmtTokens(tk.cacheRead)}  (the conversation read again on every call; not in Tokens)`],
        ];
        if (u.cacheHitRate !== undefined) pairs.push(['Cache hits', `${Math.round(u.cacheHitRate * 100)}%`]);
        if (u.estimatedCostUsd !== undefined) {
          pairs.push(['Cost', `${fmtUsd(u.estimatedCostUsd)} (estimated${u.unpricedModels.length ? `; ${u.unpricedModels.length} model(s) without a price` : ''})`]);
        }
        if (u.sessionsFailed) pairs.push(['Note', paint.yellow(`${u.sessionsFailed} conversation(s) could not be read`)]);
        say(keyValues(pairs, paint));
        if (u.models.length) {
          const rows = u.models.slice(0, 12).map((m): Cell[] => [
            clip(m.label || m.model, 40),
            { text: String(m.calls), right: true },
            { text: fmtTokens(m.tokens), right: true },
            { text: m.costUsd !== undefined ? fmtUsd(m.costUsd) : '', right: true },
          ]);
          say(table(['MODEL', 'CALLS', 'TOKENS', 'COST'], rows, paint));
        }
        return 0;
      }

      case 'tasks': {
        const tv = await getTasks(client);
        if (args.json) return emit(tv);
        if (!tv.tasks.length) say('No agent is running.');
        else {
          const t = now();
          const rows = tv.tasks.map((task): Cell[] => [
            task.state === 'waiting' ? { text: 'approval', paint: paint.yellow } : { text: 'running', paint: paint.green },
            clip(task.title, 40),
            clip(task.workspace ? (task.workspace.split(/[\\/]/).filter(Boolean).pop() ?? task.workspace) : '', 24),
            clip([task.current?.tool, task.current?.target].filter(Boolean).join(' '), 48),
            task.plan ? `${task.plan.done}/${task.plan.total}` : '',
            task.startedAt ? fmtRelative(task.startedAt, t) : '',
          ]);
          say(table(['STATE', 'CONVERSATION', 'FOLDER', 'DOING', 'PLAN', 'STARTED'], rows, paint));
        }
        if (tv.unreadable) say(paint.dim(`${tv.unreadable} conversation(s) could not be read this time.`));
        return 0;
      }

      case 'switch':
        return await switchCommand(client, args, { say, fail, json, paint });

      default:
        return fail(`unknown command "${clean(args.command)}" (see "zerog help")`, 2);
    }
  } catch (error) {
    if (error instanceof ClientError) return fail(error.message);
    throw error;
  }
}

async function switchCommand(
  client: ZeroGClient,
  args: Args,
  o: { say: (s: string) => void; fail: (s: string, code?: number) => number; json: (d: unknown) => void; paint: Paint },
): Promise<number> {
  const selector = args.positional[0];
  if (!selector || args.positional.length > 1) return o.fail('switch needs one account: its id or the start of its masked address (see "zerog accounts")', 2);
  const view = await getAccounts(client);
  const found = matchAccounts(view.accounts, selector);
  const label = (a: AccountView) => `${clean(a.masked)} (${a.id})`;
  if (!found.length) return o.fail(`no known account matches "${clean(selector)}" (see "zerog accounts")`);
  if (found.length > 1) return o.fail(`"${clean(selector)}" matches ${found.length} accounts: ${found.map(label).join(', ')}; give more of it or the id`);
  const target = found[0]!;
  if (target.current) return o.fail(`${label(target)} is already signed in`);
  if (!view.switchSupported) return o.fail('one-click switching is not available here: it needs the Windows Credential Manager, the macOS Keychain or a Linux keyring for saved sign-ins');
  if (!target.savedSignIn) return o.fail(`no sign-in is saved for ${label(target)}: sign in to it once and save it on ZeroG's Accounts page`);
  const from = view.accounts.find((a) => a.current);

  if (!args.yes) {
    const check = await getSwitchCheck(client);
    const running = check?.running ?? 0;
    if (args.json) {
      o.json({ dryRun: true, from: from ? { id: from.id, masked: from.masked } : null, to: { id: target.id, masked: target.masked }, runningTasks: running, tasks: check?.tasks ?? [] });
      return 1;
    }
    const lines = [
      `Would switch Antigravity from ${from ? label(from) : 'the current account'} to ${label(target)}.`,
      'Antigravity closes, the saved sign-in is put in place, and Antigravity starts again.',
    ];
    if (running) {
      lines.push(o.paint.yellow(`${running} running task(s) would be interrupted${check?.tasks?.length ? `: ${check.tasks.map((t) => clip(t.title, 40)).join(', ')}` : ''}.`));
      lines.push('Nothing happens while tasks run unless --force is given as well.');
    }
    lines.push(`Run "zerog switch ${target.id} --yes" to do it.`);
    o.say(lines.join('\n'));
    return 1;
  }

  const job = await startSwitch(client, target.id, args.force);
  if (args.json) {
    o.json({ job });
    return 0;
  }
  o.say(`Switch started (job ${job.id}): Antigravity closes now and starts again signed in as ${label(target)}.\nCheck the result with "zerog status" once Antigravity is back.`);
  return 0;
}

/** The program: process arguments, standard streams, exit code. */
export async function main(): Promise<void> {
  // A closed pipe (`zerog tasks | head`) is not an error worth a stack trace.
  process.stdout.on('error', () => {});
  try {
    process.exitCode = await run(process.argv.slice(2), {
      out: (t) => void process.stdout.write(t),
      err: (t) => void process.stderr.write(t),
      env: process.env,
      isTTY: process.stdout.isTTY === true,
    });
  } catch (error) {
    process.stderr.write(`zerog: unexpected error: ${(error as Error).stack ?? String(error)}\n`);
    process.exitCode = 1;
  }
}

// Set only in the bin/zerog.mjs build (scripts/lib.mjs); importing this module runs nothing.
if (typeof __ZEROG_CLI_ENTRY__ === 'string' && __ZEROG_CLI_ENTRY__ === 'zerog') void main();

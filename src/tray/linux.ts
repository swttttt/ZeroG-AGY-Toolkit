import { createHash } from 'node:crypto';
import { shQuote } from './quote.js';
import { DEFAULT_TRAY_LABELS, fillLabel, percent, type TrayAccount, type TrayLabels, type TrayState, type TrayWindow } from './state.js';

/**
 * Linux: `yad --notification --listen`, fed by a small sh loop through a FIFO. A POSIX shell
 * cannot read JSON, so the sidecar renders what yad shows into linux.txt (`key=value` lines,
 * one menu for "ZeroG running" and one for "not running") whenever it publishes; the loop picks
 * the menu that fits and resends it when the file changes. Times are written as clock times, not
 * ages, so the menu stays right after Antigravity is closed. Menu actions run this same script
 * (`sh ./tray-linux.sh switch <id>`, relative to the tray folder): no path or name is ever part
 * of a command yad parses.
 *
 * The body is fixed text (no `${`, no backticks); the header carries the folders, single-quoted.
 */
const LINUX_BODY = String.raw`
cd "$DIR" || exit 1
trap '' PIPE

get() { sed -n "s/^$1=//p" linux.txt 2>/dev/null | head -n 1; }
stamp() { date -u +%Y-%m-%dT%H:%M:%SZ; }
helper_pid() { sed -n 's/.*"pid":\([0-9][0-9]*\).*/\1/p' helper.json 2>/dev/null | head -n 1; }
write_helper() {
  printf '{"v":1,"pid":%s,"platform":"linux","script":"%s","started":"%s","beat":"%s"}\n' "$$" "$SCRIPT_ID" "$STARTED" "$(stamp)" > helper.json.tmp && mv -f helper.json.tmp helper.json
}
endpoint_value() {
  sed -n "s/.*\"$1\"[[:space:]]*:[[:space:]]*\"\{0,1\}\([0-9A-Za-z]*\).*/\1/p" "$ROOT/endpoint.json" 2>/dev/null | head -n 1
}
zerog_up() {
  zpid=$(endpoint_value pid)
  [ -n "$zpid" ] && kill -0 "$zpid" 2>/dev/null
}
ask() {
  yad --center --on-top --fixed --image=dialog-question --title="$(get title)" --text="$1" --button="$(get no):1" --button="$(get yes):0" > /dev/null 2>&1
}
tell() {
  yad --center --on-top --fixed --image=dialog-information --title=ZeroG --text="$1" --button="$(get ok):0" > /dev/null 2>&1
}
# The token goes to curl on its standard input (-K -), never on a command line.
post() {
  body=$(printf '{"to":"%s","mode":"switch","confirm":true,"force":%s}' "$id" "$1")
  printf 'header = "Authorization: Bearer %s"\n' "$token" | curl -sS -m 20 --noproxy '*' -K - -H 'Content-Type: application/json' --data-binary "$body" -o reply.json -w '%{http_code}' "http://127.0.0.1:$port/api/accounts/switch" 2> /dev/null
}

run_tray() {
  STARTED=$(stamp)
  old=$(helper_pid)
  if [ -n "$old" ] && [ "$old" != "$$" ] && kill -0 "$old" 2>/dev/null && [ -n "$(find helper.json -mmin -3 2>/dev/null)" ]; then exit 0; fi
  command -v yad > /dev/null 2>&1 || exit 3
  write_helper
  rm -f yad.fifo
  mkfifo yad.fifo || exit 1
  yad --notification --listen --no-middle --command=menu --image="$(get icon)" --text="$(get tooltip)" < yad.fifo > /dev/null 2>&1 &
  ypid=$!
  exec 3> yad.fifo
  last=''
  n=0
  # Every 2 s: the stop flag, whether ZeroG runs and whether linux.txt changed; every 30 s: a heartbeat.
  while :; do
    if [ -e stop ] || [ ! -e tray-linux.sh ]; then break; fi
    kill -0 "$ypid" 2> /dev/null || break
    if zerog_up; then mode=online; else mode=offline; fi
    if [ -e refresh ]; then rm -f refresh; last=''; fi
    sig="$(cksum < linux.txt 2> /dev/null) $mode"
    if [ "$sig" != "$last" ]; then
      last=$sig
      printf 'icon:%s\ntooltip:%s\nmenu:%s\n' "$(get icon)" "$(get tooltip)" "$(get "menu-$mode")" >&3
    fi
    n=$((n + 1))
    if [ $((n % 15)) -eq 0 ]; then
      hp=$(helper_pid)
      if [ -n "$hp" ] && [ "$hp" != "$$" ]; then break; fi
      write_helper
    fi
    sleep 2
  done
  printf 'quit\n' >&3
  exec 3>&-
  kill "$ypid" 2> /dev/null
  rm -f yad.fifo
  hp=$(helper_pid)
  if [ "$hp" = "$$" ]; then rm -f helper.json; fi
}

switch_to() {
  id=$1
  case $id in
    [0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]) ;;
    *) exit 2 ;;
  esac
  if ! zerog_up; then tell "$(get offline-hint)"; exit 0; fi
  port=$(endpoint_value port)
  token=$(endpoint_value token)
  case $port in ''|*[!0-9]*) exit 3 ;; esac
  case $token in ''|*[!0-9A-Fa-f]*) exit 3 ;; esac
  if ! command -v curl > /dev/null 2>&1; then tell "$(get failed1)curl$(get failed2)"; exit 0; fi
  ask "$(get "confirm:$id")" || exit 0
  code=$(post false)
  if [ "$code" = 409 ] && grep -q '"code":"tasks_running"' reply.json 2> /dev/null; then
    count=$(sed -n 's/^.*"error":"\([0-9][0-9]*\) .*$/\1/p' reply.json | head -n 1)
    [ -n "$count" ] || count='?'
    if ! ask "$(get tasks | sed "s/{n}/$count/g")"; then rm -f reply.json; exit 0; fi
    code=$(post true)
  fi
  if [ "$code" != 202 ]; then
    reason=$(sed -n 's/^.*"error":"\([^"]*\)".*$/\1/p' reply.json 2> /dev/null | head -n 1 | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g')
    [ -n "$reason" ] || reason="HTTP $code"
    tell "$(get failed1)$reason$(get failed2)"
  fi
  rm -f reply.json
}

open_antigravity() {
  exe=$(get exe)
  if [ -z "$exe" ] || [ ! -x "$exe" ]; then exit 0; fi
  flags=$(get args)
  cd / || exit 1
  # The flags were checked by ZeroG (--name or --name=value, nothing else): split on spaces on purpose.
  nohup "$exe" $flags > /dev/null 2>&1 &
}

case "$1" in
  ''|run) run_tray ;;
  switch) switch_to "$2" ;;
  open) open_antigravity ;;
  refresh) : > refresh ;;
  quit) printf '{"at":"%s"}\n' "$(stamp)" > quit.json; : > stop ;;
  *) exit 2 ;;
esac
`;

export const LINUX_SCRIPT_ID = createHash('sha256').update(LINUX_BODY).digest('hex').slice(0, 12);

export const LINUX_SCRIPT_NAME = 'tray-linux.sh';
export const LINUX_TEXT_NAME = 'linux.txt';

export function linuxTrayHeader(opts: { dir: string; root: string }): string {
  if (/[\r\n\0]/.test(opts.dir + opts.root)) throw new Error('the tray folder contains a line break');
  return [
    '#!/bin/sh',
    '# Written by ZeroG-AGY-Toolkit: the tray icon on Linux (yad). It shows what ZeroG wrote to linux.txt',
    '# beside it and asks ZeroG on 127.0.0.1 to switch accounts.',
    '# Usage: tray-linux.sh [run | switch <account id> | open | refresh | quit]',
    `DIR=${shQuote(opts.dir)}`,
    `ROOT=${shQuote(opts.root)}`,
    `SCRIPT_ID=${shQuote(LINUX_SCRIPT_ID)}`,
  ].join('\n');
}

export function linuxTrayScript(opts: { dir: string; root: string }): string {
  return linuxTrayHeader(opts) + LINUX_BODY;
}

// ── linux.txt ───────────────────────────────────────────────────────────

const oneLine = (s: string) => s.replace(/[\r\n\u2028\u2029]+/g, ' ');
/** Menu items: `|` separates items and `!` an item from its command; `_` marks a mnemonic. */
export const yadMenuText = (s: string) =>
  oneLine(s).replace(/\|/g, '¦').replace(/!/g, 'ǃ').replace(/&/g, '＆').replace(/</g, '‹').replace(/>/g, '›').replace(/\\/g, '⧵').replace(/_/g, '__');
/** Buttons are `LABEL[!ICON]:ID`. */
const yadButton = (s: string) => yadMenuText(s).replace(/:/g, '∶');
const yadTip = (s: string) => oneLine(s).replace(/&/g, '＆').replace(/</g, '‹').replace(/>/g, '›').replace(/\\/g, '⧵');
/** Dialog text is Pango markup. */
const yadMarkup = (s: string) => oneLine(s).replace(/\\/g, '⧵').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const DOT = ' · ';
const DASH = ' — ';

function clock(at: string | undefined, locale: string, now: number, ahead: boolean): string {
  if (!at) return '';
  const t = Date.parse(at);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const sameDay = d.toDateString() === new Date(now).toDateString();
  const opts: Intl.DateTimeFormatOptions = sameDay
    ? { hour: '2-digit', minute: '2-digit' }
    : ahead && t - now < 6 * 86_400_000
      ? { weekday: 'short', hour: '2-digit', minute: '2-digit' }
      : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' };
  try {
    return new Intl.DateTimeFormat(locale, opts).format(d);
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }
}

function windowLine(group: string, w: TrayWindow, L: TrayLabels, locale: string, now: number): string {
  const reset = clock(w.resetAt, locale, now, true);
  return `${w.label ? group + DOT + w.label : group} ${percent(w.remaining)}%${reset ? DOT + fillLabel(L.resetsAt, { t: reset }) : ''}`;
}

function accountLine(a: TrayAccount, L: TrayLabels, locale: string, now: number): string {
  let text = a.label + (a.plan ? DOT + a.plan : '');
  if (a.quota?.groups.length) {
    const parts = a.quota.groups.map((g) => `${g.name} ${percent(Math.min(...g.windows.map((w) => w.remaining)))}%`);
    const when = a.refreshed ? fillLabel(L.refreshedAt, { t: clock(a.refreshed, locale, now, false) }) : fillLabel(L.readAt, { t: clock(a.quota.at, locale, now, false) });
    text += DASH + parts.join(', ') + DOT + when;
  }
  return text;
}

function linuxMenu(state: TrayState | null, online: boolean, now: number): string {
  const L = state?.labels ?? DEFAULT_TRAY_LABELS;
  const locale = state?.locale ?? 'en';
  const items: string[] = [];
  const info = (t: string) => items.push(yadMenuText(t));
  const act = (t: string, command: string) => items.push(`${yadMenuText(t)}!${command}`);
  const cur = state?.current ?? null;
  info(cur ? cur.label + (cur.plan ? DOT + cur.plan : '') : L.notSignedIn);
  if (!online) info(L.offline);
  if (cur && state) {
    const q = state.quota;
    if (q?.groups.length) {
      for (const g of q.groups) for (const w of g.windows) info(`    ${windowLine(g.name, w, L, locale, now)}`);
      if (!q.live || !online) info(`    ${fillLabel(L.readAt, { t: clock(q.at, locale, now, false) })}`);
    } else info(`    ${L.noQuota}`);
  }
  if (state?.today?.text) info(state.today.text);
  items.push('');
  const canSwitch = Boolean(state?.canSwitch);
  const switching = Boolean(state?.switching);
  info(canSwitch ? L.switchTo : L.accounts);
  const hint = !canSwitch ? L.switchUnavailable : switching ? L.switching : !online ? L.switchNeedsZerog : null;
  if (hint) info(`    ${hint}`);
  let saved = 0;
  for (const a of state?.accounts ?? []) {
    if (a.current) continue;
    const text = `    ${accountLine(a, L, locale, now)}`;
    if (a.saved) {
      saved++;
      if (canSwitch && online && !switching) act(text, `sh ./tray-linux.sh switch ${a.id}`);
      else info(text);
    } else info(text + DOT + L.notSaved);
  }
  if (canSwitch && !saved) info(`    ${L.noSavedAccounts}`);
  items.push('');
  if (state?.antigravity) act(L.openAntigravity, 'sh ./tray-linux.sh open');
  act(L.refresh, 'sh ./tray-linux.sh refresh');
  items.push('');
  act(L.quit, 'sh ./tray-linux.sh quit');
  return items.join('|');
}

/** What the Linux helper shows: written beside the script whenever the state changes. */
export function linuxText(state: TrayState | null, opts: { icon: string; now: number }): string {
  const L = state?.labels ?? DEFAULT_TRAY_LABELS;
  const [failed1, failed2 = ''] = yadMarkup(L.switchFailed).split('{reason}');
  const lines = [
    'v=1',
    `icon=${oneLine(opts.icon)}`,
    `tooltip=${yadTip(state?.tooltip ?? 'ZeroG')}`,
    ...(state?.antigravity ? [`exe=${oneLine(state.antigravity.path)}`, `args=${state.antigravity.args.join(' ')}`] : []),
    `title=${oneLine(L.confirmTitle)}`,
    `yes=${yadButton(L.switchButton)}`,
    `no=${yadButton(L.cancelButton)}`,
    `ok=${yadButton(L.ok)}`,
    `offline-hint=${yadMarkup(L.switchNeedsZerog)}`,
    `tasks=${yadMarkup(L.tasksRunning)}`,
    `failed1=${failed1}`,
    `failed2=${failed2}`,
    ...(state?.accounts ?? []).filter((a) => a.saved && !a.current).map((a) => `confirm:${a.id}=${yadMarkup(fillLabel(L.confirmSwitch, { account: a.label }))}`),
    `menu-online=${linuxMenu(state, true, opts.now)}`,
    `menu-offline=${linuxMenu(state, false, opts.now)}`,
  ];
  return `${lines.join('\n')}\n`;
}

/** The ring icon as SVG (GTK draws SVG files through librsvg). */
export function ringSvg(remaining: number | null): { name: string; svg: string } {
  const r = 12;
  const c = 2 * Math.PI * r;
  const open = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">';
  if (remaining === null) {
    return { name: 'ring-none.svg', svg: `${open}<circle cx="16" cy="16" r="${r}" fill="none" stroke="#8c8c8c" stroke-opacity="0.7" stroke-width="6"/></svg>\n` };
  }
  const pct = percent(remaining);
  const tone = remaining <= 0.05 ? 'red' : remaining <= 0.5 ? 'amber' : 'blue';
  const color = tone === 'red' ? '#e53935' : tone === 'amber' ? '#f5a623' : '#4285f4';
  const track = tone === 'red' ? '<circle cx="16" cy="16" r="12" fill="none" stroke="#e53935" stroke-opacity="0.55" stroke-width="6"/>' : '<circle cx="16" cy="16" r="12" fill="none" stroke="#8c8c8c" stroke-opacity="0.45" stroke-width="6"/>';
  const arc =
    pct >= 100
      ? `<circle cx="16" cy="16" r="${r}" fill="none" stroke="${color}" stroke-width="6"/>`
      : pct > 0
        ? `<circle cx="16" cy="16" r="${r}" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${((c * pct) / 100).toFixed(2)} ${c.toFixed(2)}" transform="rotate(-90 16 16)"/>`
        : '';
  return { name: `ring-${pct}-${tone}.svg`, svg: `${open}${track}${arc}</svg>\n` };
}

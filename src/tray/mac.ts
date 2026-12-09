import { createHash } from 'node:crypto';
import { jsString } from './quote.js';
import type { TrayLabels } from './state.js';

/**
 * macOS: a menu-bar item from JavaScript for Automation (`/usr/bin/osascript -l JavaScript`)
 * through the Objective-C bridge: NSStatusItem + NSMenu, menu actions on a class registered with
 * ObjC.registerSubclass, an NSTimer for polling, NSApplication with the Accessory activation
 * policy (no Dock icon). Like the Windows helper it reads ~/.zerog/tray-state.json and asks ZeroG
 * on 127.0.0.1 to switch, through curl started with NSTask (an argument array, no shell); the
 * token goes to curl on its standard input, never on a command line.
 *
 * The body is fixed text and ASCII only (no `${`, no backticks). The generated header carries
 * the folders and the fallback labels as escaped string literals.
 */
const MAC_BODY = String.raw`
ObjC.import('Cocoa');
ObjC.import('stdlib');
ObjC.bindFunction('kill', ['int', ['int', 'int']]);

var STATE = ROOT + '/tray-state.json';
var ENDPOINT = ROOT + '/endpoint.json';
var SELF = DIR + '/tray-mac.js';
var STOP = DIR + '/stop';
var QUIT = DIR + '/quit.json';
var HELPER = DIR + '/helper.json';
var LOG = DIR + '/helper.log';
var UTF8 = 4;
var DOT = ' \u00b7 ';
var DASH = ' \u2014 ';
var FLAG = /^--[A-Za-z0-9][A-Za-z0-9-]*(=[\w.:-]*)?$/;
var fm = $.NSFileManager.defaultManager;
var PID = Number($.NSProcessInfo.processInfo.processIdentifier);
var STARTED = new Date().toISOString();
var state = null;
var stateText = null;
var online = false;
var ticks = 0;
var switchedAt = 0;
var stopping = false;

function readText(p) {
  var s = $.NSString.stringWithContentsOfFileEncodingError($(p), UTF8, null);
  return s.isNil() ? null : ObjC.unwrap(s);
}
function writeText(p, t) { $(t).writeToFileAtomicallyEncodingError($(p), true, UTF8, null); }
function exists(p) { return fm.fileExistsAtPath($(p)); }
function removeFile(p) { fm.removeItemAtPathError($(p), null); }
function readJson(p) {
  try { var t = readText(p); return t ? JSON.parse(t) : null; } catch (e) { return null; }
}
function alive(pid) { return typeof pid === 'number' && pid > 0 && $.kill(pid, 0) === 0; }
function fresh(when) { var t = Date.parse(when); return isFinite(t) && Date.now() - t < 180000; }
function log(m) {
  try {
    var old = readText(LOG) || '';
    if (old.length > 262144) old = '';
    writeText(LOG, old + new Date().toISOString() + ' ' + m + '\n');
  } catch (e) {}
}
function guard(fn) { try { fn(); } catch (e) { log('error: ' + e); } }
function writeHelper() {
  writeText(HELPER, JSON.stringify({ v: 1, pid: PID, platform: 'darwin', script: SCRIPT_ID, started: STARTED, beat: new Date().toISOString() }));
}
function owner() { var h = readJson(HELPER); return !h || h.pid === PID; }

// One helper per tray folder: a live one with a recent heartbeat stays, this one goes.
var previous = readJson(HELPER);
if (previous && previous.pid !== PID && alive(previous.pid) && fresh(previous.beat)) {
  log('another tray helper runs; this one exits');
  $.exit(0);
}
writeHelper();

function L(key) {
  var v = state && state.labels ? state.labels[key] : null;
  return typeof v === 'string' && v ? v : DEFAULT_LABELS[key] || key;
}
function fill(t, p) {
  return String(t).replace(/\{(\w+)\}/g, function (all, k) { return Object.prototype.hasOwnProperty.call(p, k) ? String(p[k]) : all; });
}
function pct(r) { r = Math.min(1, Math.max(0, Number(r) || 0)); return Math.min(Math.round(r * 100), r < 1 ? 99 : 100) + '%'; }
function age(when) {
  var t = Date.parse(when);
  if (!isFinite(t)) return '';
  var s = (Date.now() - t) / 1000;
  if (s < 60) return L('justNow');
  if (s < 3600) return fill(L('minutesAgo'), { n: Math.floor(s / 60) });
  if (s < 172800) return fill(L('hoursAgo'), { n: Math.floor(s / 3600) });
  return fill(L('daysAgo'), { n: Math.floor(s / 86400) });
}
function resetText(when) {
  var t = Date.parse(when);
  if (!isFinite(t)) return '';
  var d = new Date(t);
  var now = new Date();
  var loc = state && state.locale ? state.locale : undefined;
  var text;
  try {
    if (d.toDateString() === now.toDateString()) text = d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
    else if (t - now.getTime() < 6 * 86400000) text = d.toLocaleString(loc, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    else text = d.toLocaleString(loc, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    text = d.toISOString().slice(0, 16).replace('T', ' ');
  }
  return fill(L('resetsAt'), { t: text });
}
function windowLine(group, w) {
  var line = (w.label ? group + DOT + w.label : group) + ' ' + pct(w.remaining);
  var r = resetText(w.resetAt);
  return r ? line + DOT + r : line;
}
function accountQuota(a) {
  if (!a.quota || !a.quota.groups || !a.quota.groups.length) return '';
  var parts = [];
  a.quota.groups.forEach(function (g) {
    var low = null;
    (g.windows || []).forEach(function (w) { if (!low || w.remaining < low.remaining) low = w; });
    if (low) parts.push(g.name + ' ' + pct(low.remaining));
  });
  var when = a.refreshed ? fill(L('refreshedAt'), { t: age(a.refreshed) }) : fill(L('readAt'), { t: age(a.quota.at) });
  return parts.join(', ') + DOT + when;
}

function endpoint() {
  var e = readJson(ENDPOINT);
  if (!e || typeof e.pid !== 'number' || !alive(e.pid)) return null;
  var port = Number(e.port);
  if (!(port > 0 && port < 65536 && Math.floor(port) === port)) return null;
  if (typeof e.token !== 'string' || !/^[0-9A-Fa-f]{16,512}$/.test(e.token)) return null;
  return { port: port, token: e.token };
}

function runTask(path, args, input) {
  var task = $.NSTask.alloc.init;
  task.launchPath = $(path);
  task.arguments = $(args);
  var pin = $.NSPipe.pipe;
  var pout = $.NSPipe.pipe;
  task.standardInput = pin;
  task.standardOutput = pout;
  task.standardError = $.NSFileHandle.fileHandleWithNullDevice;
  task.launch;
  if (input) pin.fileHandleForWriting.writeData($(input).dataUsingEncoding(UTF8));
  pin.fileHandleForWriting.closeFile;
  var data = pout.fileHandleForReading.readDataToEndOfFile;
  task.waitUntilExit;
  return ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, UTF8)) || '';
}

function post(ep, id, force) {
  try {
    var body = JSON.stringify({ to: id, mode: 'switch', confirm: true, force: !!force });
    var out = runTask('/usr/bin/curl', ['-sS', '-m', '20', '--noproxy', '*', '-K', '-', '-H', 'Content-Type: application/json', '--data-binary', body, '-w', '\n%{http_code}', 'http://127.0.0.1:' + ep.port + '/api/accounts/switch'], 'header = "Authorization: Bearer ' + ep.token + '"\n');
    var cut = out.lastIndexOf('\n');
    var status = Number(out.slice(cut + 1)) || 0;
    var reply = {};
    try { reply = JSON.parse(out.slice(0, cut)); } catch (e) {}
    return { status: status, code: reply.code || (status ? '' : 'unreachable'), error: reply.error || '' };
  } catch (e) {
    return { status: 0, code: 'unreachable', error: String(e) };
  }
}

var app = $.NSApplication.sharedApplication;
app.setActivationPolicy(1);

function ask(title, text, yes, no, warn) {
  app.activateIgnoringOtherApps(true);
  var a = $.NSAlert.alloc.init;
  a.messageText = $(title);
  a.informativeText = $(text);
  a.addButtonWithTitle($(yes));
  if (no) a.addButtonWithTitle($(no));
  a.alertStyle = warn ? 0 : 1;
  return Number(a.runModal) === 1000;
}

function switchTo(id) {
  if (!/^[0-9a-f]{12}$/.test(id)) return;
  var title = L('confirmTitle');
  var ep = endpoint();
  if (!ep) { ask('ZeroG', L('switchNeedsZerog'), L('ok')); return; }
  var name = id;
  ((state && state.accounts) || []).forEach(function (a) { if (a && a.id === id) name = a.label; });
  if (!ask(title, fill(L('confirmSwitch'), { account: name }), L('switchButton'), L('cancelButton'))) return;
  var r = post(ep, id, false);
  if (r.status === 409 && r.code === 'tasks_running') {
    var m = /^(\d+)/.exec(r.error);
    if (!ask(title, fill(L('tasksRunning'), { n: m ? m[1] : '?' }), L('switchButton'), L('cancelButton'), true)) return;
    r = post(ep, id, true);
  }
  if (r.status === 202) { switchedAt = Date.now(); log('switch started'); return; }
  log('switch refused: ' + r.status + ' ' + r.code);
  ask('ZeroG', fill(L('switchFailed'), { reason: r.error || r.code || 'HTTP ' + r.status }), L('ok'), null, true);
}

function openAntigravity() {
  var ag = state && state.antigravity;
  if (!ag || typeof ag.path !== 'string' || !exists(ag.path)) return;
  var args = ['-a', ag.path];
  var flags = (ag.args || []).filter(function (a) { return typeof a === 'string' && FLAG.test(a); });
  if (flags.length) args = args.concat(['--args'], flags);
  runTask('/usr/bin/open', args, null);
}

function stopTray(userQuit) {
  if (stopping) return;
  stopping = true;
  if (userQuit) writeText(QUIT, JSON.stringify({ at: new Date().toISOString(), pid: PID }));
  try { bar.removeStatusItem(item); } catch (e) {}
  if (owner()) removeFile(HELPER);
  log('stopped');
  $.exit(0);
}

ObjC.registerSubclass({
  name: 'ZeroGTrayTarget',
  superclass: 'NSObject',
  protocols: ['NSMenuDelegate'],
  methods: {
    'tick:': { types: ['void', ['id']], implementation: function (t) { guard(tick); } },
    'menuNeedsUpdate:': { types: ['void', ['id']], implementation: function (m) { guard(buildMenu); } },
    'switchTo:': { types: ['void', ['id']], implementation: function (sender) { guard(function () { switchTo(String(ObjC.unwrap(sender.representedObject))); }); } },
    'openAntigravity:': { types: ['void', ['id']], implementation: function (sender) { guard(openAntigravity); } },
    'refresh:': { types: ['void', ['id']], implementation: function (sender) { guard(function () { refresh(true); }); } },
    'quitTray:': { types: ['void', ['id']], implementation: function (sender) { guard(function () { stopTray(true); }); } }
  }
});
var target = $.ZeroGTrayTarget.alloc.init;
var bar = $.NSStatusBar.systemStatusBar;
var item = bar.statusItemWithLength(-1);
var menu = $.NSMenu.alloc.initWithTitle($('ZeroG'));
menu.autoenablesItems = false;
menu.delegate = target;
item.menu = menu;

function glyph(r) {
  if (r === null) return '\u25cc';
  if (r <= 0.05) return '\u25cb';
  if (r < 0.375) return '\u25d4';
  if (r < 0.625) return '\u25d1';
  if (r < 0.875) return '\u25d5';
  return '\u25cf';
}

function updateTitle() {
  var low = state && state.quota && state.quota.lowest ? Number(state.quota.lowest.remaining) : null;
  var text = glyph(low) + ' ' + (low === null ? 'ZeroG' : pct(low));
  var b = item.button;
  b.toolTip = $((state && state.tooltip) || 'ZeroG');
  var color = low === null ? null : low <= 0.05 ? $.NSColor.systemRedColor : low <= 0.5 ? $.NSColor.systemOrangeColor : null;
  if (!color) { b.title = $(text); return; }
  try {
    var s = $.NSMutableAttributedString.alloc.initWithString($(text));
    var all = $.NSMakeRange(0, text.length);
    s.addAttributeValueRange($.NSFontAttributeName, $.NSFont.menuBarFontOfSize(0), all);
    s.addAttributeValueRange($.NSForegroundColorAttributeName, color, all);
    b.attributedTitle = s;
  } catch (e) {
    b.title = $(text);
  }
}

function refresh(force) {
  var text = readText(STATE);
  var on = !!endpoint();
  if (force || text !== stateText || on !== online) {
    stateText = text;
    online = on;
    try {
      var s = text ? JSON.parse(text) : null;
      if (s && s.v === 1) state = s;
    } catch (e) {}
    updateTitle();
  }
}

function info(m, title) {
  var mi = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent($(title), null, $(''));
  mi.enabled = false;
  m.addItem(mi);
  return mi;
}
function action(m, title, sel, enabled, id) {
  var mi = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent($(title), sel, $(''));
  mi.target = target;
  mi.enabled = !!enabled;
  if (id) mi.representedObject = $(id);
  m.addItem(mi);
  return mi;
}

function buildMenu() {
  menu.removeAllItems;
  var st = state;
  online = !!endpoint();
  var cur = st ? st.current : null;
  info(menu, cur ? cur.label + (cur.plan ? DOT + cur.plan : '') : L('notSignedIn'));
  if (!online) info(menu, L('offline'));
  if (cur) {
    var q = st.quota;
    if (q && q.groups && q.groups.length) {
      q.groups.forEach(function (g) { (g.windows || []).forEach(function (w) { info(menu, '    ' + windowLine(g.name, w)); }); });
      if (!q.live || !online) info(menu, '    ' + fill(L('readAt'), { t: age(q.at) }));
    } else info(menu, '    ' + L('noQuota'));
  }
  if (st && st.today && st.today.text) info(menu, st.today.text);
  menu.addItem($.NSMenuItem.separatorItem);

  var canSwitch = !!(st && st.canSwitch);
  // A switch the state file reports counts for 10 minutes: Antigravity may have been closed half-way.
  var switching = (!!(st && st.switching) && Date.now() - Date.parse(st.at) < 600000) || Date.now() - switchedAt < 180000;
  var sub = $.NSMenu.alloc.initWithTitle($(L(canSwitch ? 'switchTo' : 'accounts')));
  sub.autoenablesItems = false;
  var parent = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent($(L(canSwitch ? 'switchTo' : 'accounts')), null, $(''));
  parent.submenu = sub;
  menu.addItem(parent);
  var hint = !canSwitch ? 'switchUnavailable' : switching ? 'switching' : !online ? 'switchNeedsZerog' : null;
  if (hint) info(sub, L(hint));
  var saved = 0;
  ((st && st.accounts) || []).forEach(function (a) {
    if (!a || a.current) return;
    var text = a.label + (a.plan ? DOT + a.plan : '');
    var qt = accountQuota(a);
    if (qt) text += DASH + qt;
    if (a.saved) {
      saved++;
      action(sub, text, 'switchTo:', canSwitch && online && !switching, a.id);
    } else info(sub, text + DOT + L('notSaved'));
  });
  if (canSwitch && !saved) info(sub, L('noSavedAccounts'));

  var ag = st && st.antigravity;
  action(menu, L('openAntigravity'), 'openAntigravity:', !!(ag && typeof ag.path === 'string' && exists(ag.path)));
  action(menu, L('refresh'), 'refresh:', true);
  menu.addItem($.NSMenuItem.separatorItem);
  action(menu, L('quit'), 'quitTray:', true);
}

// Every 2 s: the stop flag and whether the state file changed; every 30 s: a full re-read and a heartbeat.
function tick() {
  if (exists(STOP) || !exists(SELF)) { stopTray(false); return; }
  ticks++;
  var full = ticks % 15 === 0;
  if (full) {
    if (!owner()) { log('another helper took over'); stopTray(false); return; }
    writeHelper();
  }
  refresh(full);
}

refresh(true);
buildMenu();
var timer = $.NSTimer.timerWithTimeIntervalTargetSelectorUserInfoRepeats(2, target, 'tick:', null, true);
$.NSRunLoop.currentRunLoop.addTimerForMode(timer, $.NSRunLoopCommonModes);
log('started, pid ' + PID);
app.run;
`;

export const MAC_SCRIPT_ID = createHash('sha256').update(MAC_BODY).digest('hex').slice(0, 12);

export const MAC_SCRIPT_NAME = 'tray-mac.js';

/** The header alone: plain assignments, so tests can evaluate it and compare the values. */
export function macTrayHeader(opts: { dir: string; root: string; labels: TrayLabels }): string {
  if (/[\r\n\0]/.test(opts.dir + opts.root)) throw new Error('the tray folder contains a line break');
  return [
    '// Written by ZeroG-AGY-Toolkit: the menu-bar item. It shows ~/.zerog/tray-state.json and asks ZeroG on 127.0.0.1 to switch accounts.',
    `var DIR = ${jsString(opts.dir)};`,
    `var ROOT = ${jsString(opts.root)};`,
    `var SCRIPT_ID = ${jsString(MAC_SCRIPT_ID)};`,
    `var DEFAULT_LABELS = JSON.parse(${jsString(JSON.stringify(opts.labels))});`,
  ].join('\n');
}

export function macTrayScript(opts: { dir: string; root: string; labels: TrayLabels }): string {
  return macTrayHeader(opts) + MAC_BODY;
}

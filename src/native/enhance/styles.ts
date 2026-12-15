// The stylesheet of the in-window components: ZeroG's own nodes, styled with Antigravity's
// tokens so they follow its theme, then the typography, theme preset and custom CSS the user chose.
import type { EnhanceStyle } from './types.js';

export function enhanceCss(s: EnhanceStyle): string {
  const out: string[] = [];
  // ZeroG's own nodes, styled with Antigravity's tokens so they follow its theme.
  out.push(`
[data-zg]{box-sizing:border-box;font-family:inherit}
[data-zg="input"]{display:inline-flex;align-items:center;gap:2px;min-width:0;flex-shrink:1;overflow:hidden}
[data-zg="input-r"]{display:inline-flex;align-items:center;flex-shrink:0}
[data-zg="input-r"] [data-zg-chip]{padding:0 6px}
[data-zg-chip]{display:inline-flex;align-items:center;gap:4px;height:28px;padding:0 7px;border-radius:9999px;font-size:12px;line-height:1;color:var(--muted-foreground);white-space:nowrap;cursor:default;border:0;background:transparent;font-variant-numeric:tabular-nums;transition:background-color .15s,color .15s}
button[data-zg-chip]{cursor:pointer}
[data-zg-chip]:hover{background:var(--secondary);color:var(--foreground)}
[data-zg-chip][data-tone="notice"]{color:var(--warning)}
[data-zg-chip][data-tone="warn"]{color:var(--warning)}
[data-zg-chip][data-tone="critical"]{color:var(--error)}
[data-zg-chip] svg{flex-shrink:0}
[data-zg-ring] circle{fill:none;stroke-width:3}
[data-zg-ring] .zg-track{stroke:currentColor;opacity:.22}
[data-zg-ring] .zg-arc{stroke:currentColor;stroke-linecap:round;transform:rotate(-90deg);transform-origin:50% 50%;transition:stroke-dashoffset .4s}
[data-zg-gauge] .zg-shell{fill:none;stroke:currentColor;stroke-width:1.4;opacity:.6}
[data-zg-gauge] .zg-level{fill:currentColor}
[data-zg="footer"]{position:absolute;left:14px;right:14px;top:calc(100% + 4px);height:16px;display:flex;align-items:center;justify-content:flex-end;gap:16px;font-size:12px;line-height:16px;color:var(--muted-foreground);white-space:nowrap;overflow:hidden;pointer-events:none;font-variant-numeric:tabular-nums}
[data-zg="footer"].zg-inline{position:static;margin:4px 14px 0}
[data-zg="footer"] > *{pointer-events:auto;display:inline-flex;align-items:center;gap:5px;min-width:0}
[data-zg="footer"] > .zg-foot-stats{flex-shrink:0}
[data-zg="footer"] svg{flex-shrink:0;opacity:.8}
[data-zg="footer"] .zg-trunc{overflow:hidden;text-overflow:ellipsis;max-width:180px}
[data-zg="footer"] button{all:unset;pointer-events:auto;display:inline-flex;align-items:center;gap:5px;cursor:pointer;border-radius:4px;min-width:0}
[data-zg="footer"] button:hover{color:var(--foreground)}
[data-zg="footer"] button:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
[data-zg="footer"] .zg-warn{color:var(--warning)}
[data-zg="footer"] .zg-bad{color:var(--error)}
[data-zg="row"]{display:inline-flex;align-items:center;gap:4px;flex-shrink:0;margin-left:4px;font-size:11px;line-height:1;color:var(--muted-foreground);font-variant-numeric:tabular-nums;white-space:nowrap}
[data-zg="row"][data-state="waiting"]{color:var(--warning)}
[data-zg="row"] .zg-dot{width:6px;height:6px;border-radius:9999px;background:currentColor;flex-shrink:0}
[data-zg="row"][data-state="running"] .zg-dot{background:var(--primary);animation:zg-pulse 1.6s ease-in-out infinite}
[data-zg="row"][data-state="done"] .zg-dot{background:var(--primary)}
[data-zg="row"] .zg-t:empty{display:none}
[data-zg="row"] .zg-sub{display:inline-flex;align-items:center;gap:2px;margin-left:2px}
[data-zg="row"] .zg-sub svg{flex:none;opacity:.8}
html[data-zg-quiet] [data-testid="conversation-row-sidebar"]:has(> [data-zg="rowglow"]:not([data-leaving])) [data-testid="status-loading-spinner"]{display:none}
[data-zg="group"]{width:6px;height:6px;border-radius:9999px;flex-shrink:0;display:inline-block}
@keyframes zg-pulse{0%,100%{opacity:1}50%{opacity:.35}}
[data-zg="glow"],[data-zg="rowglow"]{position:absolute;inset:0;border-radius:inherit;pointer-events:none}
[data-zg="glow"]{z-index:0}
[data-zg="footer"] > [data-zg="phase"]{margin-right:auto;flex-shrink:1;gap:6px}
[data-zg="phase"] canvas{width:16px;height:16px;flex-shrink:0}
[data-zg="phase"][data-state="waiting"]{color:var(--warning)}
[data-zg="phase"] .zg-phase__what{flex-shrink:0}
[data-zg="phase"] .zg-phase__target{overflow:hidden;text-overflow:ellipsis;max-width:220px;opacity:.75}
@media (prefers-reduced-motion: reduce){[data-zg="row"] .zg-dot{animation:none}[data-zg-ring] .zg-arc{transition:none}}
[data-zg="turn"]{display:inline-flex;align-items:center;gap:6px;margin-left:6px;font-size:12px;color:var(--muted-foreground);white-space:nowrap;overflow:hidden;min-width:0;font-variant-numeric:tabular-nums}
[data-zg="turn"] .zg-bad{color:var(--error)}
[data-zg="turn"] .zg-sep{opacity:.5}
[data-zg="rail"]{position:absolute;right:1px;width:14px;z-index:5;cursor:pointer;opacity:.6;transition:opacity .15s}
[data-zg="rail"]:hover{opacity:1}
[data-zg="rail"]::before{content:"";position:absolute;top:0;bottom:0;right:5px;width:2px;border-radius:2px;background:var(--border)}
[data-zg="rail"] i{position:absolute;right:4px;width:4px;height:2px;margin-top:-1px;border-radius:1px;background:var(--muted-foreground);opacity:.55;transition:width .12s,right .12s}
[data-zg="rail"] b{position:absolute;right:1px;width:10px;border-radius:4px;background:var(--foreground);opacity:.07;pointer-events:none;transition:top .12s,height .12s}
[data-zg="rail"] i[data-in]{opacity:1}
[data-zg="rail"] i[data-k="edit"]{opacity:1;background:var(--primary)}
[data-zg="rail"] i[data-k="err"]{opacity:1;width:6px;height:6px;margin-top:-3px;right:3px;border-radius:50%;background:var(--error)}
[data-zg="rail"]:hover i:not([data-k="err"]){width:8px}
[data-zg="rail"] i[data-hot]:not([data-k="err"]){width:12px;opacity:1}
[data-zg="rail"] i[data-hot][data-k="err"]{width:8px;height:8px;margin-top:-4px;right:2px}
@media (prefers-reduced-motion: reduce){[data-zg="rail"],[data-zg="rail"] i,[data-zg="rail"] b{transition:none}}
.zg-pop .zg-rail-q{margin-bottom:4px;color:var(--foreground);overflow-wrap:anywhere}
.zg-pop .zg-rail-s{color:var(--muted-foreground);font-size:11.5px;font-variant-numeric:tabular-nums}
.zg-pop .zg-rail-s .zg-bad{color:var(--error)}
[data-zg="mq"]{margin-left:6px;font-size:11px;padding:1px 6px;border-radius:9999px;background:var(--secondary);color:var(--muted-foreground);font-variant-numeric:tabular-nums;flex-shrink:0}
[data-zg="mq"][data-tone="warn"]{color:var(--warning)}
[data-zg="mq"][data-tone="critical"]{color:var(--error)}
[data-zg="qa"]{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;border:0;background:transparent;color:var(--muted-foreground);cursor:pointer}
[data-zg="qa"]:hover,[data-zg="qa"][aria-expanded="true"]{background:var(--secondary);color:var(--foreground)}
[data-zg="qa"]:focus-visible{outline:2px solid var(--primary);outline-offset:1px}
[data-zg="today"]{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 9px;border-radius:9999px;border:0;background:transparent;color:var(--muted-foreground);font:inherit;font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap;cursor:pointer}
[data-zg="today"]:hover,[data-zg="today"][aria-expanded="true"]{background:var(--secondary);color:var(--foreground)}
[data-zg="today"]:focus-visible{outline:2px solid var(--primary);outline-offset:1px}
[data-zg="today"] svg{flex:none}
[data-zg="today"] .zg-t:empty{display:none}
[data-zg="upd"]{display:inline-flex;align-items:center;gap:5px;height:24px;margin:0 2px;padding:0 9px;border-radius:9999px;border:0;background:color-mix(in srgb,var(--primary) 14%,transparent);color:var(--primary);font:inherit;font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;cursor:pointer;transition:background .15s}
[data-zg="upd"]:hover{background:color-mix(in srgb,var(--primary) 24%,transparent)}
[data-zg="upd"]:focus-visible{outline:2px solid var(--primary);outline-offset:1px}
[data-zg="upd"] svg{flex:none}
[data-zg="upd"][data-busy]{cursor:progress}
[data-zg="upd"] .zg-ring circle{fill:none;stroke-width:3}
[data-zg="upd"] .zg-ring circle:first-child{stroke:color-mix(in srgb,var(--primary) 28%,transparent)}
[data-zg="upd"] .zg-ring circle:last-child{stroke:currentColor;stroke-linecap:round;transform:rotate(-90deg);transform-origin:center;transition:stroke-dashoffset .3s ease}
[data-zg="upd"] .zg-ring[data-spin]{animation:zg-spin 1s linear infinite}
[data-zg="upd-dock"]{position:fixed;inset-inline-end:20px;bottom:20px;width:368px;max-width:calc(100vw - 40px);border-radius:16px;border:1px solid var(--border);background:var(--card);color:var(--foreground);box-shadow:0 20px 50px rgba(0,0,0,.28),0 2px 6px rgba(0,0,0,.10);font-size:13px;line-height:1.45;animation:zg-dock-in .24s cubic-bezier(.2,.8,.2,1)}
@keyframes zg-dock-in{from{opacity:0;transform:translateY(12px) scale(.985)}}
.zg-pop.zg-uc-pop{width:368px;max-width:calc(100vw - 16px);padding:0;border-radius:16px}
.zg-uc__head{display:flex;align-items:flex-start;gap:12px;padding:16px 16px 0}
.zg-uc__badge{flex:none;width:36px;height:36px;border-radius:10px;display:grid;place-items:center;color:var(--primary);background:color-mix(in srgb,var(--primary) 15%,transparent)}
.zg-uc__badge[data-tone="mark"]{background:none;box-shadow:0 2px 8px rgba(0,0,0,.25)}
.zg-uc__badge[data-tone="ok"]{color:#1f9d55;background:color-mix(in srgb,#1f9d55 15%,transparent)}
.zg-uc__badge[data-tone="bad"]{color:var(--error);background:color-mix(in srgb,var(--error) 14%,transparent)}
.zg-uc__titles{flex:1;min-width:0}
.zg-uc__title{font-size:14px;font-weight:600;line-height:1.35;color:var(--foreground);overflow-wrap:anywhere}
.zg-uc__sub{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin-top:5px;font-size:12px;color:var(--muted-foreground)}
.zg-uc__ver{display:inline-flex;align-items:center;gap:5px;padding:1px 8px;border-radius:9999px;background:var(--secondary);color:var(--foreground);font:500 11.5px/18px ui-monospace,"SF Mono","Cascadia Mono",Consolas,monospace;font-variant-numeric:tabular-nums}
.zg-uc__ver s{text-decoration:none;color:var(--muted-foreground)}
.zg-uc__ver span{color:var(--muted-foreground)}
.zg-uc__ver b{font-weight:600}
.zg-uc__tag{padding:0 7px;border-radius:9999px;font-size:11px;line-height:18px;font-weight:500;color:var(--warning);background:color-mix(in srgb,var(--warning) 14%,transparent)}
.zg-uc__tag[data-tone="bad"]{color:var(--error);background:color-mix(in srgb,var(--error) 14%,transparent)}
.zg-uc__x{all:unset;flex:none;box-sizing:border-box;width:26px;height:26px;margin:-5px -7px 0 0;border-radius:7px;display:grid;place-items:center;color:var(--muted-foreground);cursor:pointer}
.zg-uc__x:hover{background:var(--secondary);color:var(--foreground)}
.zg-uc__x:focus-visible{outline:2px solid var(--primary);outline-offset:1px}
.zg-uc__notes{list-style:none;margin:14px 0 0;padding:0 16px;display:flex;flex-direction:column;gap:8px}
.zg-uc__note{display:flex;align-items:baseline;gap:9px;min-width:0}
.zg-uc__kind{flex:none;min-width:34px;box-sizing:border-box;padding:0 6px;border-radius:5px;font-size:11px;line-height:18px;font-weight:500;text-align:center;color:var(--muted-foreground);background:var(--secondary)}
.zg-uc__kind[data-kind="added"]{color:var(--primary);background:color-mix(in srgb,var(--primary) 13%,transparent)}
.zg-uc__kind[data-kind="fixed"]{color:#1f9d55;background:color-mix(in srgb,#1f9d55 13%,transparent)}
.zg-uc__kind[data-kind="security"]{color:var(--error);background:color-mix(in srgb,var(--error) 13%,transparent)}
.zg-uc__text{flex:1;min-width:0;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;color:var(--foreground);overflow-wrap:anywhere}
.zg-uc__more{display:flex;align-items:center;gap:10px;margin:10px 16px 0;font-size:12px;color:var(--muted-foreground)}
.zg-uc__link{all:unset;display:inline-flex;align-items:center;gap:3px;color:var(--foreground);cursor:pointer;border-radius:4px}
.zg-uc__link:hover{color:var(--primary)}
.zg-uc__link svg:dir(rtl){transform:scaleX(-1)}
.zg-uc__link:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
.zg-uc__err{display:flex;align-items:flex-start;gap:8px;margin:14px 16px 0;padding:9px 11px;border-radius:10px;font-size:12.5px;color:var(--error);background:color-mix(in srgb,var(--error) 10%,transparent)}
.zg-uc__err svg{flex:none;margin-top:2px}
.zg-uc__err b{display:block;font-weight:500}
.zg-uc__err span{display:block;color:color-mix(in srgb,var(--error) 75%,var(--muted-foreground));overflow-wrap:anywhere}
.zg-uc__foot{margin-top:16px;padding:12px 16px 16px;border-top:1px solid var(--border)}
.zg-uc__trust{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin-bottom:12px;font-size:11.5px;color:var(--muted-foreground)}
.zg-uc__trust span{display:inline-flex;align-items:center;gap:4px}
.zg-uc__trust svg{flex:none}
.zg-uc__trust [data-tone="ok"]{color:#1f9d55}
.zg-uc__actions{display:flex;align-items:center;gap:8px}
.zg-uc__skip{all:unset;margin-inline-end:auto;padding:4px 2px;border-radius:4px;font-size:12.5px;color:var(--muted-foreground);cursor:pointer}
.zg-uc__skip:hover{color:var(--foreground)}
.zg-uc__skip:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
.zg-uc__actions .zg-btn{height:32px;padding:0 14px;border-radius:9px;font-weight:500}
.zg-uc__actions .zg-btn:first-child{margin-inline-start:auto}
.zg-uc__actions .zg-uc__skip + .zg-btn{margin-inline-start:0}
.zg-uc__actions .zg-btn--primary{background:var(--primary);color:#fff;border-color:transparent}
.zg-uc__actions .zg-btn--primary:hover{background:var(--primary);opacity:.9}
.zg-uc__prog{font-size:12.5px}
.zg-uc__progline{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:8px;font-variant-numeric:tabular-nums}
.zg-uc__progline span:last-child{color:var(--muted-foreground);font-size:12px}
.zg-uc__bar{height:6px;border-radius:9999px;overflow:hidden;background:var(--secondary)}
.zg-uc__bar i{display:block;height:100%;border-radius:inherit;background:var(--primary);transition:width .35s ease}
.zg-uc__bar[data-indet] i{width:34%;animation:zg-indet 1.15s ease-in-out infinite}
@keyframes zg-indet{from{transform:translateX(-105%)}to{transform:translateX(300%)}}
.zg-uc__steps{display:flex;gap:6px;margin-top:11px;font-size:11.5px;color:var(--muted-foreground)}
.zg-uc__step{flex:1;display:flex;align-items:center;gap:5px;min-width:0;white-space:nowrap}
.zg-uc__step i{flex:none;box-sizing:border-box;width:14px;height:14px;border-radius:50%;border:1.5px solid currentColor;display:grid;place-items:center;opacity:.6}
.zg-uc__step[data-s="done"]{color:var(--foreground)}
.zg-uc__step[data-s="done"] i{opacity:1;border-color:var(--primary);background:var(--primary);color:#fff}
.zg-uc__step[data-s="active"]{color:var(--primary);font-weight:500}
.zg-uc__step[data-s="active"] i{opacity:1;animation:zg-pulse 1.2s ease-in-out infinite}
.zg-uc__note-line{margin-bottom:12px;font-size:12.5px;color:var(--muted-foreground)}
[data-zg="upd-dock"] > :last-child:not(.zg-uc__foot),.zg-uc-pop > :last-child:not(.zg-uc__foot){margin-bottom:16px}
@media (prefers-reduced-motion: reduce){[data-zg="upd-dock"]{animation:none}[data-zg="upd"] .zg-ring[data-spin],.zg-uc__step[data-s="active"] i{animation:none}.zg-uc__bar[data-indet] i{animation:none;width:100%;opacity:.5}}
.zg-week{margin-top:16px}
.zg-week .zg-chart rect[data-k="day"]{fill:color-mix(in srgb,var(--foreground) 16%,transparent)}
.zg-week .zg-chart rect[data-k="today"]{fill:var(--primary)}
.zg-week .zg-chart[data-hover] .zg-col:not([data-on]) rect{opacity:.45}
.zg-week__days{display:flex;margin-top:4px;font-size:11px;color:var(--muted-foreground)}
.zg-week__days span{flex:1;text-align:center}
.zg-week__days span[data-today]{color:var(--foreground)}
.zg-todayq{margin-top:16px}
.zg-todayq__name{margin-bottom:8px;font-size:12px;color:var(--muted-foreground)}
[data-zg="root"]{position:fixed;inset:0;pointer-events:none;z-index:2147483000;font-size:13px;color:var(--foreground)}
[data-zg="root"] > *{pointer-events:auto}
.zg-pop{position:fixed;min-width:300px;max-width:400px;padding:16px 18px 17px;border-radius:14px;border:1px solid var(--border);background:var(--card);color:var(--foreground);box-shadow:0 10px 28px rgba(0,0,0,.12),0 1px 2px rgba(0,0,0,.04);font-size:13px;line-height:1.45}
.zg-pop h4{margin:0 0 6px;font-size:12.5px;font-weight:400;color:var(--muted-foreground)}
.zg-pop__head{display:flex;align-items:center;justify-content:space-between;gap:20px;margin:0 0 14px}
.zg-pop__title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;color:var(--muted-foreground)}
.zg-pop__more{all:unset;flex-shrink:0;display:inline-flex;align-items:center;gap:3px;font-size:12px;color:var(--foreground);cursor:pointer;border-radius:4px}
.zg-pop__more:hover{color:var(--primary)}
.zg-pop__more:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
.zg-pop .zg-kv{display:grid;grid-template-columns:auto 1fr;gap:3px 16px}
.zg-pop .zg-kv dt{color:var(--muted-foreground)}
.zg-pop .zg-kv dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}
.zg-meter + .zg-meter{margin-top:14px}
.zg-ctx__sum{display:flex;align-items:baseline;justify-content:space-between;gap:24px}
.zg-ctx__used[data-tone="warn"]{color:var(--warning)}
.zg-ctx__used[data-tone="critical"]{color:var(--error)}
.zg-ctx__of{color:var(--muted-foreground);font-variant-numeric:tabular-nums;white-space:nowrap}
.zg-stack{display:flex;height:5px;margin:8px 0 14px;border-radius:9999px;overflow:hidden}
.zg-stack > i{display:block;flex:none;height:100%;min-width:3px;margin-right:2px}
.zg-stack > i[data-part="free"]{flex:1 1 0;min-width:0;margin-right:0}
[data-part="msg"]{background:var(--primary)}
[data-part="tools"]{background:light-dark(#f47230,#e76624)}
[data-part="sys"]{background:light-dark(#00b894,#00a888)}
[data-part="skills"]{background:light-dark(#f2a600,#d28e05)}
[data-part="other"]{background:color-mix(in srgb,var(--foreground) 34%,transparent)}
[data-part="free"]{background:color-mix(in srgb,var(--foreground) 10%,transparent)}
[data-part="warn"]{background:var(--warning)}
[data-part="critical"]{background:var(--error)}
.zg-parts{display:grid;grid-template-columns:10px minmax(0,1fr) auto 3.6em;align-items:center;gap:7px 10px;font-variant-numeric:tabular-nums}
.zg-sw{width:10px;height:10px;border-radius:3px}
.zg-parts__name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zg-parts__n{text-align:right;color:var(--muted-foreground)}
.zg-parts__p{text-align:right}
.zg-ctx__line{margin-top:14px}
.zg-ctx__line[data-tone="warn"]{color:var(--warning)}
.zg-ctx__line[title]{cursor:help}
.zg-ctx__meta{margin-top:6px;font-size:12px;color:var(--muted-foreground)}
[data-zg="ov"] [data-zg-badge][data-tone]{opacity:1}
[data-zg="ov"] [data-zg-badge][data-tone="warn"]{color:var(--warning)}
[data-zg="ov"] [data-zg-badge][data-tone="critical"]{color:var(--error)}
.zg-ov{padding:6px 8px 4px;font-size:13px;line-height:1.45}
.zg-ov .zg-stack{margin:8px 0 12px}
.zg-ov .zg-ctx__line{margin-top:12px}
.zg-ov .zg-ctx__meta{display:flex;align-items:baseline;gap:8px}
.zg-ov__more{margin-left:auto;padding:0;border:0;background:none;font:inherit;color:var(--muted-foreground);cursor:pointer;white-space:nowrap}
.zg-ov__more:hover{color:var(--foreground)}
.zg-ov__more:focus-visible{outline:1px solid var(--ring,var(--primary));outline-offset:2px;border-radius:3px}
[data-zg="ov-task"] [data-zg-badge][data-tone]{opacity:1}
[data-zg="ov-task"] [data-zg-badge][data-tone="warn"]{color:var(--warning)}
.zg-ov__foot{display:flex;align-items:baseline;gap:8px;margin-top:12px;font-size:12px;color:var(--muted-foreground)}
.zg-task__now{display:flex;align-items:baseline;gap:6px;min-width:0}
.zg-task__dot{flex:none;align-self:center;width:7px;height:7px;border-radius:50%;background:color-mix(in srgb,var(--foreground) 28%,transparent)}
.zg-task__now[data-state="running"] .zg-task__dot{background:var(--primary);animation:zg-breath 1.8s ease-in-out infinite}
.zg-task__now[data-state="waiting"] .zg-task__dot{background:var(--warning);animation:zg-breath 1.8s ease-in-out infinite}
.zg-task__what{flex:none;font-weight:500}
.zg-task__target{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted-foreground)}
.zg-task__clock{flex:none;margin-left:auto;padding-left:8px;color:var(--muted-foreground);font-variant-numeric:tabular-nums}
@keyframes zg-breath{0%,100%{opacity:1}50%{opacity:.35}}
.zg-plan{margin-top:14px}
.zg-plan__head{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:6px;font-size:12px;color:var(--muted-foreground)}
.zg-plan__n{color:var(--foreground);font-variant-numeric:tabular-nums}
.zg-plan__bar{display:flex;gap:2px;height:4px}
.zg-plan__bar i{flex:1 1 0;min-width:2px;border-radius:2px;background:color-mix(in srgb,var(--foreground) 10%,transparent)}
.zg-plan__bar i[data-s="done"]{background:var(--primary)}
.zg-plan__bar i[data-s="active"]{background:color-mix(in srgb,var(--primary) 45%,transparent)}
.zg-plan__list{display:grid;gap:4px;margin:10px 0 0;padding:0;list-style:none;font-size:12.5px;line-height:18px}
.zg-plan__list li{display:flex;align-items:center;gap:8px;min-width:0;color:var(--muted-foreground)}
.zg-plan__list li > span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zg-plan__list li[data-s="active"]{color:var(--foreground)}
.zg-plan__mark{flex:none;box-sizing:border-box;width:9px;height:9px;border-radius:50%;border:1.5px solid color-mix(in srgb,var(--foreground) 26%,transparent)}
.zg-plan__list li[data-s="done"] .zg-plan__mark{border-color:color-mix(in srgb,var(--primary) 70%,transparent);background:color-mix(in srgb,var(--primary) 70%,transparent)}
.zg-plan__list li[data-s="active"] .zg-plan__mark{border-color:var(--primary);background:radial-gradient(circle,var(--primary) 0 1.8px,transparent 2.2px)}
.zg-plan__list .zg-plan__more{padding-left:17px;font-size:12px}
.zg-trail{margin-top:14px}
.zg-trail .zg-chart{cursor:default}
.zg-trail .zg-chart__read{line-height:17px;min-height:34px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
.zg-chart rect[data-k="change"]{fill:var(--primary)}
.zg-chart rect[data-k="run"]{fill:light-dark(#f47230,#e76624)}
.zg-chart rect[data-k="look"]{fill:color-mix(in srgb,var(--foreground) 30%,transparent)}
.zg-chart rect[data-k="error"]{fill:var(--error)}
.zg-chart rect[data-k="wait"]{fill:var(--warning)}
.zg-chart rect[data-k="cancelled"]{fill:none;stroke:color-mix(in srgb,var(--foreground) 34%,transparent);stroke-width:1}
.zg-chart [data-live] rect{animation:zg-breath 1.4s ease-in-out infinite}
.zg-legend i[data-k="change"]{background:var(--primary)}
.zg-legend i[data-k="run"]{background:light-dark(#f47230,#e76624)}
.zg-legend i[data-k="look"]{background:color-mix(in srgb,var(--foreground) 30%,transparent)}
.zg-legend i[data-k="error"]{background:var(--error)}
.zg-qgroup + .zg-qgroup{margin-top:16px}
.zg-qgroup__name{display:flex;align-items:center;gap:6px;min-width:0;margin-bottom:8px;font-size:12px;color:var(--muted-foreground)}
.zg-qgroup__name > span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zg-qgroup__now{flex:none;padding:0 5px;border-radius:4px;font-size:10.5px;line-height:16px;color:var(--primary);background:color-mix(in srgb,var(--primary) 13%,transparent)}
[data-zg="ov-sub"]{display:flex;align-items:center;gap:4px;min-width:0;margin-top:3px;font-size:11.5px;line-height:16px;color:var(--muted-foreground);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;cursor:default}
[data-zg="ov-sub"] > span{flex:none}
[data-zg="ov-sub"] .zg-sub__model{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
[data-zg="ov-sub"] .zg-sep{opacity:.5}
[data-zg="ov-sub"] [data-tone="warn"]{color:var(--warning)}
[data-zg="ov-sub"] [data-tone="critical"]{color:var(--error)}
@media (prefers-reduced-motion: reduce){.zg-task__dot,.zg-chart [data-live] rect{animation:none}}
.zg-meter__row{display:flex;align-items:baseline;justify-content:space-between;gap:24px}
.zg-meter__label{white-space:nowrap}
.zg-meter__val{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted-foreground);font-variant-numeric:tabular-nums}
.zg-meter__num{display:inline-block;min-width:3ch;margin-left:12px;text-align:right;font-weight:400;color:var(--foreground)}
.zg-meter__num[data-tone="warn"]{color:var(--warning)}
.zg-meter__num[data-tone="critical"]{color:var(--error)}
:is(.zg-pop,.zg-ov) .zg-bar{height:5px;border-radius:9999px;background:color-mix(in srgb,var(--foreground) 9%,transparent);overflow:hidden;margin:8px 0 0}
:is(.zg-pop,.zg-ov) .zg-bar > i{display:block;height:100%;background:var(--primary);border-radius:inherit}
:is(.zg-pop,.zg-ov) .zg-bar[data-tone="warn"] > i{background:var(--warning)}
:is(.zg-pop,.zg-ov) .zg-bar[data-tone="critical"] > i{background:var(--error)}
.zg-meter__sub{margin-top:7px;font-size:12px;color:var(--muted-foreground)}
.zg-swap{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px;padding-top:10px;border-top:1px solid var(--border);font-size:12px;color:var(--muted-foreground)}
.zg-swap > span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zg-swap > span[title]{cursor:help}
.zg-meter__sub[data-tone="warn"]{color:var(--warning)}
.zg-meter__sub[title]{cursor:help}
.zg-pop__line{margin-top:14px;font-size:12px;color:var(--muted-foreground)}
.zg-pop__line[title]{cursor:help}
.zg-pop__line + .zg-pop__line{margin-top:6px}
.zg-tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px 24px}
.zg-tiles + .zg-meter{margin-top:18px}
.zg-tile{min-width:0}
.zg-tile[title]{cursor:help}
.zg-tile span{display:block;margin-bottom:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:var(--muted-foreground)}
.zg-tile b{display:block;font-weight:500!important;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:15px;font-weight:500;font-variant-numeric:tabular-nums}
.zg-menu{padding:4px;min-width:240px}
.zg-menu button{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;padding:6px 8px;border-radius:6px;font-size:13px;cursor:pointer;color:var(--foreground)}
.zg-menu button:hover,.zg-menu button:focus-visible{background:var(--secondary)}
.zg-menu button svg{color:var(--muted-foreground)}
.zg-menu button kbd{margin-left:auto;font:inherit;font-size:11px;color:var(--muted-foreground)}
.zg-menu hr{border:0;border-top:1px solid var(--border);margin:4px 2px}
[data-zg-open]{background:var(--secondary)!important}
.zg-filebar{position:fixed;z-index:2147483645;display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:8px;border:1px solid var(--border);background:var(--card);box-shadow:0 6px 18px rgba(0,0,0,.16);pointer-events:auto}
.zg-filebar button{all:unset;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:6px;color:var(--muted-foreground);cursor:pointer}
.zg-filebar button:hover{background:var(--secondary);color:var(--foreground)}
.zg-filebar button:focus-visible{outline:2px solid var(--primary);outline-offset:-1px}
.zg-toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);max-width:min(560px,90vw);padding:8px 14px;border-radius:9999px;border:1px solid var(--border);background:var(--card);color:var(--foreground);box-shadow:0 6px 18px rgba(0,0,0,.14);font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.zg-toast[data-tone="bad"]{color:var(--error)}
.zg-toast:has(button){display:flex;align-items:center;gap:14px;padding-right:8px}
.zg-toast__text{min-width:0;overflow:hidden;text-overflow:ellipsis}
.zg-toast button{all:unset;flex:none;padding:2px 8px;border-radius:9999px;font-weight:500;color:var(--foreground);cursor:pointer}
.zg-toast button:hover{background:var(--secondary)}
.zg-toast button:focus-visible{outline:2px solid var(--primary);outline-offset:1px}
.zg-scrim{position:fixed;inset:0;background:rgba(0,0,0,.18)}
.zg-modal{position:fixed;left:50%;top:30%;transform:translate(-50%,-30%);width:min(420px,90vw);padding:18px 20px 16px;border-radius:12px;border:1px solid var(--border);background:var(--card);box-shadow:0 18px 48px rgba(0,0,0,.22)}
.zg-modal h3{margin:0 0 8px;font-size:15px;font-weight:600}
.zg-modal p{margin:0 0 16px;color:var(--muted-foreground);font-size:13px;line-height:1.55}
.zg-modal .zg-actions{display:flex;justify-content:flex-end;gap:8px}
.zg-btn{all:unset;box-sizing:border-box;height:30px;padding:0 12px;border-radius:8px;font-size:13px;cursor:pointer;border:1px solid var(--border);color:var(--foreground)}
.zg-btn:hover{background:var(--secondary)}
.zg-btn--primary{background:var(--foreground);color:var(--background,var(--card));border-color:transparent}
.zg-btn--primary:hover{opacity:.88;background:var(--foreground)}
.zg-btn:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
.zg-btn:disabled{opacity:.5;cursor:default}
.zg-btn--primary:disabled:hover{opacity:.5}
.zg-btn:not(.zg-btn--primary):disabled:hover{background:transparent}
.zg-btn[aria-busy="true"]{display:inline-flex;align-items:center;gap:6px;opacity:1}
.zg-btn[aria-busy="true"]::before{content:"";width:9px;height:9px;border-radius:50%;border:1.5px solid currentColor;border-right-color:transparent;animation:zg-spin .7s linear infinite}
@keyframes zg-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion: reduce){.zg-btn[aria-busy="true"]::before{animation-duration:2s}}
.zg-export{width:min(400px,90vw)}
.zg-export__head{display:flex;align-items:center;justify-content:space-between;gap:16px}
.zg-export__head h3{margin:0}
.zg-export__about{margin-top:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:var(--muted-foreground)}
.zg-export__opts{display:grid;gap:2px;margin:14px 0 16px}
.zg-opt{display:flex;align-items:flex-start;gap:10px;padding:6px 8px;margin:0 -8px;border-radius:8px;cursor:pointer}
.zg-opt:hover{background:var(--secondary)}
.zg-opt input{appearance:none;-webkit-appearance:none;flex:none;display:grid;place-content:center;width:15px;height:15px;margin:2px 0 0;border-radius:4px;border:1px solid color-mix(in srgb,var(--foreground) 32%,transparent);background:transparent;cursor:pointer;transition:background .12s,border-color .12s}
.zg-opt input::after{content:"";width:7px;height:4px;margin-top:-2px;border:solid var(--background,var(--card));border-width:0 0 1.5px 1.5px;transform:rotate(-45deg) scale(.6);opacity:0;transition:opacity .12s,transform .12s}
.zg-opt input:checked{background:var(--foreground);border-color:var(--foreground)}
.zg-opt input:checked::after{opacity:1;transform:rotate(-45deg) scale(1)}
.zg-opt input:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
.zg-opt__text{display:flex;flex-direction:column;gap:1px;min-width:0;font-size:13px}
.zg-opt__hint{font-size:12px;color:var(--muted-foreground)}
.zg-export .zg-actions{align-items:center}
.zg-export__note{margin-right:auto;font-size:11.5px;color:var(--muted-foreground)}
.zg-pal{position:fixed;left:50%;top:12vh;transform:translateX(-50%);width:min(640px,92vw);max-height:64vh;display:flex;flex-direction:column;border-radius:12px;border:1px solid var(--border);background:var(--card);box-shadow:0 18px 48px rgba(0,0,0,.22);overflow:hidden}
.zg-pal__in{display:flex;align-items:center;gap:8px;padding:0 14px;border-bottom:1px solid var(--border);color:var(--muted-foreground)}
.zg-pal__in input{all:unset;flex:1;height:44px;font-size:14px;color:var(--foreground)}
.zg-pal__in input:focus,.zg-pal__in input:focus-visible{outline:none!important;box-shadow:none!important;border:0!important}
.zg-pal__in input::placeholder{color:var(--muted-foreground)}
.zg-pal__list{overflow-y:auto;padding:4px;scrollbar-width:thin}
.zg-pal__group{padding:8px 10px 4px;font-size:11.5px;color:var(--muted-foreground)}
.zg-pal__item{display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:7px;cursor:pointer;min-width:0}
.zg-pal__item[aria-selected="true"]{background:var(--secondary)}
.zg-pal__item svg{color:var(--muted-foreground)}
.zg-pal__label{flex-shrink:0;max-width:60%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zg-pal__detail{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted-foreground);font-size:12px}
.zg-pal__hint{flex-shrink:0;color:var(--muted-foreground);font-size:11.5px}
.zg-pal__item mark{background:transparent;color:var(--link,var(--primary));font-weight:600}
.zg-pal__empty{padding:18px;text-align:center;color:var(--muted-foreground)}
.zg-fill{top:22%;transform:translate(-50%,-22%);width:min(560px,92vw)}
.zg-fill__fields{display:grid;gap:8px;margin:4px 0 12px}
.zg-fill__row{display:grid;grid-template-columns:minmax(64px,auto) 1fr;align-items:center;gap:10px;font-size:12.5px;color:var(--muted-foreground)}
.zg-fill__row input{all:unset;box-sizing:border-box;height:30px;padding:0 10px;border-radius:7px;border:1px solid var(--border);color:var(--foreground);font-size:13px;background:var(--card)}
.zg-fill__row input:focus-visible{outline:2px solid var(--primary);outline-offset:-1px}
.zg-fill__preview{max-height:180px;overflow-y:auto;white-space:pre-wrap;overflow-wrap:anywhere;padding:10px 12px;margin-bottom:14px;border-radius:8px;background:var(--secondary);font-size:12.5px;line-height:1.55;color:var(--foreground);scrollbar-width:thin}
.zg-fill .zg-actions{align-items:center}
.zg-fill__hint{margin-right:auto;font-size:11.5px;color:var(--muted-foreground)}
.zg-pal__foot{display:flex;justify-content:space-between;gap:8px;padding:6px 12px;border-top:1px solid var(--border);color:var(--muted-foreground);font-size:11.5px}
[data-zg="reply"]{display:flex;align-items:center;align-self:flex-start;flex:0 0 auto;width:100%;max-width:100%;grid-column:1 / -1;height:auto;margin:6px 0 2px;font-size:12px;line-height:18px;color:var(--muted-foreground);font-variant-numeric:tabular-nums;opacity:.78;transition:opacity .15s}
[data-zg-rwrap]{flex-wrap:wrap!important}
[data-zg-rwrap] > [data-zg="reply"]{flex:0 0 100%}
[data-step-index]:hover [data-zg="reply"],[data-zg="reply"]:focus-within{opacity:1}
[data-zg="reply"] button{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;align-self:center;height:auto;gap:6px;min-width:0;max-width:100%;padding:2px 6px;margin-left:-6px;border-radius:6px;cursor:pointer;white-space:nowrap;overflow:hidden}
[data-zg="reply"] button:hover{background:var(--secondary);color:var(--foreground)}
[data-zg="reply"] button:focus-visible{outline:2px solid var(--primary);outline-offset:1px}
[data-zg="reply"] .zg-sep{opacity:.5}
[data-zg="reply"] .zg-reply__model{overflow:hidden;text-overflow:ellipsis;max-width:220px}
[data-zg="reply"] .zg-reply__cache{display:inline-flex;align-items:center;gap:5px}
.zg-mini{display:inline-block;flex-shrink:0;width:16px;height:4px;border-radius:9999px;background:color-mix(in srgb,currentColor 24%,transparent);overflow:hidden}
.zg-mini > i{display:block;height:100%;background:currentColor;border-radius:inherit}
.zg-later{margin-top:16px}
.zg-later__msg{display:block;font-size:12px;color:var(--muted-foreground)}
.zg-chart__head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px;font-size:12px;color:var(--muted-foreground)}
.zg-chart__title{white-space:nowrap}
.zg-legend{display:inline-flex;align-items:center;gap:10px;font-size:11.5px;color:var(--muted-foreground);white-space:nowrap}
.zg-legend > span{display:inline-flex;align-items:center;gap:4px}
.zg-legend i{display:inline-block;width:8px;height:8px;border-radius:2px}
.zg-legend i[data-k="hit"]{background:var(--primary)}
.zg-legend i[data-k="new"]{background:light-dark(#f47230,#e76624)}
.zg-legend i[data-k="pt"]{width:6px;height:6px;border-radius:50%;background:color-mix(in srgb,var(--foreground) 45%,transparent)}
.zg-legend i[data-k="avg"]{width:12px;height:2px;border-radius:2px;background:var(--primary)}
.zg-legend i[data-k="retry"]{box-sizing:border-box;width:7px;height:7px;border-radius:50%;border:1.5px solid var(--warning)}
.zg-chart{display:block;width:100%;overflow:visible;outline:none;cursor:crosshair}
.zg-chart:focus-visible{outline:2px solid var(--primary);outline-offset:3px;border-radius:4px}
.zg-chart rect[data-k="hit"]{fill:var(--primary)}
.zg-chart rect[data-k="new"]{fill:light-dark(#f47230,#e76624)}
.zg-chart .zg-col{transition:opacity .12s}
.zg-chart[data-hover] .zg-col:not([data-on]){opacity:.32}
.zg-chart .zg-grid{stroke:var(--border);stroke-width:1}
.zg-chart .zg-base{stroke:color-mix(in srgb,var(--foreground) 16%,transparent);stroke-width:1}
.zg-chart .zg-axis{font-size:10px;fill:var(--muted-foreground);font-variant-numeric:tabular-nums}
.zg-chart .zg-pt{fill:color-mix(in srgb,var(--foreground) 45%,transparent)}
.zg-chart .zg-pt--retry{fill:none;stroke:var(--warning);stroke-width:1.5}
.zg-chart .zg-avg{fill:none;stroke:var(--primary);stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.zg-chart .zg-cross{stroke:color-mix(in srgb,var(--foreground) 38%,transparent);stroke-width:1;stroke-dasharray:2 3}
.zg-chart .zg-focus{fill:var(--card);stroke:var(--primary);stroke-width:2}
.zg-chart [data-off]{display:none}
.zg-chart__foot{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:6px}
.zg-chart__read{min-height:17px;margin-top:6px;font-size:12px;color:var(--muted-foreground);font-variant-numeric:tabular-nums;text-wrap:pretty}
.zg-chart__read[data-on]{color:var(--foreground)}
.zg-seg{display:inline-flex;padding:2px;border-radius:7px;background:var(--secondary)}
.zg-seg button{all:unset;padding:1px 8px;border-radius:5px;font-size:11.5px;line-height:18px;color:var(--muted-foreground);cursor:pointer;white-space:nowrap}
.zg-seg button[aria-pressed="true"]{background:var(--card);color:var(--foreground);box-shadow:0 1px 2px rgba(0,0,0,.14)}
.zg-seg button:focus-visible{outline:2px solid var(--primary);outline-offset:1px}
[data-zg="halo"]{position:absolute;inset:0;pointer-events:none;z-index:2;transition:opacity .5s ease;animation:zg-fade .6s ease-out}
[data-zg="halo"][data-quiet]{opacity:0}
[data-zg="halo"] svg{position:absolute;left:0;top:0;overflow:visible}
[data-zg="halo"] path{fill:none;stroke-width:1.5;stroke-linecap:round;transition:stroke-dasharray .8s cubic-bezier(.22,.8,.24,1)}
[data-zg="halo"] g{stroke:var(--primary);opacity:.55;transition:opacity .4s}
[data-zg="halo"] g[data-outer]{opacity:.38}
[data-zg="halo"] g[data-outer] path{stroke-width:1.25}
[data-zg="halo"] g[data-tone="notice"]{stroke:var(--warning);opacity:.5}
[data-zg="halo"] g[data-tone="warn"]{stroke:var(--warning);opacity:.85}
[data-zg="halo"] g[data-tone="critical"]{stroke:var(--error);opacity:.9}
[data-zg="halo"] g[data-empty]{opacity:0}
@keyframes zg-fade{from{opacity:0}}
@media (prefers-reduced-motion: reduce){[data-zg="halo"]{animation:none}[data-zg="halo"] path{transition:none}.zg-chart .zg-col{transition:none}}
[data-zg-tall]{max-height:min(60vh,640px)!important}
.zg-bar{position:relative}
.zg-bar__ticks{position:absolute;inset:0;display:flex;pointer-events:none}
.zg-bar__ticks span{flex:1;border-right:1px solid color-mix(in srgb,var(--card) 55%,transparent)}
.zg-bar__ticks span:last-child{border-right:0}
.zg-bar__ref{position:absolute;top:-2px;bottom:-2px;width:2px;margin-left:-1px;border-radius:1px;background:var(--foreground);opacity:.85;pointer-events:none}
.zg-qdual{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.zg-qdual .zg-meter + .zg-meter{margin-top:0}
.zg-ctx-targets{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:12px;padding-top:10px;border-top:1px solid color-mix(in srgb,var(--border) 60%,transparent);font-size:12px;color:var(--muted-foreground)}
[data-zg="stall"]{display:inline-flex;align-items:center;gap:5px;padding:1px 8px;border-radius:9999px;background:color-mix(in srgb,var(--warning) 16%,transparent);color:var(--warning);font-size:11.5px;font-weight:500;cursor:pointer;flex-shrink:0}
[data-zg="stall"]:hover{background:color-mix(in srgb,var(--warning) 24%,transparent)}
[data-zg="stall"] .zg-dot{width:6px;height:6px;border-radius:9999px;background:var(--warning);animation:zg-pulse 1.4s ease-in-out infinite}
.zg-git-filter{width:100%;height:30px;padding:0 10px;margin-bottom:8px;border-radius:8px;border:1px solid var(--border);background:var(--secondary);color:var(--foreground);font:inherit;font-size:12.5px;outline:none}
.zg-git-filter:focus{border-color:var(--primary)}
.zg-git-list{max-height:240px;overflow:auto;display:flex;flex-direction:column;gap:2px}
.zg-git-item{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;padding:6px 8px;border-radius:7px;font-size:12.5px;cursor:pointer;color:var(--foreground)}
.zg-git-item:hover,.zg-git-item[data-sel]{background:var(--secondary)}
.zg-git-item[data-cur]{color:var(--primary);font-weight:500}
.zg-git-item__name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zg-git-item__meta{flex:none;font-size:11px;color:var(--muted-foreground);font-variant-numeric:tabular-nums}
.zg-git-empty{padding:12px 8px;text-align:center;font-size:12px;color:var(--muted-foreground)}
[data-zg="row-date"]{flex:none;margin-right:5px;font-size:10.5px;line-height:1;color:var(--muted-foreground);opacity:.78;font-variant-numeric:tabular-nums}
[data-zg="active-group"]{margin:4px 8px 8px;padding:6px 8px;border-radius:9px;border:1px solid color-mix(in srgb,var(--primary) 26%,var(--border));background:color-mix(in srgb,var(--primary) 6%,var(--card));font-size:12px}
.zg-ag__head{display:flex;align-items:center;gap:6px;font-size:11px;font-weight:600;color:var(--primary);margin-bottom:4px}
.zg-ag__list{display:flex;flex-direction:column;gap:2px}
.zg-ag__item{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:6px;width:100%;padding:4px 6px;border-radius:6px;cursor:pointer;color:var(--foreground);font-size:12px}
.zg-ag__item:hover{background:var(--secondary)}
.zg-ag__item[data-state="waiting"] .zg-dot{background:var(--warning)}
.zg-ag__item .zg-dot{width:6px;height:6px;border-radius:9999px;background:var(--primary);flex:none;animation:zg-pulse 1.5s ease-in-out infinite}
.zg-ag__title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zg-ag__meta{flex:none;font-size:11px;color:var(--muted-foreground);font-variant-numeric:tabular-nums}
.zg-ag__item .zg-sub{flex:none;display:inline-flex;align-items:center;gap:2px;font-size:11px;color:var(--muted-foreground);font-variant-numeric:tabular-nums}
.zg-ag__item .zg-sub svg{flex:none;opacity:.8}
[data-zg-folded]{display:none!important}
[data-zg="proj-more"]{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:4px;width:calc(100% - 16px);margin:2px 8px 4px;padding:3px 8px;border-radius:6px;font-size:11.5px;color:var(--muted-foreground);cursor:pointer}
[data-zg="proj-more"]:hover{background:var(--secondary);color:var(--foreground)}
@media (max-width: 1120px){html[data-zg-ov-pin] [data-testid="overview-panel"]{position:sticky!important;right:0!important;top:0!important;min-width:240px!important;max-width:min(300px,38vw)!important;flex-shrink:0!important;z-index:20!important;background:var(--card)!important;border-left:1px solid var(--border)!important}}
:root{--zg-surface:var(--card);--zg-surface-2:var(--secondary);--zg-fg:var(--foreground);--zg-muted:var(--muted-foreground);--zg-border:var(--border);--zg-accent:var(--primary);--zg-ok:#22c55e;--zg-warn:var(--warning);--zg-bad:var(--error);--zg-radius:10px}
.zg-preview-bg{position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:20px;z-index:2147483100}
.zg-preview{width:min(960px,92vw);max-height:86vh;display:flex;flex-direction:column;border-radius:var(--zg-radius,10px);border:1px solid var(--border);background:var(--card);color:var(--foreground);box-shadow:0 20px 56px rgba(0,0,0,.4);overflow:hidden}
.zg-preview__head{display:flex;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid var(--border);font-size:13px}
.zg-preview__title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.zg-preview__tabs{display:flex;gap:4px;padding:6px 12px;border-bottom:1px solid var(--border);background:var(--secondary);overflow-x:auto}
.zg-preview__tab{all:unset;padding:4px 10px;border-radius:6px;font-size:12px;color:var(--muted-foreground);cursor:pointer;white-space:nowrap}
.zg-preview__tab[aria-selected="true"]{background:var(--card);color:var(--foreground);font-weight:500}
.zg-preview__body{flex:1 1 auto;overflow:auto;padding:12px 14px;font-size:12.5px;line-height:1.55}
.zg-preview__tbl{width:100%;border-collapse:collapse;font-size:12px;font-variant-numeric:tabular-nums}
.zg-preview__tbl th,.zg-preview__tbl td{padding:5px 8px;border:1px solid var(--border);text-align:left;vertical-align:top;max-width:280px;overflow-wrap:anywhere}
.zg-preview__tbl th{background:var(--secondary);font-weight:600;position:sticky;top:0}
.zg-preview__doc h1,.zg-preview__doc h2,.zg-preview__doc h3{margin:12px 0 6px;font-weight:600}
.zg-preview__doc p{margin:6px 0}
.zg-preview__doc,.zg-preview__tbl th,.zg-preview__tbl td{white-space:pre-wrap;tab-size:4}
.zg-preview__frame{width:100%;height:70vh;border:1px solid var(--border);border-radius:6px;background:#fff}
[data-zg="msg-edit"]{all:unset;display:inline-flex;align-items:center;align-self:flex-start;flex:0 0 auto;height:auto;gap:3px;margin-top:4px;padding:2px 7px;border-radius:6px;font-size:11px;color:var(--muted-foreground);cursor:pointer;opacity:0;transition:opacity .15s,background-color .15s}
[data-testid="user-message"]:hover [data-zg="msg-edit"],[data-zg="msg-edit"]:focus-visible{opacity:1}
[data-zg="msg-edit"]:hover{background:var(--secondary);color:var(--foreground)}
.zg-editbox{margin-top:8px;padding:8px;border-radius:8px;border:1px solid var(--border);background:var(--card);display:flex;flex-direction:column;gap:6px}
.zg-editbox textarea{width:100%;min-height:68px;padding:6px 8px;border-radius:6px;border:1px solid var(--border);background:var(--secondary);color:var(--foreground);font:inherit;font-size:12.5px;resize:vertical;outline:none}
.zg-editbox textarea:focus{border-color:var(--primary)}
.zg-editbox__actions{display:flex;justify-content:flex-end;gap:6px}
.zg-editbox__btn{all:unset;padding:4px 10px;border-radius:6px;font-size:12px;cursor:pointer;border:1px solid var(--border);color:var(--foreground)}
.zg-editbox__btn:hover{background:var(--secondary)}
.zg-editbox__btn--pri{background:var(--primary);border-color:var(--primary);color:#fff}
[data-zg="native-search"]{margin-top:8px;padding:8px 10px;border-top:1px solid var(--border);max-height:240px;overflow:auto;font-size:12px}
.zg-ns__head{font-size:11px;font-weight:600;color:var(--primary);margin-bottom:6px}
.zg-ns__item{all:unset;box-sizing:border-box;display:flex;flex-direction:column;gap:2px;width:100%;padding:6px 8px;border-radius:7px;cursor:pointer;color:var(--foreground)}
.zg-ns__item:hover{background:var(--secondary)}
.zg-ns__top{display:flex;align-items:center;gap:6px;font-weight:500}
.zg-ns__kind{font-size:10.5px;padding:1px 5px;border-radius:4px;background:var(--secondary);color:var(--muted-foreground)}
.zg-ns__snip{font-size:11.5px;color:var(--muted-foreground);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-zg="drop-project"]{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--primary) 12%,rgba(0,0,0,.35));border:2px dashed var(--primary);color:var(--foreground);font-size:14px;font-weight:600;pointer-events:none;z-index:2147483050}
[data-zg="think-tr"]{margin:6px 0 8px;padding:7px 10px;border-left:2px solid var(--primary);border-radius:0 6px 6px 0;background:color-mix(in srgb,var(--primary) 7%,var(--card));font-size:12px;line-height:1.5;color:var(--foreground);white-space:pre-wrap}
.zg-tr__head{font-size:10.5px;font-weight:600;color:var(--primary);margin-bottom:3px}
[data-zg="ghost"]{position:fixed;display:inline-flex;align-items:center;gap:8px;max-width:min(540px,80vw);padding:5px 10px;border-radius:8px;border:1px solid color-mix(in srgb,var(--primary) 40%,var(--border));background:var(--card);color:var(--muted-foreground);font-size:12px;line-height:1.35;box-shadow:0 6px 18px rgba(0,0,0,.18);z-index:2147483040;cursor:pointer}
.zg-ghost__text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--foreground)}
.zg-ghost__kbd{flex:none;padding:1px 5px;border-radius:4px;background:var(--secondary);font-size:10.5px;color:var(--primary);font-weight:600}
.zg-enhance-pre{max-height:260px;overflow:auto;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--secondary);font-size:12.5px;line-height:1.5;white-space:pre-wrap;margin-bottom:10px}
`);
  // The user's typography choices, applied to Antigravity's own elements.
  if (s.density === 'compact') {
    out.push(`
[data-testid="user-input-step"]{padding-top:12px!important}
[data-testid="turn-cards-container"]{gap:4px!important;padding-top:2px!important}
[data-testid="worked-for-collapsible"]{min-height:26px!important;padding-top:1px!important;padding-bottom:1px!important}
[data-testid="planner-response-text"] :where(p,ul,ol,pre,blockquote,table){margin-top:.4em!important;margin-bottom:.4em!important}
[data-testid="conversation-row-sidebar"]{padding-top:3px!important;padding-bottom:3px!important}
`);
  }
  // Antigravity sets its font on body[data-agy-font] (beating :root), draws ordinary text at 350 and tunes
  // its own variable font (width 92, rounding, slant for italics). A picked font gets the plain scale
  // instead, upright italics become real italics again, and the tuning does not bend the new font.
  // Code keeps the scale Antigravity gives it: its own rules are declared on the code elements.
  const SANS = 'body,body :where(.font-sans)';
  if (s.fontFamily) {
    const w = s.fontWeight || 400;
    out.push(`:root{--font-sans:${s.fontFamily};--default-font-family:${s.fontFamily}}
${SANS}{--font-sans:${s.fontFamily}!important;--default-font-family:${s.fontFamily}!important;--font-weight-light:300!important;--font-weight-normal:${w}!important;--font-weight-medium:500!important;--font-weight-semibold:600!important;--font-weight-bold:700!important;--font-weight-black:900!important;--agy-gsf-fvs:normal!important;--agy-gsf-italic:italic!important;font-variation-settings:normal!important}
body{font-family:var(--font-sans,${s.fontFamily});font-weight:${w}}`);
  } else if (s.fontWeight) {
    out.push(`${SANS}{--font-weight-normal:${s.fontWeight}!important}body{font-weight:${s.fontWeight}}`);
  }
  if (s.codeFont) out.push(`:root,body{--font-mono:${s.codeFont}!important;--editor-font-family:${s.codeFont}!important}code,pre,kbd,samp,.font-mono{font-family:${s.codeFont}!important}`);
  if (s.fontSize) {
    out.push(`
[data-testid="planner-response-text"],[data-testid="user-message-content"]{font-size:${s.fontSize}px!important}
[data-testid="planner-response-text"] :where(p,li,td,th,blockquote,dd,dt),[data-testid="user-message-content"] :where(p,li,div,span){font-size:inherit!important}
[data-testid="planner-response-text"] :where(pre,code){font-size:${Math.round(s.fontSize * 0.9)}px!important}
`);
  }
  if (s.userMessage === 'accent') {
    out.push(`
.agy-user-bubble-frame{background:color-mix(in srgb,var(--primary) 40%,var(--card-border))!important}
.agy-user-bubble{background:color-mix(in srgb,var(--primary) 7%,var(--card))!important}
`);
  } else if (s.userMessage === 'wide') {
    out.push(`
[data-testid="user-input-step"] [class*="max-w-[80%]"]{max-width:100%!important}
.agy-user-bubble-frame{background:color-mix(in srgb,var(--primary) 30%,var(--card-border))!important}
`);
  }
  if (s.themePreset === 'oled') {
    out.push(`
:root,body{--background:#000000!important;--card:#09090b!important;--popover:#09090b!important;--secondary:#141418!important;--muted:#141418!important;--border:#1f1f24!important;--card-border:#1f1f24!important;--sidebar:#000000!important}
body{background-color:#000000!important}
`);
  } else if (s.themePreset === 'grayscale') {
    out.push(`
:root,body{--background:#121212!important;--card:#1a1a1a!important;--popover:#1a1a1a!important;--secondary:#242424!important;--border:#2e2e2e!important;--card-border:#2e2e2e!important;--primary:#d4d4d8!important;--foreground:#f4f4f5!important;--muted-foreground:#a1a1aa!important}
@media (prefers-color-scheme: light){:root,body{--background:#fafafa!important;--card:#ffffff!important;--secondary:#f0f0f0!important;--border:#e4e4e7!important;--card-border:#e4e4e7!important;--primary:#27272a!important;--foreground:#18181b!important;--muted-foreground:#71717a!important}}
`);
  } else if (s.themePreset === 'nord') {
    out.push(`
:root,body{--background:#2e3440!important;--card:#3b4252!important;--popover:#3b4252!important;--secondary:#434c5e!important;--border:#4c566a!important;--card-border:#4c566a!important;--primary:#88c0d0!important;--foreground:#eceff4!important;--muted-foreground:#d8dee9!important}
`);
  } else if (s.themePreset === 'warm') {
    out.push(`
:root,body{--background:#1c1917!important;--card:#26221f!important;--popover:#26221f!important;--secondary:#312b27!important;--border:#44403c!important;--card-border:#44403c!important;--primary:#f59e0b!important;--foreground:#f5f5f4!important;--muted-foreground:#a8a29e!important}
`);
  }
  if (s.accentColor && /^#[0-9a-f]{6}$/i.test(s.accentColor)) {
    out.push(`:root,body{--primary:${s.accentColor}!important;--ring:${s.accentColor}!important}`);
  }
  if (typeof s.borderRadius === 'number' && s.borderRadius >= 0 && s.borderRadius <= 20) {
    const r = `${Math.round(s.borderRadius)}px`;
    out.push(`:root,body{--radius:${r}!important}.zg-pop,.zg-menu,[data-testid="agent-input-box"] .surface-composer{border-radius:${r}!important}`);
  }
  if (s.customCss && s.customCss.trim()) {
    out.push(`/* ZeroG custom CSS */\n${s.customCss.replace(/<\/style/gi, '<\\/style')}`);
  }
  return out.join('\n');
}

// actions-v2 Stage 2 - the Today list's sheet (specs/design/actions-v2/ActionsToday, ...States, ...Phone). Dark only;
// every colour is a theme variable. The verb is the "generated" look (the Generate orange), never neon.
export const TODAY_CSS = `
.td { display:flex; flex-direction:column; gap:14px; max-width:1240px; --td-text:#E9ECF0; --td-line:rgba(120,130,144,.42); --td-hair:rgba(120,130,144,.20); min-width:0; font-size:14px; color:var(--sa-text); --td-ombre:linear-gradient(135deg, var(--sa-prio-p1), color-mix(in srgb, var(--sa-prio-p1) 45%, var(--sa-text))); }
.td button { font-family:inherit; }
.td-note { font-size:12.5px; line-height:1.5; color:var(--sa-soft); }
.td-num { font-variant-numeric:tabular-nums; }
.td-lbl { font-family:var(--ui-mono, ui-monospace, monospace); font-size:10.5px; letter-spacing:.08em; text-transform:uppercase; color:var(--sa-soft); font-weight:500; }
.td-card { background:transparent; border:1px solid var(--td-line); border-radius:10px; }
.td-bar { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
.td-chip { height:28px; padding:0 10px; border-radius:999px; border:1px solid var(--sa-border); background:transparent; color:var(--sa-soft); font-size:13px; display:inline-flex; align-items:center; gap:6px; white-space:nowrap; cursor:pointer; box-sizing:border-box; }
.td-chip b { font-weight:500; color:var(--sa-text); }
.td-chip[aria-pressed="true"] { border-color:var(--sa-accent); color:var(--sa-text); background:color-mix(in srgb, var(--sa-accent) 12%, transparent); }
.td-chip b.td-bad, .td-bad { color:var(--sa-bad); }
.td-sep { width:1px; height:22px; background:var(--td-hair); }
.td-sel, .td-search { height:28px; box-sizing:border-box; border:1px solid var(--sa-border-strong); border-radius:8px; background:var(--sa-inset); color:var(--sa-text); font:inherit; font-size:13px; padding:0 10px; }
.td-search { width:230px; height:30px; border-color:var(--td-line); background:transparent; }
.td-btn { height:28px; padding:0 10px; border-radius:8px; border:1px solid var(--sa-border); background:var(--sa-surface-2); color:var(--sa-text); font-size:12.5px; font-weight:500; display:inline-flex; align-items:center; gap:6px; white-space:nowrap; cursor:pointer; box-sizing:border-box; }
.td-btn--ghost { background:transparent; }
.td-btn--pri { background:var(--sa-accent); border-color:var(--sa-accent); color:var(--sa-ground); }
.td-btn:disabled { opacity:.55; cursor:default; }
.td-link { all:unset; cursor:pointer; color:var(--sa-link); }
.td-link:focus-visible, .td-ck:focus-visible, .td-mb:focus-visible { outline:2px solid var(--sa-accent); outline-offset:2px; }
.td table { border-collapse:separate; border-spacing:0; width:100%; table-layout:fixed; font-size:13px; }
.td th { text-align:left; font-weight:500; height:34px; padding:0 10px; border-bottom:1px solid var(--sa-border-strong); white-space:nowrap; }
.td td { height:42px; padding:0 10px; border-bottom:1px solid var(--sa-track); color:var(--sa-muted); vertical-align:middle; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.td tr.td-g td { height:32px; background:var(--sa-inset); border-bottom:1px solid var(--sa-border); color:var(--sa-text); font-weight:600; font-size:12.5px; }
.td tr.td-g td span.c, .td-gh span.c { color:var(--sa-soft); font-weight:400; margin-left:8px; }
.td tr.td-more td { height:32px; color:var(--sa-soft); font-size:12.5px; }
.td-rk { color:var(--sa-faint); text-align:right; }
.td-task { color:var(--sa-text); font-weight:500; }
.td-dash { color:var(--sa-faint); }
.td-pill { display:inline-flex; align-items:center; gap:5px; height:20px; padding:0 7px; border-radius:999px; border:1px solid; font-size:11px; font-weight:600; margin-left:7px; vertical-align:middle; }
.td-pill small { font-size:11px; font-weight:500; opacity:.85; }
.td-star { color:var(--sa-accent); display:inline-flex; vertical-align:middle; margin-left:4px; }
.td-ow { display:inline-flex; align-items:center; gap:6px; }
.td-ow i { width:8px; height:8px; border-radius:999px; display:inline-block; }
.td-og { color:var(--sa-soft); display:inline-flex; }
.td-ck { all:unset; cursor:pointer; width:20px; height:20px; border-radius:999px; border:1.5px solid var(--sa-border-strong); box-sizing:border-box; display:inline-flex; align-items:center; justify-content:center; color:transparent; }
.td-ck:hover, .td-ck:focus-visible { border-color:var(--sa-good); color:var(--sa-good); }
.td-vb { height:28px; padding:0 10px; border-radius:8px; border:1px solid rgba(255,138,61,.75); background:transparent; color:#FFB27A; font-size:12.5px; font-weight:500; display:inline-flex; align-items:center; gap:6px; white-space:nowrap; box-sizing:border-box; cursor:pointer; }
.td-vb[aria-expanded="true"] { background:var(--td-ombre); color:var(--sa-ground); border-color:transparent; }
.td-vb:focus-visible, .td-wkin:focus-visible, .td-tab:focus-visible { outline:2px solid var(--sa-accent); outline-offset:2px; }
.td tr.td-on td { background:var(--sa-inset); }
.td td.td-wk { height:auto; padding:0; background:var(--sa-inset); border-bottom:1px solid var(--sa-border); position:relative; white-space:normal; overflow:visible; }
.td td.td-wk::before { content:""; position:absolute; left:0; top:0; bottom:0; width:3px; background:var(--td-ombre); }
.td-wkin { padding:14px 14px 14px 18px; display:flex; flex-direction:column; gap:12px; outline-offset:-2px; }
.td-panes { display:grid; grid-template-columns:300px minmax(0,1fr) 300px; gap:12px; align-items:start; }
.td-panes--two { grid-template-columns:minmax(0,1fr) 300px; }
.td-pane { background:var(--sa-surface); border:1px solid var(--sa-border); border-radius:10px; padding:12px 14px; display:flex; flex-direction:column; gap:9px; min-width:0; white-space:normal; font-size:13px; color:var(--sa-muted); }
.td-genl { display:inline-flex; align-items:center; gap:6px; }
.td-st { display:flex; gap:10px; align-items:flex-start; padding:8px 0; border-bottom:1px solid var(--sa-track); }
.td-st .n { font-family:var(--ui-mono, ui-monospace, monospace); font-size:11px; font-weight:500; color:var(--sa-prio-p1); margin-top:2px; }
.td-st b { color:var(--sa-text); font-weight:500; font-size:13px; }
.td-kv { display:grid; grid-template-columns:54px minmax(0,1fr); gap:4px 8px; font-size:13px; }
.td-draft { background:var(--sa-inset); border:1px solid var(--sa-border-strong); border-radius:8px; padding:10px 12px; font:inherit; font-size:13px; line-height:1.55; color:var(--sa-text); width:100%; box-sizing:border-box; resize:vertical; }
.td-in { height:32px; padding:0 10px; border-radius:8px; border:1px solid var(--sa-border); background:var(--sa-inset); color:var(--sa-text); font-size:13px; box-sizing:border-box; width:100%; }
.td-in:focus-visible { outline:2px solid var(--sa-accent); outline-offset:1px; }
.td-ph .td-in { height:44px; font-size:16px; }
.td-mono { background:var(--sa-inset); border:1px solid var(--sa-border); border-radius:8px; padding:9px 11px; font:11.5px/1.55 var(--ui-mono, ui-monospace, monospace); color:var(--sa-muted); white-space:pre-wrap; overflow:auto; overflow-wrap:anywhere; max-height:170px; margin:0; }
.td-sk { height:8px; border-radius:4px; background:var(--sa-surface-2); }
.td-sk--gen { background:var(--td-ombre); opacity:.5; }
.td-wfoot { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; }
.td-sheet { position:fixed; inset:0; z-index:4003; display:flex; flex-direction:column; justify-content:flex-end; background:color-mix(in srgb, var(--sa-ground) 70%, transparent); }
.td-sheet__in { background:var(--sa-surface); border-top:1px solid var(--sa-border-strong); border-radius:18px 18px 0 0; padding:14px 16px 20px; display:flex; flex-direction:column; gap:12px; box-sizing:border-box; height:calc(100% - 20px); overflow-y:auto; }
.td-sheet .td-pane { border:0; padding:0; background:transparent; }
.td-tabs { display:flex; gap:22px; border-bottom:1px solid var(--sa-border); }
.td-tab { all:unset; cursor:pointer; height:44px; display:inline-flex; align-items:center; font-size:14px; color:var(--sa-soft); border-bottom:2px solid transparent; }
.td-tab[aria-selected="true"] { color:var(--sa-text); font-weight:500; border-bottom-color:var(--sa-prio-p1); }
.td-big { height:48px; min-height:48px; justify-content:center; font-size:15px; flex:1; }
.td-gen { font-family:var(--ui-mono, ui-monospace, monospace); font-size:10.5px; letter-spacing:.08em; text-transform:uppercase; font-weight:500; color:var(--sa-prio-p1); }
.td-mb { all:unset; cursor:pointer; width:26px; height:26px; border-radius:7px; display:inline-flex; align-items:center; justify-content:center; color:var(--sa-soft); }
.td-mb[aria-expanded="true"] { background:var(--sa-inset); outline:1px solid var(--sa-accent); color:var(--sa-text); }
.td-menu { position:fixed; z-index:4003; width:220px; box-sizing:border-box; background:var(--sa-surface); border:1px solid var(--sa-border-strong); border-radius:10px; padding:4px; box-shadow:0 16px 40px rgba(0,0,0,.55); display:flex; flex-direction:column; text-align:left; }
.td-mi { all:unset; cursor:pointer; display:flex; align-items:center; justify-content:space-between; gap:8px; min-height:32px; padding:0 9px; border-radius:7px; font-size:13px; color:var(--sa-text); box-sizing:border-box; }
.td-mi:hover, .td-mi:focus-visible { background:var(--sa-surface-2); }
.td-mi em { font-style:normal; font-size:11.5px; color:var(--sa-soft); }
.td-mi--bad { color:var(--sa-bad); }
.td-mh { padding:6px 9px 4px; }
.td-sepr { height:1px; background:var(--sa-border); margin:4px 0; }
.td-date { height:30px; margin:4px; box-sizing:border-box; border:1px solid var(--sa-border-strong); border-radius:7px; background:var(--sa-inset); color:var(--sa-text); font:inherit; font-size:13px; padding:0 8px; color-scheme:dark; }
.td-toast { position:fixed; left:50%; bottom:24px; transform:translateX(-50%); z-index:4004; display:flex; align-items:center; gap:10px; min-height:40px; padding:6px 12px 6px 14px; border-radius:10px; background:var(--sa-surface); border:1px solid var(--sa-border-strong); font-size:13px; color:var(--sa-text); box-shadow:0 10px 30px rgba(0,0,0,.45); max-width:min(640px, calc(100vw - 32px)); box-sizing:border-box; }
.td-toast .u { all:unset; cursor:pointer; color:var(--sa-link); font-weight:500; height:28px; padding:0 8px; display:inline-flex; align-items:center; gap:6px; white-space:nowrap; }
.td-toast .u span { color:var(--sa-soft); font-weight:400; }
.td-strip { padding:12px 14px; display:flex; flex-direction:column; gap:10px; }
.td-slots { display:flex; gap:8px; }
.td-slot { flex:1; min-width:0; height:54px; border-radius:10px; border:1px solid var(--sa-border); background:var(--sa-inset); padding:8px 10px; box-sizing:border-box; display:flex; gap:9px; align-items:flex-start; }
.td-slot .n { font-family:var(--ui-mono, ui-monospace, monospace); font-size:11px; font-weight:500; color:var(--sa-accent); margin-top:1px; }
.td-slot .t { font-size:12.5px; line-height:1.3; color:var(--sa-text); font-weight:500; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.td-slot .s { font-size:11.5px; color:var(--sa-soft); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.td-empty { padding:28px 20px; display:flex; flex-direction:column; align-items:center; gap:8px; text-align:center; }
.td-empty b { font-size:15px; font-weight:600; color:var(--sa-text); }
.td-rule { padding:12px 14px; display:flex; flex-direction:column; gap:4px; }
.td-card.td-confirm { padding:12px 14px; }
.td-ph { display:flex; flex-direction:column; gap:10px; }
.td-ph .td-bar { flex-wrap:nowrap; overflow-x:auto; max-width:100%; min-width:0; scrollbar-width:none; }
.td-ph .td-vb { height:44px; flex:1; justify-content:center; font-size:14px; }
.td-ph .td-dn { flex:none; width:84px; }
.td-ph .td-chip { height:36px; flex:none; }
.td-gh { margin:14px 0 8px; font-size:15px; font-weight:600; color:var(--td-text); display:flex; align-items:baseline; gap:8px; }
.td-pcard { padding:12px 0; border-top:1px solid var(--td-hair); display:flex; flex-direction:column; gap:6px; min-width:0; }
.td-pcard .td-task { font-size:15px; line-height:1.3; white-space:normal; overflow-wrap:anywhere; }
.td-pline { font-size:13px; display:flex; align-items:center; gap:12px; flex-wrap:wrap; min-width:0; }
.td-pline > .co { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.td-pact { display:flex; gap:8px; margin-top:2px; }
.td-dn { flex:1; height:44px; border-radius:7px; border:1px solid var(--sa-border-strong); background:transparent; color:var(--sa-text); font-size:14px; font-weight:500; display:inline-flex; align-items:center; justify-content:center; gap:6px; cursor:pointer; }
.td-dn svg { color:var(--sa-good); }
.td-ph .td-mb { width:44px; height:44px; border:1px solid var(--sa-border-strong); box-sizing:border-box; }
.td-ph .td-mi { min-height:44px; }
.td-ph .td-fold { height:44px; justify-content:center; }
.td-ph .td-toast { bottom:auto; top:12px; }
.td-fix { display:flex; flex-direction:column; gap:6px; padding:10px 0; border-top:1px solid var(--sa-track); }
.td-fix b { font-size:14px; font-weight:600; color:var(--sa-text); }
.td-fix b.td-bad { color:var(--sa-bad); }
/* facade-v1 Stage 2 - Kit v2 (specs/design/facade-v1/today): K11 header, K3 filter box, K16 table, no card */
.td-head { position:relative; display:flex; align-items:flex-end; justify-content:space-between; gap:20px; flex-wrap:wrap; margin-bottom:8px; }
.td-h1 { margin:0; font-size:44px; font-weight:600; letter-spacing:-.03em; line-height:1; color:var(--td-text); }
.td-ph .td-h1 { font-size:30px; }
.td-f[aria-pressed="true"] { background:#2E3540; border-color:var(--td-text); }
.td-f { height:30px; font-size:13px; padding:0 12px; }
.td-f b, .td-segn { font-weight:600; margin-left:2px; color:var(--td-text); }
.td-gap { color:#F2B544 !important; }
.td-five { display:flex; align-items:center; gap:14px; padding:10px 14px; flex-wrap:wrap; }
.td-x { all:unset; cursor:pointer; color:var(--sa-soft); padding:0 4px; }
.td-x:focus-visible { outline:2px solid var(--sa-accent); }
.td-t { border-collapse:collapse !important; width:100%; table-layout:fixed; font-size:13.5px; }
.td .td-t th { height:34px; padding:0 10px 0 0; border-bottom:1px solid var(--td-line); font:500 10.5px 'Geist Mono', ui-monospace, monospace; letter-spacing:.1em; text-transform:uppercase; color:#A8B2C0; }
.td .td-t td { height:42px; padding:0 10px 0 0; border-bottom:0; border-top:1px solid var(--td-hair); color:#C9D0D9; }
.td .td-t tr.td-g td { height:36px; background:transparent; border-top:1px solid var(--td-line); border-bottom:0; color:var(--td-text); font-size:13.5px; font-weight:600; }
.td .td-t tr.td-g td span.c { font:400 12px 'Geist Mono', ui-monospace, monospace; color:#A8B2C0; }
.td .td-t td.td-rk { text-align:left; font:12px 'Geist Mono', ui-monospace, monospace; color:#A8B2C0; }
.td .td-t .td-task { color:var(--td-text); font-weight:400; }
.td-ph .td-pact .td-vb { height:44px; }
.td-ph .td-bar { gap:8px; }
.td-ph .td-f { height:40px; flex:none; }
.td-dn { height:44px; width:84px; flex:none; }
@media (prefers-reduced-motion: no-preference) { .td-ck, .td-chip, .td-mi { transition:background .12s, border-color .12s, color .12s; } }
`;

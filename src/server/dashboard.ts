/**
 * Vigil web dashboard.
 *
 * A single self-contained HTML document (inline CSS + JS, no external
 * assets, charts drawn as inline SVG) served by the Vigil server.
 * It talks to the same-origin JSON API under /v1.
 *
 * Note: the embedded script deliberately uses string concatenation
 * instead of template literals so it can live inside this template
 * literal without escaping.
 */
export const dashboardHtml: string = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Vigil — LLM Observability</title>
<style>
  :root{
    --bg:#0a0d13; --bg2:#0e121b; --panel:#121826; --panel2:#161e30;
    --border:#232c42; --border-soft:#1b2336;
    --text:#e8ecf5; --muted:#94a0b8; --faint:#64718c;
    --accent:#7c6cff; --accent2:#2dd4bf; --amber:#f5b453;
    --red:#fb7185; --green:#34d399; --blue:#60a5fa;
    --radius:14px;
    --shadow:0 10px 30px rgba(0,0,0,.35);
    --mono:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;
    --sans:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,"Helvetica Neue",Arial,sans-serif;
  }
  *{box-sizing:border-box}
  html,body{margin:0;padding:0}
  body{background:radial-gradient(1100px 500px at 85% -10%,rgba(124,108,255,.14),transparent 60%),radial-gradient(800px 420px at -10% 0%,rgba(45,212,191,.08),transparent 55%),var(--bg);color:var(--text);font-family:var(--sans);font-size:14px;line-height:1.5;-webkit-font-smoothing:antialiased}
  a{color:var(--accent2);text-decoration:none}
  a:hover{text-decoration:underline}
  button{font-family:inherit;cursor:pointer}
  :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  ::-webkit-scrollbar{width:10px;height:10px}
  ::-webkit-scrollbar-thumb{background:#2a3550;border-radius:6px;border:2px solid var(--bg)}
  ::-webkit-scrollbar-track{background:transparent}

  .layout{display:flex;min-height:100vh}
  /* ---------- sidebar ---------- */
  .sidebar{width:228px;flex:0 0 228px;border-right:1px solid var(--border-soft);background:linear-gradient(180deg,rgba(22,30,48,.65),rgba(14,18,27,.35));padding:22px 16px;display:flex;flex-direction:column;gap:26px;position:sticky;top:0;height:100vh}
  .brand{display:flex;align-items:center;gap:11px;padding:2px 6px}
  .brand-mark{width:36px;height:36px;flex:0 0 36px;border-radius:10px;background:linear-gradient(135deg,var(--accent),#4f46e5 55%,var(--accent2));display:flex;align-items:center;justify-content:center;box-shadow:0 6px 18px rgba(124,108,255,.35)}
  .brand-name{font-size:19px;font-weight:700;letter-spacing:.02em;line-height:1.1}
  .brand-sub{font-size:11px;color:var(--muted);letter-spacing:.04em}
  .nav{display:flex;flex-direction:column;gap:4px}
  .nav-label{font-size:10.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--faint);padding:0 10px 6px}
  .nav-item{display:flex;align-items:center;gap:10px;width:100%;text-align:left;background:transparent;border:1px solid transparent;color:var(--muted);padding:9px 10px;border-radius:10px;font-size:14px;font-weight:550;transition:background .15s,color .15s}
  .nav-item svg{flex:0 0 17px;opacity:.85}
  .nav-item:hover{background:rgba(124,108,255,.09);color:var(--text)}
  .nav-item.active{background:linear-gradient(90deg,rgba(124,108,255,.20),rgba(45,212,191,.10));border-color:rgba(124,108,255,.35);color:#fff}
  .sidebar-foot{margin-top:auto;padding:12px;border:1px solid var(--border-soft);border-radius:12px;background:rgba(18,24,38,.6);color:var(--muted);font-size:12px}
  .sidebar-foot strong{color:var(--text);display:block;font-size:12.5px;margin-bottom:2px}
  .dot{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--green);margin-right:6px;box-shadow:0 0 8px rgba(52,211,153,.8)}

  /* ---------- main ---------- */
  .main{flex:1;min-width:0;padding:26px 32px 56px;max-width:1440px;margin:0 auto;width:100%}
  .topbar{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:22px;flex-wrap:wrap}
  .page-title{font-size:25px;font-weight:730;letter-spacing:-.01em;margin:0}
  .page-sub{color:var(--muted);margin:3px 0 0;font-size:13.5px}
  .top-actions{display:flex;gap:9px;align-items:center;flex-wrap:wrap}

  .btn{background:var(--panel2);border:1px solid var(--border);color:var(--text);padding:8px 14px;border-radius:10px;font-size:13px;font-weight:600;transition:background .15s,border-color .15s}
  .btn:hover{background:#1c2740;border-color:#31405f}
  .btn.primary{background:linear-gradient(135deg,var(--accent),#5b4fe0);border-color:transparent;color:#fff}
  .btn.primary:hover{filter:brightness(1.1)}
  .btn.ghost{background:transparent}
  .btn.small{padding:5px 10px;font-size:12.5px;border-radius:8px}
  .btn:disabled{opacity:.45;cursor:not-allowed}
  .btn.danger:hover{border-color:var(--red);color:var(--red)}

  .panel{background:linear-gradient(180deg,var(--panel2),var(--panel));border:1px solid var(--border-soft);border-radius:var(--radius);box-shadow:var(--shadow);padding:18px 20px;margin-bottom:18px}
  .panel-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;margin-bottom:14px;flex-wrap:wrap}
  .panel-title{font-size:15px;font-weight:680;margin:0}
  .panel-sub{color:var(--muted);font-size:12.5px;margin:2px 0 0}
  .grid{display:grid;gap:18px}
  .grid.cols-2{grid-template-columns:1fr 1fr}
  .grid.cols-3{grid-template-columns:repeat(3,1fr)}
  .grid .panel{margin-bottom:0}
  .section-gap{margin-bottom:18px}

  /* KPI cards */
  .kpis{display:grid;grid-template-columns:repeat(6,1fr);gap:14px;margin-bottom:18px}
  .kpi{background:linear-gradient(180deg,var(--panel2),var(--panel));border:1px solid var(--border-soft);border-radius:var(--radius);padding:16px 17px;box-shadow:var(--shadow);position:relative;overflow:hidden}
  .kpi::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--accent)}
  .kpi.teal::before{background:var(--accent2)} .kpi.amber::before{background:var(--amber)}
  .kpi.red::before{background:var(--red)} .kpi.green::before{background:var(--green)} .kpi.blue::before{background:var(--blue)}
  .kpi-label{font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)}
  .kpi-value{font-size:26px;font-weight:740;letter-spacing:-.02em;margin:5px 0 2px;font-variant-numeric:tabular-nums;white-space:nowrap}
  .kpi-sub{font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}

  /* forms */
  .toolbar{display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end}
  .field{display:flex;flex-direction:column;gap:5px}
  .field label{font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--faint)}
  .input,select.input{background:#0c111d;border:1px solid var(--border);color:var(--text);border-radius:9px;padding:8px 11px;font-size:13.5px;font-family:inherit;min-height:36px}
  .input::placeholder{color:var(--faint)}
  .input:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px rgba(124,108,255,.22)}
  .input.wide{min-width:230px} .input.med{min-width:150px} .input.narrow{width:104px}

  /* tables */
  .table-wrap{overflow-x:auto;margin:0 -20px;padding:0 20px}
  table{border-collapse:collapse;width:100%;font-size:13.5px}
  th{text-align:left;font-size:11px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--faint);padding:8px 10px;border-bottom:1px solid var(--border);white-space:nowrap}
  td{padding:10px;border-bottom:1px solid var(--border-soft);vertical-align:middle;font-variant-numeric:tabular-nums}
  tbody tr{transition:background .12s}
  tbody tr.clickable{cursor:pointer}
  tbody tr.clickable:hover{background:rgba(124,108,255,.07)}
  td.num,th.num{text-align:right}
  .mono{font-family:var(--mono);font-size:12.5px}
  .muted{color:var(--muted)} .faint{color:var(--faint)} .small{font-size:12.5px}
  .truncate{max-width:340px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .strong{font-weight:640}

  .badge{display:inline-flex;align-items:center;gap:5px;padding:2px 9px;border-radius:999px;font-size:11.5px;font-weight:650;border:1px solid var(--border);background:rgba(148,160,184,.10);color:var(--muted);white-space:nowrap}
  .badge.good{background:rgba(52,211,153,.13);border-color:rgba(52,211,153,.4);color:var(--green)}
  .badge.bad{background:rgba(251,113,133,.13);border-color:rgba(251,113,133,.42);color:var(--red)}
  .badge.warn{background:rgba(245,180,83,.13);border-color:rgba(245,180,83,.42);color:var(--amber)}
  .badge.violet{background:rgba(124,108,255,.15);border-color:rgba(124,108,255,.45);color:#b3a8ff}
  .badge.teal{background:rgba(45,212,191,.12);border-color:rgba(45,212,191,.4);color:var(--accent2)}
  .chip{display:inline-block;padding:1px 8px;margin:1px 3px 1px 0;border-radius:999px;background:#0c111d;border:1px solid var(--border-soft);color:var(--muted);font-size:11.5px;font-family:var(--mono)}
  .sharebar{height:6px;border-radius:4px;background:#0c111d;overflow:hidden;min-width:90px}
  .sharebar>div{height:100%;border-radius:4px;background:linear-gradient(90deg,var(--accent),var(--accent2))}

  /* charts */
  .chart{width:100%;height:auto;display:block}
  .chart text{fill:var(--faint);font-size:10.5px;font-family:var(--sans)}
  .chart .gridline{stroke:var(--border-soft);stroke-width:1}
  .legend{display:flex;gap:16px;flex-wrap:wrap;font-size:12px;color:var(--muted)}
  .legend span{display:inline-flex;align-items:center;gap:6px}
  .swatch{width:10px;height:10px;border-radius:3px;display:inline-block}

  /* states */
  .empty,.error-box,.loading{padding:44px 24px;text-align:center;color:var(--muted)}
  .empty h3,.error-box h3{color:var(--text);margin:0 0 6px;font-size:16px}
  .empty p,.error-box p{margin:0 auto 14px;max-width:460px}
  .error-box{border:1px solid rgba(251,113,133,.4);background:rgba(251,113,133,.07);border-radius:var(--radius)}
  .spinner{width:30px;height:30px;margin:0 auto 14px;border-radius:50%;border:3px solid var(--border);border-top-color:var(--accent);animation:spin .8s linear infinite}
  @keyframes spin{to{transform:rotate(360deg)}}
  .skeleton{height:14px;border-radius:6px;background:linear-gradient(90deg,#182136,#212c46,#182136);background-size:200% 100%;animation:shimmer 1.3s infinite;margin:10px 0}
  @keyframes shimmer{to{background-position:-200% 0}}

  .pager{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-top:14px;flex-wrap:wrap;color:var(--muted);font-size:13px}
  .pager .btns{display:flex;gap:8px}

  /* waterfall */
  .wf-head,.wf-row{display:grid;grid-template-columns:minmax(230px,1.35fr) minmax(180px,2fr) 92px 118px 84px 96px;gap:12px;align-items:center}
  .wf-head{font-size:11px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--faint);padding:6px 10px;border-bottom:1px solid var(--border)}
  .wf-head .num{text-align:right}
  .wf-row{padding:8px 10px;border-bottom:1px solid var(--border-soft);cursor:pointer;border-radius:8px;font-variant-numeric:tabular-nums}
  .wf-row:hover{background:rgba(124,108,255,.07)}
  .wf-row.selected{background:rgba(124,108,255,.13);box-shadow:inset 0 0 0 1px rgba(124,108,255,.45)}
  .wf-name{display:flex;align-items:center;gap:8px;min-width:0}
  .wf-name .nm{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}
  .wf-track{position:relative;height:18px;background:#0c111d;border:1px solid var(--border-soft);border-radius:6px;overflow:hidden}
  .wf-bar{position:absolute;top:3px;bottom:3px;border-radius:4px;min-width:3px}
  .wf-cell{text-align:right;color:var(--muted);font-size:12.5px;white-space:nowrap}
  .wf-scroll{overflow-x:auto}
  .wf-inner{min-width:860px}

  pre.json{background:#0a0f1a;border:1px solid var(--border-soft);border-radius:11px;padding:14px 16px;font-family:var(--mono);font-size:12.5px;line-height:1.55;overflow:auto;max-height:380px;white-space:pre-wrap;word-break:break-word;margin:0;color:#c9d4ea}
  .kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px 20px;margin-bottom:16px}
  .kv div span{display:block;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--faint)}
  .kv div strong{font-size:14px;font-weight:620;word-break:break-word}
  .inspector-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}
  .inspector-grid .full{grid-column:1/-1}
  h4.mini{margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--muted)}

  /* prompts / diff */
  .split{display:grid;grid-template-columns:320px 1fr;gap:18px;align-items:start}
  .list-item{width:100%;text-align:left;background:transparent;border:1px solid transparent;border-bottom:1px solid var(--border-soft);color:var(--text);padding:12px 10px;border-radius:10px}
  .list-item:hover{background:rgba(124,108,255,.07)}
  .list-item.active{background:rgba(124,108,255,.13);border-color:rgba(124,108,255,.4)}
  .pill-row{display:flex;gap:7px;flex-wrap:wrap}
  .pill{background:#0c111d;border:1px solid var(--border);color:var(--muted);border-radius:999px;padding:4px 12px;font-size:12.5px;font-weight:620}
  .pill:hover{color:var(--text)}
  .pill.active{background:var(--accent);border-color:var(--accent);color:#fff}
  .diff{font-family:var(--mono);font-size:12.5px;border:1px solid var(--border-soft);border-radius:11px;overflow:auto;max-height:520px;background:#0a0f1a}
  .diff-line{display:grid;grid-template-columns:44px 44px 22px 1fr;gap:0;padding:2px 0;white-space:pre-wrap;word-break:break-word}
  .diff-line .ln{color:var(--faint);text-align:right;padding-right:10px;user-select:none}
  .diff-line .sign{text-align:center;user-select:none;font-weight:700}
  .diff-line.added{background:rgba(52,211,153,.11)} .diff-line.added .sign{color:var(--green)}
  .diff-line.removed{background:rgba(251,113,133,.11)} .diff-line.removed .sign{color:var(--red)}
  .diff-line.unchanged{color:var(--muted)}

  .compare-kpis{grid-template-columns:repeat(3,1fr)}
  @media (max-width:820px){.compare-kpis{grid-template-columns:1fr}}
  .delta-up{color:var(--green);font-weight:700}.delta-down{color:var(--red);font-weight:700}.delta-flat{color:var(--muted);font-weight:700}
  .case-list{margin:0;padding:0;list-style:none}
  .case-list li{padding:9px 11px;border:1px solid var(--border-soft);border-radius:10px;margin-bottom:8px;background:#0c111d;font-size:13px;word-break:break-word}
  details summary{cursor:pointer;color:var(--muted);font-weight:620;padding:6px 0}
  .backlink{display:inline-flex;align-items:center;gap:6px;margin-bottom:14px;font-weight:620;font-size:13.5px;background:none;border:none;color:var(--accent2);padding:0}
  .backlink:hover{text-decoration:underline}

  @media (max-width:1180px){.kpis{grid-template-columns:repeat(3,1fr)}}
  @media (max-width:980px){
    .grid.cols-2,.grid.cols-3,.inspector-grid{grid-template-columns:1fr}
    .split{grid-template-columns:1fr}
  }
  @media (max-width:820px){
    .layout{flex-direction:column}
    .sidebar{width:100%;flex:none;height:auto;position:static;flex-direction:row;align-items:center;flex-wrap:wrap;padding:14px 16px;gap:14px}
    .nav{flex-direction:row;flex-wrap:wrap}
    .nav-label,.sidebar-foot{display:none}
    .nav-item{width:auto}
    .main{padding:20px 16px 44px}
    .kpis{grid-template-columns:repeat(2,1fr)}
    .input.wide{min-width:180px}
  }
  @media (max-width:480px){.kpis{grid-template-columns:1fr}.kpi-value{font-size:23px}}
</style>
</head>
<body>
<div class="layout">
  <aside class="sidebar">
    <div class="brand">
      <div class="brand-mark" aria-hidden="true">
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 4.8 12 4.8 21.5 12 21.5 12 18 19.2 12 19.2 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3.2" fill="#fff" stroke="none"/></svg>
      </div>
      <div>
        <div class="brand-name">Vigil</div>
        <div class="brand-sub">LLM OBSERVABILITY</div>
      </div>
    </div>
    <nav class="nav" id="nav" aria-label="Primary">
      <div class="nav-label">Monitor</div>
      <button class="nav-item" data-view="overview"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>Overview</button>
      <button class="nav-item" data-view="traces"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h10M4 18h13"/><circle cx="19" cy="17" r="2.4"/></svg>Traces</button>
      <div class="nav-label" style="padding-top:14px">Build</div>
      <button class="nav-item" data-view="prompts"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h11l3 3v15H5z"/><path d="M9 9h6M9 13h6M9 17h4"/></svg>Prompts</button>
      <button class="nav-item" data-view="evals"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6M10 3v6L4.5 19a2 2 0 0 0 1.8 3h11.4a2 2 0 0 0 1.8-3L14 9V3"/><path d="M7.5 15h9"/></svg>Evals</button>
    </nav>
    <div class="sidebar-foot">
      <strong><span class="dot"></span>Self-hosted</strong>
      Traces, prompts and evals from your own Vigil server. Data never leaves this origin.
    </div>
  </aside>
  <main class="main">
    <div class="topbar">
      <div>
        <h1 class="page-title" id="pageTitle">Overview</h1>
        <p class="page-sub" id="pageSub">Cost, latency, errors and tokens across your LLM traffic.</p>
      </div>
      <div class="top-actions">
        <button class="btn ghost" id="apiKeyBtn" type="button">Set API key</button>
        <button class="btn" id="refreshBtn" type="button">Refresh</button>
      </div>
    </div>
    <div id="app" aria-live="polite"></div>
  </main>
</div>
<script>
'use strict';
/* ================= helpers ================= */
function $(sel, root){ return (root || document).querySelector(sel); }
function $all(sel, root){ return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
function esc(v){
  if (v === null || v === undefined) return '';
  return String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
function isNum(v){ return typeof v === 'number' && isFinite(v); }
function fmtNum(v){
  if (!isNum(v)) return '—';
  return Math.round(v).toLocaleString('en-US');
}
function fmtCompact(v){
  if (!isNum(v)) return '—';
  var a = Math.abs(v);
  if (a >= 1e9) return (v/1e9).toFixed(2).replace(/0+$/,'').replace(/\\.$/,'') + 'B';
  if (a >= 1e6) return (v/1e6).toFixed(2).replace(/0+$/,'').replace(/\\.$/,'') + 'M';
  if (a >= 1e4) return (v/1e3).toFixed(1).replace(/\\.0$/,'') + 'k';
  return fmtNum(v);
}
function fmtCost(v){
  if (!isNum(v)) return '—';
  if (v === 0) return '$0.00';
  var a = Math.abs(v);
  if (a >= 1000) return '$' + v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  if (a >= 1) return '$' + v.toFixed(2);
  if (a >= 0.01) return '$' + v.toFixed(4);
  return '$' + v.toFixed(6);
}
function fmtMs(v){
  if (!isNum(v)) return '—';
  if (v < 1000) return Math.round(v) + ' ms';
  if (v < 60000) return (v/1000).toFixed(2).replace(/0+$/,'').replace(/\\.$/,'') + ' s';
  var m = Math.floor(v/60000), s = Math.round((v % 60000)/1000);
  return m + 'm ' + s + 's';
}
function fmtRate(v){
  if (!isNum(v)) return '—';
  var pct = v <= 1 ? v * 100 : v;
  return pct.toFixed(pct >= 10 || pct === 0 ? 1 : 2) + '%';
}
function fmtScore(v){
  if (!isNum(v)) return '—';
  return v.toFixed(3).replace(/0+$/,'').replace(/\\.$/,'.0');
}
function fmtDate(v){
  if (!v) return '—';
  var d = new Date(v);
  if (isNaN(d.getTime())) return String(v);
  return d.toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'2-digit',minute:'2-digit'});
}
function fmtDay(v){
  if (!v) return '—';
  var s = String(v);
  if (/^\\d{4}-\\d{2}-\\d{2}/.test(s)) return s.slice(0,10);
  var d = new Date(v);
  return isNaN(d.getTime()) ? s : d.toISOString().slice(0,10);
}
function shortDay(v){
  var s = fmtDay(v);
  return s.length === 10 ? s.slice(5) : s;
}
function truncate(v, n){
  var s = v === null || v === undefined ? '' : String(v);
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
function prettyJson(v){
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'string'){
    var t = v.trim();
    if ((t.charAt(0) === '{' && t.charAt(t.length-1) === '}') || (t.charAt(0) === '[' && t.charAt(t.length-1) === ']')){
      try { return JSON.stringify(JSON.parse(t), null, 2); } catch (e) { return v; }
    }
    return v;
  }
  try { return JSON.stringify(v, null, 2); } catch (e) { return String(v); }
}
function statusBadge(status){
  var s = String(status || 'unknown');
  var low = s.toLowerCase();
  var cls = 'badge';
  if (/(^|[^a-z])(ok|success|succeeded|completed|complete|pass|passed)([^a-z]|$)/.test(low)) cls += ' good';
  else if (/(error|fail|failed|failure|timeout|cancel)/.test(low)) cls += ' bad';
  else if (/(running|pending|queued|in.progress)/.test(low)) cls += ' warn';
  return '<span class="' + cls + '">' + esc(s) + '</span>';
}
function typeBadge(type){
  var t = String(type || 'span');
  var low = t.toLowerCase();
  var cls = 'badge';
  if (low.indexOf('llm') >= 0 || low.indexOf('generation') >= 0 || low.indexOf('chat') >= 0) cls += ' violet';
  else if (low.indexOf('tool') >= 0 || low.indexOf('function') >= 0) cls += ' teal';
  else if (low.indexOf('retriev') >= 0 || low.indexOf('embed') >= 0) cls += ' warn';
  return '<span class="' + cls + '">' + esc(t) + '</span>';
}
function chips(list){
  if (!list || !list.length) return '<span class="faint">—</span>';
  return list.map(function(x){ return '<span class="chip">' + esc(x) + '</span>'; }).join('');
}
function qs(params){
  var parts = [];
  Object.keys(params).forEach(function(k){
    var v = params[k];
    if (v !== null && v !== undefined && v !== '') parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
  });
  return parts.length ? '?' + parts.join('&') : '';
}
function loadingHtml(label){
  return '<div class="panel"><div class="loading"><div class="spinner"></div><div>' + esc(label || 'Loading…') + '</div></div></div>';
}
function emptyHtml(title, body){
  return '<div class="empty"><h3>' + esc(title) + '</h3><p>' + esc(body) + '</p></div>';
}
function errorHtml(err){
  var msg = err && err.message ? err.message : String(err || 'Something went wrong.');
  return '<div class="error-box"><h3>Could not load data</h3><p>' + esc(msg) + '</p>' +
    '<button class="btn" type="button" data-retry="1">Try again</button></div>';
}
function bindRetry(root, fn){
  var b = $('[data-retry]', root);
  if (b) b.addEventListener('click', fn);
}

/* ================= API + auth ================= */
var authPrompted = false;
function storedKey(){
  try { return window.localStorage.getItem('vigilApiKey') || ''; } catch (e) { return ''; }
}
function api(path, retried){
  var headers = { 'Accept': 'application/json' };
  var key = storedKey();
  if (key) headers['Authorization'] = 'Bearer ' + key;
  return fetch(path, { headers: headers }).then(function(res){
    if (res.status === 401 && !retried && storedKey() && storedKey() !== key){
      /* A parallel request already prompted and stored a key; just retry. */
      return api(path, true);
    }
    if (res.status === 401 && !retried && !authPrompted){
      authPrompted = true;
      var entered = window.prompt('This Vigil server requires an API key. Enter your API key:');
      if (entered){
        try { window.localStorage.setItem('vigilApiKey', entered.trim()); } catch (e) {}
        updateKeyBtn();
        return api(path, true);
      }
      throw new Error('Authentication required (401). Use the "Set API key" button to add a key, then refresh.');
    }
    if (!res.ok){
      return res.text().then(function(text){
        var detail = '';
        try {
          var parsed = JSON.parse(text);
          detail = parsed.error || parsed.message || '';
          if (detail && typeof detail === 'object') detail = detail.message || JSON.stringify(detail);
        } catch (e) { detail = text ? truncate(text, 180) : ''; }
        throw new Error('Request failed (' + res.status + ')' + (detail ? ': ' + detail : '') + ' — ' + path);
      });
    }
    return res.json();
  }).catch(function(err){
    if (err instanceof TypeError) throw new Error('Network error reaching the Vigil API. Is the server running?');
    throw err;
  });
}
function updateKeyBtn(){
  var b = $('#apiKeyBtn');
  if (b) b.textContent = storedKey() ? 'API key saved' : 'Set API key';
}

/* ================= SVG charts ================= */
function niceMax(values){
  var m = 0;
  values.forEach(function(v){ if (isNum(v) && v > m) m = v; });
  if (m <= 0) return 1;
  var pow = Math.pow(10, Math.floor(Math.log10(m)));
  var n = m / pow;
  var nice = n <= 1 ? 1 : n <= 1.5 ? 1.5 : n <= 2 ? 2 : n <= 3 ? 3 : n <= 5 ? 5 : 10;
  return nice * pow;
}
function chartFrame(W, H, padL, padR, padT, padB, max, fmt){
  var iw = W - padL - padR, ih = H - padT - padB, out = '';
  for (var i = 0; i <= 4; i++){
    var y = padT + ih - (ih * i / 4);
    out += '<line class="gridline" x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '"/>';
    out += '<text x="' + (padL - 7) + '" y="' + (y + 3.5).toFixed(1) + '" text-anchor="end">' + esc(fmt(max * i / 4)) + '</text>';
  }
  return { svg: out, iw: iw, ih: ih };
}
function xLabels(points, W, padL, padR, H, padB){
  var iw = W - padL - padR, out = '';
  var step = Math.max(1, Math.ceil(points.length / 7));
  points.forEach(function(p, i){
    if (i % step !== 0 && i !== points.length - 1) return;
    var x = points.length === 1 ? padL + iw / 2 : padL + iw * i / (points.length - 1);
    out += '<text x="' + x.toFixed(1) + '" y="' + (H - padB + 18) + '" text-anchor="middle">' + esc(shortDay(p.label)) + '</text>';
  });
  return out;
}
function barChart(points, color, fmt){
  if (!points.length) return emptyHtml('No data in range', 'Once traces are ingested, daily activity will chart here.');
  var W = 640, H = 232, padL = 58, padR = 14, padT = 14, padB = 32;
  var max = niceMax(points.map(function(p){ return p.value; }));
  var f = chartFrame(W, H, padL, padR, padT, padB, max, fmt);
  var slot = f.iw / points.length;
  var bw = Math.max(3, Math.min(42, slot * 0.62));
  var bars = points.map(function(p, i){
    var v = isNum(p.value) ? p.value : 0;
    var h = Math.max(v > 0 ? 2 : 0, f.ih * v / max);
    var x = padL + slot * i + (slot - bw) / 2;
    var y = padT + f.ih - h;
    return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3" fill="' + color + '" opacity="0.9"><title>' + esc(fmtDay(p.label) + ': ' + fmt(v)) + '</title></rect>';
  }).join('');
  return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img">' + f.svg + bars + xLabels(points, W, padL, padR, H, padB) + '</svg>';
}
function lineChart(points, color, fmt){
  if (!points.length) return emptyHtml('No data in range', 'Once traces are ingested, daily activity will chart here.');
  var W = 640, H = 232, padL = 58, padR = 14, padT = 14, padB = 32;
  var max = niceMax(points.map(function(p){ return p.value; }));
  var f = chartFrame(W, H, padL, padR, padT, padB, max, fmt);
  function xy(p, i){
    var v = isNum(p.value) ? p.value : 0;
    var x = points.length === 1 ? padL + f.iw / 2 : padL + f.iw * i / (points.length - 1);
    var y = padT + f.ih - f.ih * v / max;
    return [x, y, v];
  }
  var coords = points.map(xy);
  var line = coords.map(function(c){ return c[0].toFixed(1) + ',' + c[1].toFixed(1); }).join(' ');
  var base = padT + f.ih;
  var area = 'M' + coords[0][0].toFixed(1) + ',' + base + ' L' + coords.map(function(c){ return c[0].toFixed(1) + ',' + c[1].toFixed(1); }).join(' L') + ' L' + coords[coords.length-1][0].toFixed(1) + ',' + base + ' Z';
  var dots = points.length <= 40 ? coords.map(function(c, i){
    return '<circle cx="' + c[0].toFixed(1) + '" cy="' + c[1].toFixed(1) + '" r="3" fill="' + color + '" stroke="#0a0d13" stroke-width="1.2"><title>' + esc(fmtDay(points[i].label) + ': ' + fmt(c[2])) + '</title></circle>';
  }).join('') : '';
  return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img">' + f.svg +
    '<path d="' + area + '" fill="' + color + '" opacity="0.14"/>' +
    '<polyline points="' + line + '" fill="none" stroke="' + color + '" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>' +
    dots + xLabels(points, W, padL, padR, H, padB) + '</svg>';
}
function comboChart(series){
  if (!series.length) return emptyHtml('No data in range', 'Errors and token volume will chart here once traces arrive.');
  var W = 640, H = 232, padL = 52, padR = 58, padT = 14, padB = 32;
  var maxErr = niceMax(series.map(function(d){ return d.errorCount; }));
  var maxTok = niceMax(series.map(function(d){ return d.totalTokens; }));
  var f = chartFrame(W, H, padL, padR, padT, padB, maxErr, function(v){ return fmtCompact(Math.round(v)); });
  var right = '';
  for (var i = 0; i <= 4; i++){
    var y = padT + f.ih - (f.ih * i / 4);
    right += '<text x="' + (W - padR + 7) + '" y="' + (y + 3.5).toFixed(1) + '">' + esc(fmtCompact(maxTok * i / 4)) + '</text>';
  }
  var slot = f.iw / series.length;
  var bw = Math.max(3, Math.min(38, slot * 0.55));
  var bars = series.map(function(d, i){
    var v = isNum(d.errorCount) ? d.errorCount : 0;
    var h = Math.max(v > 0 ? 2 : 0, f.ih * v / maxErr);
    var x = padL + slot * i + (slot - bw) / 2;
    return '<rect x="' + x.toFixed(1) + '" y="' + (padT + f.ih - h).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3" fill="#fb7185" opacity="0.88"><title>' + esc(fmtDay(d.date) + ': ' + fmtNum(v) + ' errors') + '</title></rect>';
  }).join('');
  var coords = series.map(function(d, i){
    var v = isNum(d.totalTokens) ? d.totalTokens : 0;
    var x = series.length === 1 ? padL + f.iw / 2 : padL + f.iw * i / (series.length - 1);
    var y = padT + f.ih - f.ih * v / maxTok;
    return [x, y, v];
  });
  var line = coords.map(function(c){ return c[0].toFixed(1) + ',' + c[1].toFixed(1); }).join(' ');
  var dots = series.length <= 40 ? coords.map(function(c, i){
    return '<circle cx="' + c[0].toFixed(1) + '" cy="' + c[1].toFixed(1) + '" r="3" fill="#2dd4bf" stroke="#0a0d13" stroke-width="1.2"><title>' + esc(fmtDay(series[i].date) + ': ' + fmtNum(c[2]) + ' tokens') + '</title></circle>';
  }).join('') : '';
  var labels = xLabels(series.map(function(d){ return { label: d.date }; }), W, padL, padR, H, padB);
  return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img">' + f.svg + right + bars +
    '<polyline points="' + line + '" fill="none" stroke="#2dd4bf" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>' +
    dots + labels + '</svg>';
}

/* ================= state + routing ================= */
var state = {
  view: 'overview',
  traceId: null,
  overviewRange: 'all',
  overviewGroupBy: 'model',
  traceFilters: { q:'', model:'', status:'', tag:'', minCostUsd:'', maxCostUsd:'', minLatencyMs:'', maxLatencyMs:'', from:'', to:'' },
  traceOffset: 0,
  traceLimit: 25,
  promptName: null,
  promptVersion: null,
  evalRuns: []
};
var TITLES = {
  overview: ['Overview', 'Cost, latency, errors and tokens across your LLM traffic.'],
  traces: ['Traces', 'Search and inspect every request, span by span.'],
  trace: ['Trace detail', 'Waterfall, tokens, cost and payloads for one trace.'],
  prompts: ['Prompts', 'Versioned prompt templates with side-by-side diffs.'],
  evals: ['Evals', 'Datasets, evaluation runs and regression comparisons.']
};
function navigate(view, arg){
  var hash = view === 'trace' ? '#trace/' + encodeURIComponent(arg) : '#' + view;
  if (window.location.hash === hash) render();
  else window.location.hash = hash;
}
function parseHash(){
  var h = window.location.hash.replace(/^#/, '');
  if (h.indexOf('trace/') === 0){
    state.view = 'trace';
    state.traceId = decodeURIComponent(h.slice(6));
  } else if (['overview','traces','prompts','evals'].indexOf(h) >= 0){
    state.view = h;
    state.traceId = null;
  } else {
    state.view = 'overview';
    state.traceId = null;
  }
}
function render(){
  parseHash();
  var t = TITLES[state.view] || TITLES.overview;
  $('#pageTitle').textContent = t[0];
  $('#pageSub').textContent = t[1];
  $all('#nav .nav-item').forEach(function(b){
    var active = b.getAttribute('data-view') === state.view ||
      (state.view === 'trace' && b.getAttribute('data-view') === 'traces');
    b.classList.toggle('active', active);
  });
  updateKeyBtn();
  if (state.view === 'overview') renderOverview();
  else if (state.view === 'traces') renderTraces();
  else if (state.view === 'trace') renderTraceDetail(state.traceId);
  else if (state.view === 'prompts') renderPrompts();
  else if (state.view === 'evals') renderEvals();
  window.scrollTo(0, 0);
}

/* ================= overview ================= */
function rangeParams(range){
  if (range === 'all') return {};
  var ms = { '24h': 864e5, '7d': 7 * 864e5, '30d': 30 * 864e5, '90d': 90 * 864e5 }[range];
  if (!ms) return {};
  return { from: new Date(Date.now() - ms).toISOString(), to: new Date().toISOString() };
}
function kpi(label, value, sub, cls){
  return '<div class="kpi ' + (cls || '') + '"><div class="kpi-label">' + esc(label) + '</div>' +
    '<div class="kpi-value">' + esc(value) + '</div><div class="kpi-sub">' + esc(sub) + '</div></div>';
}
function renderOverview(){
  var app = $('#app');
  app.innerHTML =
    '<div class="panel"><div class="toolbar">' +
      '<div class="field"><label for="ovRange">Range</label><select class="input med" id="ovRange">' +
        [['all','All time'],['24h','Last 24 hours'],['7d','Last 7 days'],['30d','Last 30 days'],['90d','Last 90 days']]
          .map(function(o){ return '<option value="' + o[0] + '"' + (state.overviewRange === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="field"><label for="ovGroup">Breakdown by</label><select class="input med" id="ovGroup">' +
        [['model','Model'],['tag','Tag'],['day','Day']]
          .map(function(o){ return '<option value="' + o[0] + '"' + (state.overviewGroupBy === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
      '</select></div>' +
      '<button class="btn primary" id="ovApply" type="button">Apply</button>' +
    '</div></div><div id="ovContent">' + loadingHtml('Loading analytics…') + '</div>';
  $('#ovApply').addEventListener('click', function(){
    state.overviewRange = $('#ovRange').value;
    state.overviewGroupBy = $('#ovGroup').value;
    loadOverview();
  });
  loadOverview();
}
function loadOverview(){
  var box = $('#ovContent');
  if (!box) return;
  box.innerHTML = loadingHtml('Loading analytics…');
  var params = rangeParams(state.overviewRange);
  params.groupBy = state.overviewGroupBy;
  api('/v1/analytics' + qs(params)).then(function(data){
    if (!$('#ovContent')) return;
    var s = data.summary || {};
    var lat = s.latencyMs || {};
    var groups = (data.groups || []).slice().sort(function(a, b){ return (b.costUsd || 0) - (a.costUsd || 0); });
    var series = (data.series || []).slice().sort(function(a, b){ return String(a.date) < String(b.date) ? -1 : 1; });
    var avgCost = s.traceCount ? (s.costUsd || 0) / s.traceCount : null;
    var html = '<div class="kpis">' +
      kpi('Traces', fmtNum(s.traceCount), fmtNum(s.spanCount) + ' spans', '') +
      kpi('Error rate', fmtRate(s.errorRate), fmtNum(s.errorCount) + ' errors', (s.errorRate || 0) > 0.05 ? 'red' : 'green') +
      kpi('Total tokens', fmtCompact(s.totalTokens), fmtCompact(s.promptTokens) + ' prompt · ' + fmtCompact(s.completionTokens) + ' completion', 'teal') +
      kpi('Total cost', fmtCost(s.costUsd), avgCost === null ? 'no traces yet' : fmtCost(avgCost) + ' avg / trace', 'amber') +
      kpi('Latency p50', fmtMs(lat.p50), 'mean ' + fmtMs(lat.mean), 'blue') +
      kpi('Latency p95', fmtMs(lat.p95), 'p99 ' + fmtMs(lat.p99) + ' · max ' + fmtMs(lat.max), 'blue') +
    '</div>';
    if (!s.traceCount){
      html += '<div class="panel">' + emptyHtml('No traces yet',
        'Ingest traces through the Vigil SDK or API and this dashboard will light up with cost, latency and error analytics.') + '</div>';
      box.innerHTML = html;
      return;
    }
    html += '<div class="grid cols-2 section-gap">' +
      '<div class="panel"><div class="panel-head"><div><h2 class="panel-title">Daily cost</h2><p class="panel-sub">USD spent per day</p></div>' +
        '<span class="badge warn">' + esc(fmtCost(s.costUsd)) + ' total</span></div>' +
        barChart(series.map(function(d){ return { label: d.date, value: d.costUsd }; }), '#f5b453', function(v){ return fmtCost(v); }) + '</div>' +
      '<div class="panel"><div class="panel-head"><div><h2 class="panel-title">p95 latency</h2><p class="panel-sub">95th percentile trace latency per day</p></div>' +
        '<span class="badge violet">' + esc(fmtMs(lat.p95)) + ' overall</span></div>' +
        lineChart(series.map(function(d){ return { label: d.date, value: d.p95LatencyMs }; }), '#7c6cff', function(v){ return fmtMs(v); }) + '</div>' +
    '</div>';
    html += '<div class="panel"><div class="panel-head"><div><h2 class="panel-title">Errors &amp; tokens</h2>' +
      '<p class="panel-sub">Error count (bars, left axis) against token volume (line, right axis)</p></div>' +
      '<div class="legend"><span><span class="swatch" style="background:#fb7185"></span>Errors</span>' +
      '<span><span class="swatch" style="background:#2dd4bf"></span>Tokens</span></div></div>' +
      comboChart(series) + '</div>';
    var maxGroupCost = groups.reduce(function(m, g){ return Math.max(m, g.costUsd || 0); }, 0);
    var groupLabel = state.overviewGroupBy === 'model' ? 'Model' : state.overviewGroupBy === 'tag' ? 'Tag' : 'Day';
    html += '<div class="panel"><div class="panel-head"><div><h2 class="panel-title">Breakdown by ' + esc(groupLabel.toLowerCase()) + '</h2>' +
      '<p class="panel-sub">Sorted by cost, highest first</p></div></div>';
    if (!groups.length){
      html += emptyHtml('No breakdown available', 'No grouped data was returned for this range.');
    } else {
      html += '<div class="table-wrap"><table><thead><tr><th>' + esc(groupLabel) + '</th><th class="num">Traces</th><th class="num">Errors</th>' +
        '<th class="num">Error rate</th><th class="num">Tokens</th><th class="num">Cost</th><th>Cost share</th><th class="num">p95 latency</th></tr></thead><tbody>' +
        groups.map(function(g){
          var share = maxGroupCost > 0 ? Math.round(100 * (g.costUsd || 0) / maxGroupCost) : 0;
          var gl = g.latencyMs || {};
          return '<tr><td class="strong">' + esc(g.key === null || g.key === undefined || g.key === '' ? '(none)' : g.key) + '</td>' +
            '<td class="num">' + fmtNum(g.traceCount) + '</td><td class="num">' + fmtNum(g.errorCount) + '</td>' +
            '<td class="num">' + fmtRate(g.errorRate) + '</td><td class="num">' + fmtCompact(g.totalTokens) + '</td>' +
            '<td class="num strong">' + fmtCost(g.costUsd) + '</td>' +
            '<td><div class="sharebar" title="' + share + '% of top group"><div style="width:' + share + '%"></div></div></td>' +
            '<td class="num">' + fmtMs(gl.p95) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '</div>';
    box.innerHTML = html;
  }).catch(function(err){
    if (!$('#ovContent')) return;
    box.innerHTML = errorHtml(err);
    bindRetry(box, loadOverview);
  });
}

/* ================= traces list ================= */
function traceFilterField(id, label, value, placeholder, type, cls){
  return '<div class="field"><label for="' + id + '">' + esc(label) + '</label>' +
    '<input class="input ' + (cls || 'med') + '" id="' + id + '" type="' + (type || 'text') + '" value="' + esc(value) + '" placeholder="' + esc(placeholder || '') + '"></div>';
}
function renderTraces(){
  var f = state.traceFilters;
  $('#app').innerHTML =
    '<div class="panel"><form id="traceForm"><div class="toolbar">' +
      traceFilterField('fQ', 'Search', f.q, 'Name, input, output…', 'search', 'wide') +
      traceFilterField('fModel', 'Model', f.model, 'e.g. gpt-4o', 'text', 'med') +
      '<div class="field"><label for="fStatus">Status</label><input class="input med" id="fStatus" list="statusList" value="' + esc(f.status) + '" placeholder="Any status">' +
        '<datalist id="statusList"><option value="ok"></option><option value="error"></option></datalist></div>' +
      traceFilterField('fTag', 'Tag', f.tag, 'e.g. production', 'text', 'med') +
      traceFilterField('fMinCost', 'Min cost $', f.minCostUsd, '0.00', 'number', 'narrow') +
      traceFilterField('fMaxCost', 'Max cost $', f.maxCostUsd, 'Any', 'number', 'narrow') +
      traceFilterField('fMinLat', 'Min latency ms', f.minLatencyMs, 'Any', 'number', 'narrow') +
      traceFilterField('fMaxLat', 'Max latency ms', f.maxLatencyMs, 'Any', 'number', 'narrow') +
      '<div class="field"><label for="fFrom">From</label><input class="input med" id="fFrom" type="date" value="' + esc(f.from) + '"></div>' +
      '<div class="field"><label for="fTo">To</label><input class="input med" id="fTo" type="date" value="' + esc(f.to) + '"></div>' +
      '<button class="btn primary" type="submit">Search</button>' +
      '<button class="btn ghost" type="button" id="fClear">Clear</button>' +
    '</div></form></div><div id="traceContent">' + loadingHtml('Loading traces…') + '</div>';
  $('#traceForm').addEventListener('submit', function(ev){
    ev.preventDefault();
    state.traceFilters = {
      q: $('#fQ').value.trim(), model: $('#fModel').value.trim(), status: $('#fStatus').value.trim(),
      tag: $('#fTag').value.trim(), minCostUsd: $('#fMinCost').value, maxCostUsd: $('#fMaxCost').value,
      minLatencyMs: $('#fMinLat').value, maxLatencyMs: $('#fMaxLat').value,
      from: $('#fFrom').value, to: $('#fTo').value
    };
    state.traceOffset = 0;
    loadTraces();
  });
  $('#fClear').addEventListener('click', function(){
    state.traceFilters = { q:'', model:'', status:'', tag:'', minCostUsd:'', maxCostUsd:'', minLatencyMs:'', maxLatencyMs:'', from:'', to:'' };
    state.traceOffset = 0;
    renderTraces();
  });
  loadTraces();
}
function loadTraces(){
  var box = $('#traceContent');
  if (!box) return;
  box.innerHTML = loadingHtml('Loading traces…');
  var f = state.traceFilters;
  var params = {
    q: f.q, model: f.model, status: f.status, tag: f.tag,
    minCostUsd: f.minCostUsd, maxCostUsd: f.maxCostUsd,
    minLatencyMs: f.minLatencyMs, maxLatencyMs: f.maxLatencyMs,
    from: f.from ? new Date(f.from + 'T00:00:00').toISOString() : '',
    to: f.to ? new Date(f.to + 'T23:59:59.999').toISOString() : '',
    limit: state.traceLimit, offset: state.traceOffset
  };
  api('/v1/traces' + qs(params)).then(function(data){
    if (!$('#traceContent')) return;
    var items = data.items || [];
    var total = isNum(data.total) ? data.total : items.length;
    if (!items.length){
      box.innerHTML = '<div class="panel">' + emptyHtml('No traces match',
        'Try widening the filters, or ingest traces through the Vigil SDK or API to see them here.') + '</div>';
      return;
    }
    var from = state.traceOffset + 1;
    var to = state.traceOffset + items.length;
    var html = '<div class="panel"><div class="panel-head"><div><h2 class="panel-title">Traces</h2>' +
      '<p class="panel-sub">Showing ' + from + '–' + to + ' of ' + fmtNum(total) + ' · click a row to inspect its spans</p></div></div>' +
      '<div class="table-wrap"><table><thead><tr><th>Name</th><th>Status</th><th>Started</th><th>Models</th><th>Tags</th>' +
      '<th class="num">Spans</th><th class="num">Tokens</th><th class="num">Cost</th><th class="num">Duration</th></tr></thead><tbody>' +
      items.map(function(t){
        var prompt = t.promptName ? ' <span class="muted small">' + esc(t.promptName) + (t.promptVersion ? ' v' + esc(t.promptVersion) : '') + '</span>' : '';
        return '<tr class="clickable" data-trace-id="' + esc(t.id) + '" tabindex="0">' +
          '<td><div class="strong truncate" title="' + esc(t.name || t.id) + '">' + esc(t.name || '(unnamed trace)') + prompt + '</div>' +
          '<div class="mono faint small truncate" title="' + esc(t.id) + '">' + esc(truncate(t.id, 28)) + '</div></td>' +
          '<td>' + statusBadge(t.status) + '</td>' +
          '<td class="muted" style="white-space:nowrap">' + esc(fmtDate(t.startedAt)) + '</td>' +
          '<td>' + chips(t.models) + '</td><td>' + chips(t.tags) + '</td>' +
          '<td class="num">' + fmtNum(t.spanCount) + '</td>' +
          '<td class="num">' + fmtCompact(t.totalTokens) + '</td>' +
          '<td class="num strong">' + fmtCost(t.costUsd) + '</td>' +
          '<td class="num">' + fmtMs(t.durationMs) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<div class="pager"><span>Page ' + (Math.floor(state.traceOffset / state.traceLimit) + 1) + ' · ' + fmtNum(total) + ' traces total</span>' +
      '<span class="btns"><button class="btn small" id="pgPrev" type="button"' + (state.traceOffset === 0 ? ' disabled' : '') + '>Previous</button>' +
      '<button class="btn small" id="pgNext" type="button"' + (to >= total ? ' disabled' : '') + '>Next</button></span></div></div>';
    box.innerHTML = html;
    $all('[data-trace-id]', box).forEach(function(row){
      function open(){ navigate('trace', row.getAttribute('data-trace-id')); }
      row.addEventListener('click', open);
      row.addEventListener('keydown', function(ev){ if (ev.key === 'Enter') open(); });
    });
    var prev = $('#pgPrev'), next = $('#pgNext');
    if (prev) prev.addEventListener('click', function(){ state.traceOffset = Math.max(0, state.traceOffset - state.traceLimit); loadTraces(); });
    if (next) next.addEventListener('click', function(){ state.traceOffset += state.traceLimit; loadTraces(); });
  }).catch(function(err){
    if (!$('#traceContent')) return;
    box.innerHTML = errorHtml(err);
    bindRetry(box, loadTraces);
  });
}

/* ================= trace detail ================= */
function spanColor(span){
  var low = String(span.status || '').toLowerCase();
  if (/(error|fail|timeout|cancel)/.test(low) || span.error) return '#fb7185';
  var t = String(span.type || '').toLowerCase();
  if (t.indexOf('llm') >= 0 || t.indexOf('generation') >= 0 || t.indexOf('chat') >= 0) return '#7c6cff';
  if (t.indexOf('tool') >= 0 || t.indexOf('function') >= 0) return '#2dd4bf';
  if (t.indexOf('retriev') >= 0 || t.indexOf('embed') >= 0) return '#f5b453';
  if (t.indexOf('agent') >= 0 || t.indexOf('chain') >= 0) return '#60a5fa';
  return '#94a0b8';
}
function orderSpans(spans){
  var byId = {};
  spans.forEach(function(s){ byId[s.id] = s; });
  var children = {};
  var roots = [];
  spans.forEach(function(s){
    if (s.parentSpanId && byId[s.parentSpanId] && s.parentSpanId !== s.id){
      (children[s.parentSpanId] = children[s.parentSpanId] || []).push(s);
    } else roots.push(s);
  });
  function byStart(a, b){
    var ta = a.startedAt ? new Date(a.startedAt).getTime() : 0;
    var tb = b.startedAt ? new Date(b.startedAt).getTime() : 0;
    return ta - tb;
  }
  roots.sort(byStart);
  Object.keys(children).forEach(function(k){ children[k].sort(byStart); });
  var out = [], seen = {};
  function walk(span, depth){
    if (seen[span.id]) return;
    seen[span.id] = true;
    out.push({ span: span, depth: depth });
    (children[span.id] || []).forEach(function(c){ walk(c, depth + 1); });
  }
  roots.forEach(function(r){ walk(r, 0); });
  spans.slice().sort(byStart).forEach(function(s){ if (!seen[s.id]) walk(s, 0); });
  return out;
}
function renderTraceDetail(id){
  var app = $('#app');
  app.innerHTML = '<button class="backlink" id="backTraces" type="button">&larr; Back to traces</button><div id="tdContent">' +
    loadingHtml('Loading trace…') + '</div>';
  $('#backTraces').addEventListener('click', function(){ navigate('traces'); });
  if (!id){
    $('#tdContent').innerHTML = errorHtml(new Error('No trace id in the URL.'));
    return;
  }
  api('/v1/traces/' + encodeURIComponent(id)).then(function(trace){
    var box = $('#tdContent');
    if (!box) return;
    var spans = trace.spans || [];
    var ordered = orderSpans(spans);
    var starts = spans.map(function(s){ return s.startedAt ? new Date(s.startedAt).getTime() : NaN; }).filter(isNum);
    var ends = spans.map(function(s){ return s.endedAt ? new Date(s.endedAt).getTime() : NaN; }).filter(isNum);
    var t0 = trace.startedAt ? new Date(trace.startedAt).getTime() : (starts.length ? Math.min.apply(null, starts) : 0);
    var t1 = trace.endedAt ? new Date(trace.endedAt).getTime() : (ends.length ? Math.max.apply(null, ends) : t0);
    if (starts.length) t0 = Math.min(t0, Math.min.apply(null, starts));
    if (ends.length) t1 = Math.max(t1, Math.max.apply(null, ends));
    var spanMs = Math.max(1, t1 - t0);
    var prompt = trace.promptName ? trace.promptName + (trace.promptVersion ? ' v' + trace.promptVersion : '') : '—';
    var html = '<div class="panel"><div class="panel-head"><div>' +
      '<h2 class="panel-title" style="font-size:19px">' + esc(trace.name || '(unnamed trace)') + '</h2>' +
      '<p class="panel-sub mono">' + esc(trace.id) + '</p></div>' + statusBadge(trace.status) + '</div>' +
      '<div class="kv">' +
        '<div><span>Started</span><strong>' + esc(fmtDate(trace.startedAt)) + '</strong></div>' +
        '<div><span>Duration</span><strong>' + esc(fmtMs(trace.durationMs)) + '</strong></div>' +
        '<div><span>Spans</span><strong>' + esc(fmtNum(trace.spanCount !== undefined ? trace.spanCount : spans.length)) + '</strong></div>' +
        '<div><span>Tokens</span><strong>' + esc(fmtNum(trace.totalTokens)) + '</strong></div>' +
        '<div><span>Prompt / completion</span><strong>' + esc(fmtCompact(trace.promptTokens) + ' / ' + fmtCompact(trace.completionTokens)) + '</strong></div>' +
        '<div><span>Cost</span><strong>' + esc(fmtCost(trace.costUsd)) + '</strong></div>' +
        '<div><span>Models</span><strong>' + esc((trace.models || []).join(', ') || '—') + '</strong></div>' +
        '<div><span>Prompt</span><strong>' + esc(prompt) + '</strong></div>' +
        '<div><span>Tags</span><strong>' + chips(trace.tags) + '</strong></div>' +
      '</div>' +
      '<div class="inspector-grid">' +
        '<div><h4 class="mini">Trace input</h4><pre class="json" id="traceInput"></pre></div>' +
        '<div><h4 class="mini">Trace output</h4><pre class="json" id="traceOutput"></pre></div>' +
      '</div></div>';
    html += '<div class="panel"><div class="panel-head"><div><h2 class="panel-title">Span waterfall</h2>' +
      '<p class="panel-sub">Indentation shows the span tree; bars are positioned on the trace timeline. Click a span to inspect it.</p></div>' +
      '<span class="badge">' + esc(fmtNum(spans.length)) + ' spans</span></div>';
    if (!ordered.length){
      html += emptyHtml('No spans recorded', 'This trace has no spans, so there is no waterfall to draw.');
    } else {
      html += '<div class="wf-scroll"><div class="wf-inner">' +
        '<div class="wf-head"><div>Span</div><div>Timeline</div><div class="num">Latency</div><div class="num">Tokens (p / c)</div><div class="num">Cost</div><div class="num">Status</div></div>' +
        ordered.map(function(item, idx){
          var s = item.span;
          var sStart = s.startedAt ? new Date(s.startedAt).getTime() : t0;
          var sEnd = s.endedAt ? new Date(s.endedAt).getTime() : sStart + (s.latencyMs || 0);
          if (!isNum(sStart)) sStart = t0;
          if (!isNum(sEnd) || sEnd < sStart) sEnd = sStart;
          var left = Math.max(0, Math.min(99.5, 100 * (sStart - t0) / spanMs));
          var width = Math.max(0.6, Math.min(100 - left, 100 * (sEnd - sStart) / spanMs));
          var model = s.model ? ' <span class="muted small">' + esc(s.model) + '</span>' : '';
          return '<div class="wf-row" data-span-idx="' + idx + '" tabindex="0" role="button" aria-label="Inspect span ' + esc(s.name || s.id) + '">' +
            '<div class="wf-name" style="padding-left:' + (item.depth * 20) + 'px">' +
              (item.depth ? '<span class="faint" aria-hidden="true">└</span>' : '') +
              '<span class="nm" title="' + esc(s.name || s.id) + '">' + esc(s.name || '(unnamed span)') + '</span>' + typeBadge(s.type) + model + '</div>' +
            '<div class="wf-track"><div class="wf-bar" style="left:' + left.toFixed(2) + '%;width:' + width.toFixed(2) + '%;background:' + spanColor(s) + '" title="' + esc(fmtMs(s.latencyMs)) + '"></div></div>' +
            '<div class="wf-cell">' + fmtMs(s.latencyMs) + '</div>' +
            '<div class="wf-cell">' + fmtCompact(s.totalTokens) + ' <span class="faint">(' + fmtCompact(s.promptTokens) + ' / ' + fmtCompact(s.completionTokens) + ')</span></div>' +
            '<div class="wf-cell">' + fmtCost(s.costUsd) + '</div>' +
            '<div class="wf-cell">' + statusBadge(s.status) + '</div></div>';
        }).join('') + '</div></div>';
    }
    html += '</div><div id="spanInspector"></div>';
    box.innerHTML = html;
    $('#traceInput').textContent = prettyJson(trace.input);
    $('#traceOutput').textContent = prettyJson(trace.output);
    function inspect(idx){
      var item = ordered[idx];
      if (!item) return;
      $all('.wf-row', box).forEach(function(r){
        r.classList.toggle('selected', Number(r.getAttribute('data-span-idx')) === idx);
      });
      var s = item.span;
      var promptLine = s.promptName ? s.promptName + (s.promptVersion ? ' v' + s.promptVersion : '') : '—';
      var errHtml = s.error ? '<div class="full"><h4 class="mini" style="color:var(--red)">Error</h4><pre class="json" id="spanError"></pre></div>' : '';
      $('#spanInspector').innerHTML = '<div class="panel"><div class="panel-head"><div>' +
        '<h2 class="panel-title">Span: ' + esc(s.name || '(unnamed span)') + '</h2>' +
        '<p class="panel-sub mono">' + esc(s.id) + (s.parentSpanId ? ' · parent ' + esc(s.parentSpanId) : ' · root span') + '</p></div>' +
        '<span>' + typeBadge(s.type) + ' ' + statusBadge(s.status) + '</span></div>' +
        '<div class="kv">' +
          '<div><span>Model</span><strong>' + esc(s.model || '—') + '</strong></div>' +
          '<div><span>Provider</span><strong>' + esc(s.provider || '—') + '</strong></div>' +
          '<div><span>Latency</span><strong>' + esc(fmtMs(s.latencyMs)) + '</strong></div>' +
          '<div><span>Tokens</span><strong>' + esc(fmtNum(s.totalTokens) + ' (' + fmtCompact(s.promptTokens) + ' / ' + fmtCompact(s.completionTokens) + ')') + '</strong></div>' +
          '<div><span>Cost</span><strong>' + esc(fmtCost(s.costUsd)) + '</strong></div>' +
          '<div><span>Started</span><strong>' + esc(fmtDate(s.startedAt)) + '</strong></div>' +
          '<div><span>Ended</span><strong>' + esc(fmtDate(s.endedAt)) + '</strong></div>' +
          '<div><span>Prompt</span><strong>' + esc(promptLine) + '</strong></div>' +
          '<div><span>Tags</span><strong>' + chips(s.tags) + '</strong></div>' +
        '</div><div class="inspector-grid">' + errHtml +
          '<div><h4 class="mini">Input</h4><pre class="json" id="spanInput"></pre></div>' +
          '<div><h4 class="mini">Output</h4><pre class="json" id="spanOutput"></pre></div>' +
          '<div class="full"><h4 class="mini">Metadata</h4><pre class="json" id="spanMeta"></pre></div>' +
        '</div></div>';
      if (s.error) $('#spanError').textContent = prettyJson(s.error);
      $('#spanInput').textContent = prettyJson(s.input);
      $('#spanOutput').textContent = prettyJson(s.output);
      $('#spanMeta').textContent = prettyJson(s.metadata);
    }
    $all('.wf-row', box).forEach(function(row){
      var idx = Number(row.getAttribute('data-span-idx'));
      row.addEventListener('click', function(){ inspect(idx); });
      row.addEventListener('keydown', function(ev){ if (ev.key === 'Enter') inspect(idx); });
    });
    if (ordered.length) inspect(0);
  }).catch(function(err){
    var box = $('#tdContent');
    if (!box) return;
    box.innerHTML = errorHtml(err);
    bindRetry(box, function(){ renderTraceDetail(id); });
  });
}

/* ================= prompts ================= */
function renderPrompts(){
  $('#app').innerHTML = '<div class="split"><div class="panel"><div class="panel-head"><div>' +
    '<h2 class="panel-title">Prompt library</h2><p class="panel-sub">Versioned templates</p></div></div>' +
    '<div id="promptList">' + loadingHtml('Loading prompts…') + '</div></div>' +
    '<div id="promptDetail"><div class="panel">' + emptyHtml('Select a prompt', 'Choose a prompt on the left to view its versions, template and diffs.') + '</div></div></div>';
  api('/v1/prompts').then(function(data){
    var box = $('#promptList');
    if (!box) return;
    var items = data.items || [];
    if (!items.length){
      box.innerHTML = emptyHtml('No prompts yet', 'Create a prompt through the API or SDK and its versions will appear here.');
      return;
    }
    box.innerHTML = items.map(function(p){
      var count = Array.isArray(p.versions) ? p.versions.length : p.versions;
      return '<button type="button" class="list-item' + (state.promptName === p.name ? ' active' : '') + '" data-prompt="' + esc(p.name) + '">' +
        '<div class="strong">' + esc(p.name) + '</div>' +
        '<div class="muted small">latest v' + esc(p.latestVersion) + ' · ' + esc(fmtNum(count)) + ' version' + (count === 1 ? '' : 's') +
        (p.updatedAt ? ' · updated ' + esc(fmtDate(p.updatedAt)) : '') + '</div></button>';
    }).join('');
    $all('[data-prompt]', box).forEach(function(b){
      b.addEventListener('click', function(){ selectPrompt(b.getAttribute('data-prompt')); });
    });
    var initial = state.promptName && items.some(function(p){ return p.name === state.promptName; })
      ? state.promptName : items[0].name;
    selectPrompt(initial);
  }).catch(function(err){
    var box = $('#promptList');
    if (!box) return;
    box.innerHTML = errorHtml(err);
    bindRetry(box, renderPrompts);
  });
}
function selectPrompt(name){
  state.promptName = name;
  $all('[data-prompt]').forEach(function(b){
    b.classList.toggle('active', b.getAttribute('data-prompt') === name);
  });
  var box = $('#promptDetail');
  if (!box) return;
  box.innerHTML = loadingHtml('Loading prompt…');
  api('/v1/prompts/' + encodeURIComponent(name)).then(function(data){
    if (!$('#promptDetail') || state.promptName !== name) return;
    var versions = (data.versions || []).slice().sort(function(a, b){ return (a.version || 0) - (b.version || 0); });
    if (!versions.length){
      box.innerHTML = '<div class="panel">' + emptyHtml('No versions', 'This prompt has no saved versions yet.') + '</div>';
      return;
    }
    var latest = versions[versions.length - 1];
    var selected = versions.filter(function(v){ return v.version === state.promptVersion; })[0] || latest;
    state.promptVersion = selected.version;
    var diffFrom = versions.length > 1 ? versions[versions.length - 2].version : versions[0].version;
    var diffTo = latest.version;
    function versionOptions(sel){
      return versions.map(function(v){
        return '<option value="' + esc(v.version) + '"' + (v.version === sel ? ' selected' : '') + '>v' + esc(v.version) + '</option>';
      }).join('');
    }
    box.innerHTML = '<div class="panel"><div class="panel-head"><div><h2 class="panel-title" style="font-size:18px">' + esc(data.name || name) + '</h2>' +
      '<p class="panel-sub">' + esc(fmtNum(versions.length)) + ' version' + (versions.length === 1 ? '' : 's') + ' · latest v' + esc(latest.version) + '</p></div>' +
      '<span class="badge violet">v' + esc(selected.version) + '</span></div>' +
      '<h4 class="mini">Versions</h4><div class="pill-row" id="versionPills">' +
        versions.map(function(v){
          return '<button type="button" class="pill' + (v.version === selected.version ? ' active' : '') + '" data-version="' + esc(v.version) + '">v' + esc(v.version) + '</button>';
        }).join('') + '</div>' +
      '<div id="versionBody" style="margin-top:16px"></div></div>' +
      '<div class="panel"><div class="panel-head"><div><h2 class="panel-title">Compare versions</h2>' +
      '<p class="panel-sub">Line diff between two saved versions</p></div></div>' +
      '<div class="toolbar"><div class="field"><label for="diffFrom">From</label><select class="input narrow" id="diffFrom">' + versionOptions(diffFrom) + '</select></div>' +
      '<div class="field"><label for="diffTo">To</label><select class="input narrow" id="diffTo">' + versionOptions(diffTo) + '</select></div>' +
      '<button class="btn primary" id="diffBtn" type="button">Show diff</button></div>' +
      '<div id="diffBody" style="margin-top:16px">' +
      (versions.length > 1 ? '' : emptyHtml('Only one version', 'Save another version of this prompt to diff against.')) + '</div></div>';
    function showVersion(v){
      state.promptVersion = v.version;
      $all('#versionPills .pill').forEach(function(p){
        p.classList.toggle('active', Number(p.getAttribute('data-version')) === v.version);
      });
      var vars = Array.isArray(v.variables) ? v.variables
        : (v.variables && typeof v.variables === 'object' ? Object.keys(v.variables) : []);
      $('#versionBody').innerHTML =
        '<div class="kv"><div><span>Version</span><strong>v' + esc(v.version) + '</strong></div>' +
        '<div><span>Created</span><strong>' + esc(fmtDate(v.createdAt)) + '</strong></div>' +
        '<div><span>Variables</span><strong>' + chips(vars) + '</strong></div></div>' +
        '<h4 class="mini">Template</h4><pre class="json" id="templateBody"></pre>' +
        '<h4 class="mini" style="margin-top:16px">Metadata</h4><pre class="json" id="promptMeta"></pre>';
      $('#templateBody').textContent = v.template === null || v.template === undefined ? '—' : String(v.template);
      $('#promptMeta').textContent = prettyJson(v.metadata);
    }
    $all('#versionPills .pill').forEach(function(p){
      p.addEventListener('click', function(){
        var v = versions.filter(function(x){ return x.version === Number(p.getAttribute('data-version')); })[0];
        if (v) showVersion(v);
      });
    });
    showVersion(selected);
    function loadDiff(){
      var from = $('#diffFrom').value, to = $('#diffTo').value;
      var body = $('#diffBody');
      body.innerHTML = loadingHtml('Computing diff…');
      api('/v1/prompts/' + encodeURIComponent(name) + '/diff' + qs({ from: from, to: to })).then(function(d){
        if (!$('#diffBody')) return;
        var lines = d.lines || [];
        var head = '<div class="legend" style="margin-bottom:12px">' +
          '<span><span class="swatch" style="background:#34d399"></span>' + esc(fmtNum(d.added)) + ' added</span>' +
          '<span><span class="swatch" style="background:#fb7185"></span>' + esc(fmtNum(d.removed)) + ' removed</span>' +
          '<span><span class="swatch" style="background:#64718c"></span>' + esc(fmtNum(d.unchanged)) + ' unchanged</span>' +
          '<span>v' + esc(d.from) + ' &rarr; v' + esc(d.to) + '</span></div>';
        if (!lines.length){
          body.innerHTML = head + emptyHtml('No differences', 'These two versions are identical.');
          return;
        }
        body.innerHTML = head + '<div class="diff">' + lines.map(function(l){
          var type = ['added','removed','unchanged'].indexOf(l.type) >= 0 ? l.type : 'unchanged';
          var sign = type === 'added' ? '+' : type === 'removed' ? '−' : ' ';
          return '<div class="diff-line ' + type + '"><span class="ln">' + esc(l.leftLine === null || l.leftLine === undefined ? '' : l.leftLine) + '</span>' +
            '<span class="ln">' + esc(l.rightLine === null || l.rightLine === undefined ? '' : l.rightLine) + '</span>' +
            '<span class="sign">' + sign + '</span><span>' + esc(l.text) + '</span></div>';
        }).join('') + '</div>';
      }).catch(function(err){
        if (!$('#diffBody')) return;
        body.innerHTML = errorHtml(err);
        bindRetry(body, loadDiff);
      });
    }
    $('#diffBtn').addEventListener('click', loadDiff);
    if (versions.length > 1) loadDiff();
  }).catch(function(err){
    if (!$('#promptDetail')) return;
    box.innerHTML = errorHtml(err);
    bindRetry(box, function(){ selectPrompt(name); });
  });
}

/* ================= evals ================= */
function runLabel(r){
  var bits = [r.name || r.id];
  if (r.model) bits.push(r.model);
  if (r.promptName) bits.push(r.promptName + (r.promptVersion ? ' v' + r.promptVersion : ''));
  bits.push(fmtRate(r.passRate) + ' pass');
  return bits.join(' · ');
}
function renderEvals(){
  $('#app').innerHTML = '<div id="evalContent">' + loadingHtml('Loading evals…') + '</div>';
  Promise.all([
    api('/v1/datasets'),
    api('/v1/evals/runs')
  ]).then(function(results){
    var box = $('#evalContent');
    if (!box) return;
    var datasets = results[0].items || [];
    var runs = results[1].items || [];
    state.evalRuns = runs;
    var html = '<div class="panel"><div class="panel-head"><div><h2 class="panel-title">Datasets</h2>' +
      '<p class="panel-sub">Golden case sets used by evaluation runs</p></div>' +
      '<span class="badge teal">' + esc(fmtNum(datasets.length)) + ' datasets</span></div>';
    if (!datasets.length){
      html += emptyHtml('No datasets yet', 'Create a dataset through the API to start running offline evals.');
    } else {
      html += '<div class="table-wrap"><table><thead><tr><th>Name</th><th>Description</th><th class="num">Cases</th><th>Created</th><th>Updated</th></tr></thead><tbody>' +
        datasets.map(function(d){
          return '<tr><td><div class="strong">' + esc(d.name || d.id) + '</div><div class="mono faint small">' + esc(truncate(d.id, 28)) + '</div></td>' +
            '<td class="muted"><div class="truncate" title="' + esc(d.description || '') + '">' + esc(d.description || '—') + '</div></td>' +
            '<td class="num strong">' + fmtNum(d.caseCount) + '</td>' +
            '<td class="muted" style="white-space:nowrap">' + esc(fmtDate(d.createdAt)) + '</td>' +
            '<td class="muted" style="white-space:nowrap">' + esc(fmtDate(d.updatedAt)) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '</div>';
    html += '<div class="panel"><div class="panel-head"><div><h2 class="panel-title">Evaluation runs</h2>' +
      '<p class="panel-sub">Pass rate, mean score, cost and latency per run</p></div>' +
      '<span class="badge violet">' + esc(fmtNum(runs.length)) + ' runs</span></div>';
    if (!runs.length){
      html += emptyHtml('No runs yet', 'Run an eval against a dataset and its results will land here.');
    } else {
      html += '<div class="table-wrap"><table><thead><tr><th>Run</th><th>Dataset</th><th>Prompt</th><th>Model</th><th>Mode</th><th>Status</th>' +
        '<th class="num">Cases</th><th class="num">Pass rate</th><th class="num">Mean score</th><th class="num">Cost</th><th class="num">Latency</th><th>Started</th></tr></thead><tbody>' +
        runs.map(function(r){
          var passCls = isNum(r.passRate) && (r.passRate <= 1 ? r.passRate : r.passRate / 100) >= 0.8 ? 'good'
            : isNum(r.passRate) && (r.passRate <= 1 ? r.passRate : r.passRate / 100) >= 0.5 ? 'warn' : 'bad';
          return '<tr><td><div class="strong truncate" title="' + esc(r.name || r.id) + '">' + esc(r.name || '(unnamed run)') + '</div>' +
            '<div class="mono faint small">' + esc(truncate(r.id, 28)) + '</div></td>' +
            '<td>' + esc(r.datasetName || r.datasetId || '—') + '</td>' +
            '<td>' + esc(r.promptName ? r.promptName + (r.promptVersion ? ' v' + r.promptVersion : '') : '—') + '</td>' +
            '<td>' + chips(r.model ? [r.model] : []) + '</td>' +
            '<td class="muted">' + esc(r.mode || '—') + '</td><td>' + statusBadge(r.status) + '</td>' +
            '<td class="num">' + fmtNum(r.passedCases) + ' / ' + fmtNum(r.totalCases) + '</td>' +
            '<td class="num"><span class="badge ' + passCls + '">' + fmtRate(r.passRate) + '</span></td>' +
            '<td class="num">' + fmtScore(r.meanScore) + '</td>' +
            '<td class="num">' + fmtCost(r.totalCostUsd) + '</td>' +
            '<td class="num">' + fmtMs(r.totalLatencyMs) + '</td>' +
            '<td class="muted" style="white-space:nowrap">' + esc(fmtDate(r.startedAt)) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '</div>';
    html += '<div class="panel"><div class="panel-head"><div><h2 class="panel-title">Compare runs</h2>' +
      '<p class="panel-sub">Pick a baseline and a candidate to check for regressions</p></div></div>';
    if (runs.length < 2){
      html += emptyHtml('Need two runs to compare', 'Once at least two evaluation runs exist, you can diff them here.');
    } else {
      var baselineId = runs[1].id, candidateId = runs[0].id;
      function runOptions(sel){
        return runs.map(function(r){
          return '<option value="' + esc(r.id) + '"' + (r.id === sel ? ' selected' : '') + '>' + esc(runLabel(r)) + '</option>';
        }).join('');
      }
      html += '<div class="toolbar">' +
        '<div class="field"><label for="cmpBaseline">Baseline</label><select class="input wide" id="cmpBaseline">' + runOptions(baselineId) + '</select></div>' +
        '<div class="field"><label for="cmpCandidate">Candidate</label><select class="input wide" id="cmpCandidate">' + runOptions(candidateId) + '</select></div>' +
        '<button class="btn primary" id="cmpBtn" type="button">Compare</button></div>' +
        '<div id="cmpBody" style="margin-top:18px"></div>';
    }
    html += '</div>';
    box.innerHTML = html;
    if (runs.length >= 2){
      $('#cmpBtn').addEventListener('click', loadCompare);
      loadCompare();
    }
  }).catch(function(err){
    var box = $('#evalContent');
    if (!box) return;
    box.innerHTML = errorHtml(err);
    bindRetry(box, renderEvals);
  });
}
function caseItemHtml(item, kind){
  if (item === null || item === undefined) return '';
  if (typeof item !== 'object'){
    return '<li>' + esc(item) + '</li>';
  }
  var label = item.name || item.caseName || item.caseId || item.id || item.input || 'case';
  var bits = [];
  var base = item.baselineScore !== undefined ? item.baselineScore : item.beforeScore;
  var cand = item.candidateScore !== undefined ? item.candidateScore : item.afterScore;
  if (isNum(base) && isNum(cand)) bits.push('score ' + fmtScore(base) + ' → ' + fmtScore(cand));
  else if (isNum(item.score)) bits.push('score ' + fmtScore(item.score));
  if (isNum(item.scoreDelta)) bits.push('Δ ' + (item.scoreDelta > 0 ? '+' : '') + fmtScore(item.scoreDelta));
  if (item.baselinePassed !== undefined || item.candidatePassed !== undefined){
    bits.push((item.baselinePassed ? 'pass' : 'fail') + ' → ' + (item.candidatePassed ? 'pass' : 'fail'));
  }
  var detail = bits.length ? bits.join(' · ') : truncate(prettyJson(item).replace(/\\s+/g, ' '), 160);
  var arrow = kind === 'improved' ? '<span class="delta-up">▲</span> ' : kind === 'regressed' ? '<span class="delta-down">▼</span> ' : '';
  return '<li>' + arrow + '<span class="strong">' + esc(truncate(label, 90)) + '</span>' +
    (detail ? ' <span class="muted small">' + esc(detail) + '</span>' : '') + '</li>';
}
function deltaHtml(value, fmt, invert){
  if (!isNum(value)) return '<span class="delta-flat">—</span>';
  var good = invert ? value < 0 : value > 0;
  var bad = invert ? value > 0 : value < 0;
  var cls = good ? 'delta-up' : bad ? 'delta-down' : 'delta-flat';
  var sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return '<span class="' + cls + '">' + sign + esc(fmt(Math.abs(value))) + '</span>';
}
function loadCompare(){
  var body = $('#cmpBody');
  if (!body) return;
  var baseline = $('#cmpBaseline').value;
  var candidate = $('#cmpCandidate').value;
  if (baseline === candidate){
    body.innerHTML = emptyHtml('Pick two different runs', 'Baseline and candidate are the same run, so there is nothing to compare.');
    return;
  }
  body.innerHTML = loadingHtml('Comparing runs…');
  api('/v1/evals/compare' + qs({ baseline: baseline, candidate: candidate })).then(function(d){
    if (!$('#cmpBody')) return;
    var b = d.baseline || {}, c = d.candidate || {};
    var rateScale = isNum(b.passRate) && b.passRate > 1 ? 1 : 100;
    var improved = d.improved || [], regressed = d.regressed || [], unchanged = d.unchanged || [];
    var regressionBadge = d.regression
      ? '<span class="badge bad" style="font-size:13px;padding:5px 14px">Regression detected</span>'
      : '<span class="badge good" style="font-size:13px;padding:5px 14px">No regression</span>';
    var html = '<div class="panel-head"><div><h3 class="panel-title">' + esc(c.name || 'Candidate') +
      ' <span class="muted">vs</span> ' + esc(b.name || 'Baseline') + '</h3>' +
      '<p class="panel-sub">' + esc(runLabel(b)) + ' &rarr; ' + esc(runLabel(c)) + '</p></div>' + regressionBadge + '</div>';
    html += '<div class="kpis compare-kpis">' +
      '<div class="kpi ' + (d.regression ? 'red' : 'green') + '"><div class="kpi-label">Pass rate</div>' +
        '<div class="kpi-value">' + fmtRate(c.passRate) + '</div><div class="kpi-sub">baseline ' + fmtRate(b.passRate) + ' · ' +
        deltaHtml(isNum(d.passRateDelta) ? d.passRateDelta * rateScale : null, function(v){ return v.toFixed(1) + ' pp'; }, false) + '</div></div>' +
      '<div class="kpi"><div class="kpi-label">Mean score</div>' +
        '<div class="kpi-value">' + fmtScore(c.meanScore) + '</div><div class="kpi-sub">baseline ' + fmtScore(b.meanScore) + ' · ' +
        deltaHtml(d.meanScoreDelta, function(v){ return fmtScore(v); }, false) + '</div></div>' +
      '<div class="kpi amber"><div class="kpi-label">Total cost</div>' +
        '<div class="kpi-value">' + fmtCost(c.totalCostUsd) + '</div><div class="kpi-sub">baseline ' + fmtCost(b.totalCostUsd) + ' · ' +
        deltaHtml(d.costDeltaUsd, function(v){ return fmtCost(v); }, true) + '</div></div>' +
    '</div>';
    html += '<div class="grid cols-2">' +
      '<div><h4 class="mini" style="color:var(--green)">Improved (' + esc(fmtNum(improved.length)) + ')</h4>' +
        (improved.length ? '<ul class="case-list">' + improved.map(function(x){ return caseItemHtml(x, 'improved'); }).join('') + '</ul>'
          : emptyHtml('No improvements', 'No case improved between these runs.')) + '</div>' +
      '<div><h4 class="mini" style="color:var(--red)">Regressed (' + esc(fmtNum(regressed.length)) + ')</h4>' +
        (regressed.length ? '<ul class="case-list">' + regressed.map(function(x){ return caseItemHtml(x, 'regressed'); }).join('') + '</ul>'
          : emptyHtml('No regressions', 'No case got worse between these runs.')) + '</div>' +
    '</div>';
    if (unchanged.length){
      html += '<details style="margin-top:10px"><summary>Unchanged cases (' + esc(fmtNum(unchanged.length)) + ')</summary>' +
        '<ul class="case-list" style="margin-top:10px">' + unchanged.map(function(x){ return caseItemHtml(x, 'unchanged'); }).join('') + '</ul></details>';
    }
    body.innerHTML = html;
  }).catch(function(err){
    if (!$('#cmpBody')) return;
    body.innerHTML = errorHtml(err);
    bindRetry(body, loadCompare);
  });
}

/* ================= init ================= */
$all('#nav .nav-item').forEach(function(b){
  b.addEventListener('click', function(){ navigate(b.getAttribute('data-view')); });
});
$('#refreshBtn').addEventListener('click', render);
$('#apiKeyBtn').addEventListener('click', function(){
  var current = storedKey();
  var entered = window.prompt(
    current ? 'An API key is saved in this browser. Enter a new key, or leave blank to clear it:' : 'Enter your Vigil API key:',
    '');
  if (entered === null) return;
  try {
    if (entered.trim()) window.localStorage.setItem('vigilApiKey', entered.trim());
    else window.localStorage.removeItem('vigilApiKey');
  } catch (e) {}
  authPrompted = false;
  updateKeyBtn();
  render();
});
window.addEventListener('hashchange', render);
render();
</script>
</body>
</html>
`;

// The dashboard page: plain HTML, no build step, no external requests.
export const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Agent Control Center</title>
<style>
  :root { --bg:#f6f6f4; --card:#fff; --ink:#1b1b1a; --muted:#6d6c68; --line:#e4e3df; --ok:#2f7d4f; --warn:#b7791f; --bad:#c0392b; --bar:#d9d8d3; }
  @media (prefers-color-scheme: dark) { :root { --bg:#141414; --card:#1e1e1d; --ink:#ececea; --muted:#9a9993; --line:#2e2e2c; --bar:#363634; } }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font:15px/1.45 -apple-system, system-ui, "Segoe UI", sans-serif; }
  main { max-width: 1100px; margin: 0 auto; padding: 24px 16px 48px; }
  h1 { font-size: 20px; margin: 0 0 4px; } .sub { color: var(--muted); margin: 0 0 20px; font-size: 13px; }
  .grid { display:grid; gap:16px; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); }
  .card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:16px; }
  .card h2 { font-size:16px; margin:0 0 2px; } .meta { color:var(--muted); font-size:12px; margin-bottom:12px; }
  h3 { font-size:12px; text-transform:uppercase; letter-spacing:.04em; color:var(--muted); margin:14px 0 6px; }
  .row { display:flex; justify-content:space-between; gap:8px; font-size:13px; margin:4px 0; }
  .bar { height:6px; background:var(--bar); border-radius:3px; overflow:hidden; margin:2px 0 8px; }
  .bar > i { display:block; height:100%; background:var(--ok); }
  .bar > i.warn { background:var(--warn); } .bar > i.bad { background:var(--bad); }
  ul { list-style:none; margin:0; padding:0; } li { display:flex; justify-content:space-between; gap:8px; font-size:13px; padding:3px 0; border-top:1px solid var(--line); }
  li > span:first-child { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  li > span:last-child { white-space:nowrap; color:var(--muted); }
  .dot { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:6px; background:var(--muted); }
  .dot.working { background:var(--ok); } .stale { color:var(--warn); } .none { color:var(--muted); font-size:13px; }
  code { font-size:12px; }
</style>
</head>
<body>
<main>
  <h1>Agent Control Center</h1>
  <p class="sub" id="sub">Loading…</p>
  <div class="grid" id="grid"></div>
</main>
<script>
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const ago = (t) => { if (!t) return '—'; const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : Math.round(m / 60) + ' h ago'; };
const until = (t) => { if (!t) return ''; const m = Math.round((Date.parse(t) - Date.now()) / 60000); return m <= 0 ? 'reset due' : m < 60 ? 'resets in ' + m + ' min' : m < 2880 ? 'resets in ' + Math.round(m / 60) + ' h' : 'resets in ' + Math.round(m / 1440) + ' d'; };
const num = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n ?? 0);
function bar(label, w) {
  if (!w || w.usedPercent == null) return '';
  const p = w.usedPercent, cls = p >= 90 ? 'bad' : p >= 70 ? 'warn' : '';
  return '<div class="row"><span>' + label + '</span><span>' + (100 - p) + '% left · ' + until(w.resetsAt) + '</span></div><div class="bar"><i class="' + cls + '" style="width:' + p + '%"></i></div>';
}
function card(m) {
  const stale = Date.now() - Date.parse(m.takenAt) > 15 * 60000;
  let h = '<div class="card"><h2>' + esc(m.machine) + '</h2><div class="meta ' + (stale ? 'stale' : '') + '">' + esc(m.platform) + ' · updated ' + ago(m.takenAt) + '</div>';
  h += '<h3>Codex</h3>';
  if (m.codex) {
    h += bar('5-hour window', m.codex.session) + bar('Weekly', m.codex.weekly);
    if (m.codex.plan) h += '<div class="row"><span>Plan</span><span>' + esc(m.codex.plan) + '</span></div>';
    if (Array.isArray(m.codex.resetCredits)) h += '<div class="row"><span>Free resets left</span><span>' + m.codex.resetCredits.length + '</span></div>';
  } else h += '<p class="none">Codex not found or not signed in.</p>';
  h += '<h3>Claude Code (local transcripts)</h3>';
  if (m.claude) {
    const a = m.claude.last5h, w = m.claude.last7d;
    h += '<div class="row"><span>Last 5 h</span><span>' + a.messages + ' msgs · ' + num(a.output) + ' out · ' + num(a.input + a.cacheWrite) + ' in</span></div>';
    h += '<div class="row"><span>Last 7 d</span><span>' + w.messages + ' msgs · ' + num(w.output) + ' out · ' + num(w.input + w.cacheWrite) + ' in</span></div>';
  } else h += '<p class="none">Claude Code not found.</p>';
  h += '<h3>Sessions</h3>';
  const s = m.sessions ?? [];
  h += s.length ? '<ul>' + s.map((x) => '<li><span><span class="dot ' + esc(x.state) + '"></span>' + esc(x.agent) + ' · ' + esc(x.folder ?? '?') + '</span><span>' + esc(x.state) + ' · ' + ago(x.updatedAt) + '</span></li>').join('') + '</ul>' : '<p class="none">No sessions right now.</p>';
  return h + '</div>';
}
async function load() {
  try {
    const r = await fetch('/api/machines', { cache: 'no-store' });
    const { machines } = await r.json();
    document.getElementById('grid').innerHTML = machines.map(card).join('');
    document.getElementById('sub').textContent = machines.length + (machines.length === 1 ? ' machine' : ' machines') + ' · refreshed ' + new Date().toLocaleTimeString();
  } catch (e) { document.getElementById('sub').textContent = 'Could not reach the local server.'; }
}
load(); setInterval(load, 30000);
</script>
</body>
</html>`;

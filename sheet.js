/* BPF Sheet: the Lead Hub CRM's own spreadsheet, built from scratch (Tue 10 Nov 2026).
   Kyle: "We're absolutely going to want a lot of spreadsheet functionality ... Build it all."
   One grid used everywhere in the CRM (upload check, All leads, Do not contact, Lists).

   Sheet.create(hostEl, cfg) -> api
   cfg = {
     id,                      // name for saved views and remembered layout
     columns: [{ key, label, type, options, width, editable, get, text, html, cls, pill, wrap, long, validate, hint }],
        type: text | long | number | money | date | datetime | select | multi | tags | check | url | email
        tags (v7.62): a list of values from `options` (e.g. products bought): shown as chips, filtered with is any of / is none of,
              with a search box when there are many options. Read-only unless editable: then the cell edits as chips with type-ahead
              from `options`; create: true lets a new value be typed (v7.65, contact tags).
        bulkSet: false   leave this column out of "Change a field for all" (the host gives its own bulk action)
        options: [value] or [{value,label}] or () => [...]   (select)
        editable: bool or (row) => bool
        get(row) -> raw value; text(row) -> text used for search/filter/copy; html(row) -> cell HTML
     rows, rowKey(row),
     onEdit: async changes => {}   // [{row, rk, key, old, value}]. Throw to refuse. Host then calls setRows.
     rowClass(row), cellClass(row, col),
     defaults: { hidden:[], frozen, sort:[], rowH, group, sums:{} },
     views: { list(), save(view), remove(id), me },   // saved views (Supabase); optional
     remember: true,          // keep this person's layout in this browser
     onOpen(row), openLabel,  // "Open full record"
     openCols: [key],         // v7.9: double-clicking a cell in these columns calls onOpen(row)
     drawer(row, el),         // add more to the expanded-row panel (notes, history …)
     bulk: [{ label, run(rows), ask }],  // v7.65 ask: { title, type: "select" | "text", options, placeholder, go }: the button asks
                              // for one value first, then run(rows, value) (Set owner, Add tag)
     toolbar(el),             // add host controls to the toolbar
     toast(msg), empty, height, rowNumber(row),
     // v6.17 (Thu 19 Nov 2026), all optional:
     compactBar: true,        // one-line toolbar: Search, Filter, Sort, Columns, View; the rest under "…"
     fill: true,              // the sheet grows to the bottom of the window (no fixed small height)
     dock: true,              // the expanded row opens as a right-hand pane (no shade; the table stays usable)
     openKey,                 // with dock: double-clicking the row number or this column's cell opens the pane
     drawerHead(row, el),     // with dock: the pane's headline and next-step buttons
     drawerBody(row, el, api), // v6.24, with dock: the host draws the whole pane body (the lead record's tabs); api.fields(host, keys)
                              // draws the row's field editors there; api.fresh is true when a row was just opened (not a redraw)
     freshFilters: true,      // v6.18: open with no filter, group or saved view (layout, widths and sort are still remembered)
     allLabel, onView(label)  // the name shown for the current view ("To vet · 8 of 597"); onView gets it when it changes
     viewTabs: true,          // v6.21: saved views as a row of tabs above the grid, with "+ view"; bulk may be (view) => [...]
   }
   Column option bare: true = a filter on it is named by its values alone ("To vet", not "Status: To vet").
   api: setRows, setColumns, getState, setState, addFilter, selectedRows, visibleRows, refresh, focus, status, el, destroy
   Server mode (v7.67, Kyle Wed 9 Dec 2026: "go ahead and build the filtering done on the server"):
     server: { page: async ({ q, filters, conj, sort, offset, limit, count, cols }) => ({ rows, total }) }   (cols: only these, for Download)
     The database searches, filters, sorts and pages (sheet_rows, migration 0238); the sheet holds only the rows loaded so far,
     loads the next 100 as you scroll, and gets every matching row for Download and "Select all N matching". Board is off in
     server mode (it needs every row in the browser). api.reload() asks again.
     v8.32 (Workbench II batch 6, Kyle Tue 15 Dec 2026): Group works in server mode when server.groups (or server.page.groups) is
     given: async ({ q, filters, conj, key, order }) => ({ groups: [{ k, n }], total, more }) (sheet_groups, migration 0420). The
     group headings carry the database's counts for the whole filtered set; an open group loads its own rows 100 at a time
     (page({ ..., group: { key, value } })), sorted by the sheet's sort. server.replace (Contacts) gives Find & replace on the
     server: { cols: [keys], run: async ({ q, filters, conj, ids, key, find, repl, matchCase, whole, apply }) => result }. */
(() => {
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
  const MOD = isMac ? "⌘" : "Ctrl";
  // v8.23 Workbench II row heights: compact 32 / standard 36 / roomy 48, plus the tall ones. The saved keys stay, so each
  // person's choice still works after the change: short is now Standard (36, was 34), medium is now Roomy (48, was 58).
  const HEIGHTS = { compact: 32, short: 36, medium: 48, tall: 96, xtall: 150 };   // xtall: "Extra tall", as Airtable (Kyle, Wed 2 Dec 2026)
  const HEIGHT_NAMES = { compact: "compact", short: "standard", medium: "roomy", tall: "tall", xtall: "extra tall" };
  const COLORS = ["green","yellow","red","blue","purple","grey"];
  const COLOR_NAMES = { green:"Green", yellow:"Yellow", red:"Red", blue:"Blue", purple:"Purple", grey:"Grey" };
  const G = 78;            // the row-number gutter
  const HEAD = 37, SUM = 30;
  const NUMERIC = t => t === "number" || t === "money" || t === "percent";
  const DATEY = t => t === "date" || t === "datetime";
  const W = { text:180, long:260, number:110, money:120, date:130, datetime:170, select:160, multi:210, tags:240, check:84, url:230, email:230 };
  const OPS = {
    text: [["contains","contains"],["not_contains","doesn't contain"],["is","is"],["is_not","is not"],["starts","starts with"],["empty","is empty"],["not_empty","is not empty"]],
    select: [["any","is any of"],["none","is none of"],["empty","is empty"],["not_empty","is not empty"]],
    number: [["eq","="],["neq","≠"],["gt",">"],["lt","<"],["gte","≥"],["lte","≤"],["empty","is empty"],["not_empty","is not empty"]],
    date: [["on","is on"],["before","is before"],["after","is after"],["last","is within the last … days"],["next","is within the next … days"],["older","is more than … days ago"],["empty","is empty"],["not_empty","is not empty"]],
    check: [["yes","is checked"],["no","is not checked"]],
  };
  const opKind = t => t === "select" || t === "tags" ? "select" : NUMERIC(t) ? "number" : DATEY(t) ? "date" : t === "check" ? "check" : "text";
  // v7.74: a column can filter as another kind (filterAs), and a list column with no choices filters by its text
  const opKindC = c => c.filterAs || (c.type === "tags" && !c.options ? "text" : opKind(c.type));
  const noValue = op => ["empty","not_empty","yes","no"].includes(op);
  const SUMS = { none:"None", filled:"Filled", empty:"Empty", unique:"Unique", pct:"Percent filled", sum:"Sum", avg:"Average", min:"Smallest", max:"Largest", checked:"Checked", earliest:"Earliest", latest:"Latest" };
  const sumsFor = t => ["none","filled","empty","unique","pct", ...(NUMERIC(t) ? ["sum","avg","min","max"] : []), ...(t === "check" ? ["checked"] : []), ...(DATEY(t) ? ["earliest","latest"] : [])];
  const fmtDate = v => { if (!v) return ""; const d = new Date(/^\d{4}-\d\d-\d\d$/.test(v) ? v + "T12:00" : v); return isNaN(d) ? String(v) : d.toLocaleDateString(undefined, { weekday:"short", day:"numeric", month:"short", year:"numeric" }); };
  const fmtTime = v => { if (!v) return ""; const d = new Date(v); return isNaN(d) ? String(v) : d.toLocaleString(undefined, { weekday:"short", day:"numeric", month:"short", year:"numeric", hour:"numeric", minute:"2-digit" }); };
  const isoDay = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  const coll = new Intl.Collator(undefined, { numeric:true, sensitivity:"base" });
  const clone = o => JSON.parse(JSON.stringify(o));

  function parseTSV(t){
    const rows = []; let row = [], cell = "", q = false;
    t = String(t).replace(/\r\n?/g, "\n");
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (q) { if (ch === '"') { if (t[i+1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"' && cell === "") q = true;
      else if (ch === "\t") { row.push(cell); cell = ""; }
      else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
      else cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  const tsvCell = v => /[\t\n"]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  const csvCell = v => /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;

  function create(host, cfg){
    const ac = new AbortController(), sig = { signal: ac.signal };
    const say = cfg.toast || (m => console.log(m));
    // v8.26 (Workbench II batch 3, Kyle Tue 15 Dec 2026): every sheet gets the one-line toolbar, and every sheet with saved views
    // gets them as tabs, unless the sheet says compactBar: false / viewTabs: false
    if (cfg.compactBar === undefined) cfg.compactBar = true;
    if (cfg.viewTabs === undefined) cfg.viewTabs = !!cfg.views;
    let cols = [], byKey = {}, data = [], vis = [], items = [], itemOf = [], vc = [], xs = [], ws = [], totalW = 0, fz = 0, autoW = {};
    // Row heights: wrapped columns make a row as tall as its longest wrapped text (Kyle, Thu 12 Nov 2026: "Wrap text did
    // not wrap the text"). ih = each item's height, iy = where it starts.
    let ih = [], iy = [], bodyH = 0;
    function layout(){
      const base = RH(), wrapCols = vc.map((c, i) => [c, i]).filter(([c]) => st.wrap.includes(c.key) || c.wrap);
      const cv = wrapCols.length ? document.createElement("canvas").getContext("2d") : null;
      if (cv) cv.font = "13.5px " + getComputedStyle(root).fontFamily;
      ih = items.map(it => { if (it.type !== "r" || !cv) return base; const row = vis[it.i]; let lines = 1;
        for (const [c, i] of wrapCols) { const t = text(c, row); if (!t) continue; const avail = Math.max(30, ws[i] - 18);
          let n = 0; for (const para of String(t).split("\n")) { let line = 0; n++;
            for (const w of para.split(/\s+/)) { const ww = cv.measureText(w + " ").width; if (line && line + ww > avail) { n++; line = ww; } else line += ww; } }
          lines = Math.max(lines, n); }
        return Math.min(600, Math.max(base, lines * 20 + 14)); });
      iy = []; let y = 0; ih.forEach(h => { iy.push(y); y += h; }); bodyH = y;
    }
    const itemAt = top => { let lo = 0, hi = iy.length - 1, ans = 0; while (lo <= hi) { const m = (lo + hi) >> 1; if (iy[m] <= top) { ans = m; lo = m + 1; } else hi = m - 1; } return ans; };
    // Columns start no wider than what's in them (Kyle, Thu 12 Nov 2026: "I want the column width to not start out wider
    // than the widest field within that column … squeeze things tighter so I can see more on one page"). Widths someone
    // dragged or double-clicked (st.widths) still win. Long headings shorten with "…" (hover shows them) rather than
    // widen a column of short values.
    function measureAuto(){
      const cv = document.createElement("canvas").getContext("2d"), fam = getComputedStyle(root).fontFamily, sample = data.slice(0, 800);
      const m = (t, font) => { cv.font = font; return cv.measureText(t).width; };
      autoW = {};
      for (const c of cols) {
        if (c.fixed) continue;   // v7.19: a column of buttons keeps its own width
        let body = 0;
        if (c.type === "check") body = 22;
        else { const ws = [];
          for (const r of sample) { let t = text(c, r); if (!t) continue; if (c.type === "url") t = String(t).replace(/^https?:\/\/(www\.)?/i, "");
            if (t.length > 80) t = t.slice(0, 80); ws.push(m(t, "13.5px " + fam)); }
          // Fit 98% of the values, not the single longest (Kyle, Tue 24 Nov 2026: one 161-character junk name made Name 300px wide).
          // The odd long one is cut with "…" and shows in full on hover, as before.
          ws.sort((a, b) => a - b); body = ws.length ? (ws.length >= 20 ? ws[Math.floor(ws.length * 0.98)] : ws[ws.length - 1]) : 0; }
        // v8.20 (Workbench II batch 1): headings are sentence case now, and a column grows up to 190px so its heading reads in full
        // (was 110px, which cut "Gatekeeper", "Opportunity stage" and the like)
        const head = m(String(c.label), "600 12.5px " + fam) + 60;   // room for the menu ▾ and a sort or filter mark
        const cap = c.type === "long" ? 320 : c.type === "url" ? 260 : 300;
        const w = Math.max(body + 24, Math.min(head, Math.max(body + 24, 190))) + (c.key === primaryKey() ? 32 : 0);   // v8.26: room for the ↗
        autoW[c.key] = Math.round(Math.max(52, Math.min(cap, w)));
      }
    }
    let lastViewQ = null, st = baseState(), viewId = "", views = [], editing = null, undo = [], redo = [], chg = { ...(cfg.changes || {}) }, rowSel = new Set(), lastTick = null;
    let sel = null;            // { a:{r,c}, f:{r,c} } indexes into vis / vc
    let selKeys = null;        // the same by keys, kept across re-sorts
    let fill = null, drag = null, found = null, busy = 0, statusMsg = "", statusErr = false, raf = 0, board = null, $rem = null, remF = null;
    const rk = r => cfg.rowKey ? cfg.rowKey(r) : (r.id ?? data.indexOf(r));
    const srvOn = !!cfg.server, PAGE = cfg.server?.size || 100;
    let srv = { sig: null, total: null, loading: false, done: false, seq: 0, t: 0, allSig: null, measured: false, first: true };
    // Server-side Group (v8.32): grp.list = the groups and their counts from the database; grp.rows = each open group's loaded rows
    const srvGroupsFn = cfg.server && (cfg.server.groups || cfg.server.page?.groups) || null;
    let grp = { sig: null, list: null, more: false, count: 0, rows: new Map(), seq: 0, t: 0 };
    const sgOn = () => srvOn && !!srvGroupsFn && !!st.group && !!byKey[st.group];
    const canGroup = () => !srvOn || !!srvGroupsFn;
    const srvReplace = srvOn ? cfg.server.replace || null : null;
    const canFind = () => !srvOn || !!srvReplace;
    const RH = () => HEIGHTS[st.rowH] || 36;

    // v8.02: retired: true marks an old field kept for history ("Old stage"): hidden by default and listed last, under
    // "Retired", in the column, sort, group and filter pickers, so nobody picks it by mistake next to the current one.
    function retiredKeys(){ return (cfg.columns || []).filter(c => c.retired).map(c => c.key); }
    function baseState(){ const d = cfg.defaults || {}; return { order:[], hidden:[...new Set([...(d.hidden||[]), ...retiredKeys()])], widths:{}, frozen: d.frozen ?? 1, sort: clone(d.sort||[]), filters: clone(d.filters||[]), conj:"and", group: d.group || "", collapsed:[], rowH: d.rowH || "short", wrap:[...(d.wrap||[])], colors: clone(d.colors||[]), sums: { ...(d.sums||{}) }, mode:"grid", boardKey: d.boardKey || "", q:"" }; }

    // ---------- Columns and values ----------
    function setColumns(list){
      cols = list.map(c => ({ type:"text", ...c, width: c.width || W[c.type || "text"] || 180 }));
      byKey = Object.fromEntries(cols.map(c => [c.key, c]));
      // v7.19: a column the saved layout doesn't know yet goes in at its place in the sheet's own order (after the column before
      // it), not at the far end
      const known = st.order.filter(k => byKey[k]);
      cols.forEach((c, i) => { if (known.includes(c.key)) return; let at = 0;
        for (let j = i - 1; j >= 0; j--) { const p = known.indexOf(cols[j].key); if (p >= 0) { at = p + 1; break; } }
        known.splice(at, 0, c.key); });
      st.order = known;
    }
    const opts = c => (typeof c.options === "function" ? c.options() : c.options || (c.filterAs === "select" ? seenVals(c) : [])).map(o => o && typeof o === "object" ? { v:o.value, l:String(o.label ?? o.value) } : { v:o, l:String(o) });
    // v7.95: a text column that filters as a choice list (filterAs: "select") offers the values its rows hold, A to Z
    const seenVals = c => srvOn ? [] : [...new Set(data.flatMap(r => { const v = val(c, r); return Array.isArray(v) ? v : [v]; }).filter(v => v !== null && v !== undefined && v !== ""))].sort((a, b) => String(a).localeCompare(String(b))).slice(0, 300);
    const val = (c, row) => c.get ? c.get(row) : row[c.key];
    const label = (c, v) => { if (c.type !== "select") return v; const o = opts(c).find(o => o.v === v); return o ? o.l : v; };
    function text(c, row){
      if (c.text) return String(c.text(row) ?? "");
      const v = val(c, row); if (v === null || v === undefined || v === "") return "";
      if (Array.isArray(v)) return v.join(", ");
      if (c.type === "check") return v ? "Yes" : "No";
      if (c.type === "select") return String(label(c, v) ?? "");
      return String(v);
    }
    const canEditCell = (c, row) => typeof c.editable === "function" ? !!c.editable(row) : !!c.editable;
    const empty = (c, row) => { const v = val(c, row); return v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length) || (c.type === "check" && !v) || (c.text && !text(c, row)); };
    function sortVal(c, row){ const v = val(c, row); if (NUMERIC(c.type)) return v === null || v === undefined || v === "" ? null : +v; if (c.type === "check") return v ? 1 : 0;
      if (c.type === "select" && !c.text) { const i = opts(c).findIndex(o => o.v === v); return i < 0 ? (v ? 9999 : null) : i; } const t = text(c, row); return t === "" ? null : t; }

    // ---------- Filter, sort, group ----------
    function test(f, row){
      const c = byKey[f.key]; if (!c) return true;
      const t = text(c, row).toLowerCase(), v = val(c, row), x = f.value;
      switch (f.op) {
        case "contains": return t.includes(String(x||"").toLowerCase());
        case "not_contains": return !t.includes(String(x||"").toLowerCase());
        case "is": return t === String(x||"").toLowerCase();
        case "is_not": return t !== String(x||"").toLowerCase();
        case "starts": return t.startsWith(String(x||"").toLowerCase());
        case "empty": return empty(c, row);
        case "not_empty": return !empty(c, row);
        case "any": return (x||[]).some(o => Array.isArray(v) ? v.includes(o) : o === "" ? empty(c,row) : v === o);
        case "none": return !(x||[]).some(o => Array.isArray(v) ? v.includes(o) : o === "" ? empty(c,row) : v === o);
        case "yes": return !!v; case "no": return !v;
      }
      if (NUMERIC(c.type)) { if (v === null || v === undefined || v === "" || x === "" || x === undefined) return false; const a = +v, b = +x;
        return { eq:a===b, neq:a!==b, gt:a>b, lt:a<b, gte:a>=b, lte:a<=b }[f.op] ?? true; }
      if (DATEY(c.type)) { if (!v) return false; const d = String(v).slice(0,10), today = isoDay(new Date());
        if (f.op === "older") { const e = new Date(); e.setDate(e.getDate() - (+x || 0)); return d < isoDay(e); }   // v7.95 quick filters: "over 30 days ago"
        if (f.op === "last" || f.op === "next") { const n = +x || 0, e = new Date(); e.setDate(e.getDate() + (f.op === "last" ? -n : n)); const lim = isoDay(e); return f.op === "last" ? d >= lim && d <= today : d <= lim && d >= today; }
        if (!x) return true; return { on:d===x, before:d<x, after:d>x }[f.op] ?? true; }
      return true;
    }
    // cfg.scope(row, view) (v8.26): which rows a tab may show at all (Research: the authors ruled out as traditional show only in
    // views that filter on them, never on the first tab). The row count under the sheet counts these rows only.
    let scoped = [];
    function compute(){
      vc = st.order.map(k => byKey[k]).filter(c => c && !st.hidden.includes(c.key));
      fz = Math.min(st.frozen || 0, vc.length);
      ws = vc.map(c => st.widths[c.key] || autoW[c.key] || c.width); xs = []; let x = G; ws.forEach(w => { xs.push(x); x += w; }); totalW = x;
      const q = st.q.trim().toLowerCase();
      const fl = st.filters.filter(ready);
      const grpOn = !srvOn && st.group && byKey[st.group];
      let rows;
      if (srvOn && sgOn()) { const sg = JSON.stringify(srvSpec()), gs = sg + "\u0001" + st.group; rows = [];
        if (gs !== grp.sig) { grp.sig = gs; srv.sig = sg; grpLoad(); } }
      else if (srvOn) { if (grp.sig) { grp.sig = null; grp.list = null; grp.rows = new Map(); grp.seq++; clearTimeout(grp.t); srv.sig = null; data = []; }
        rows = data; const sg = JSON.stringify(srvSpec()); if (sg !== srv.sig) { srv.sig = sg; srvFetch(true); } }
      else { const cv = cfg.scope ? views.find(v => v.id === viewId) || null : null;
        scoped = cfg.scope ? data.filter(row => cfg.scope(row, cv)) : data;
        rows = scoped.filter(row => (!q || vc.some(c => text(c, row).toLowerCase().includes(q))) &&
        (!fl.length || (st.conj === "or" ? fl.some(f => test(f, row)) : fl.every(f => test(f, row))))); }
      const sorts = srvOn ? [] : [...(grpOn ? [{ key: st.group, dir: "asc" }] : []), ...st.sort.filter(s => byKey[s.key])];
      if (sorts.length) rows = rows.map((r, i) => [r, i]).sort((A, B) => { for (const s of sorts) { const c = byKey[s.key], a = sortVal(c, A[0]), b = sortVal(c, B[0]);
          if (a === null && b === null) continue; if (a === null) return 1; if (b === null) return -1;
          const d = typeof a === "number" && typeof b === "number" ? a - b : coll.compare(String(a), String(b)); if (d) return s.dir === "desc" ? -d : d; } return A[1] - B[1]; }).map(p => p[0]);
      vis = []; items = []; itemOf = [];
      if (sgOn()) {
        // the database's groups in its order; an open group shows the rows loaded so far, then a "more" line that loads the next
        // page when it scrolls into view (or is clicked)
        const c = byKey[st.group];
        (grp.list || []).forEach(g => { const id = gId(g.k); items.push({ type:"g", label: gLabel(c, g.k), id, k: g.k, n: g.n, col: c });
          if (st.collapsed.includes(id)) return;
          const gr = grp.rows.get(g.k);
          (gr ? gr.rows : []).forEach(row => { itemOf.push(items.length); items.push({ type:"r", i: vis.length }); vis.push(row); });
          if (!gr || !gr.done) items.push({ type:"m", k: g.k, left: g.n - (gr ? gr.rows.length : 0), loading: !!gr?.loading, err: gr?.err || "" }); });
        if (grp.more) items.push({ type:"m", k: null, left: 0, note: `Showing the first ${grp.list.length.toLocaleString()} of ${grp.count.toLocaleString()} groups. Filter to see the rest.` });
      } else if (grpOn) {
        const c = byKey[st.group]; let cur = null, gi = null;
        rows.forEach(row => { const g = text(c, row) || "(empty)";
          if (g !== cur) { cur = g; gi = { type:"g", label:g, n:0, col:c }; items.push(gi); }
          gi.n++; if (!st.collapsed.includes(g)) { itemOf.push(items.length); items.push({ type:"r", i: vis.length }); vis.push(row); } });
      } else rows.forEach(row => { itemOf.push(items.length); items.push({ type:"r", i: vis.length }); vis.push(row); });
      layout();
      // Keep the selection on the same rows and columns after a re-sort.
      if (selKeys) { const ri = k => vis.findIndex(r => rk(r) === k), ci = k => vc.findIndex(c => c.key === k);
        const a = { r: ri(selKeys.a.r), c: ci(selKeys.a.c) }, f = { r: ri(selKeys.f.r), c: ci(selKeys.f.c) };
        sel = a.r >= 0 && a.c >= 0 ? { a, f: f.r >= 0 && f.c >= 0 ? f : { ...a } } : null; }
      clampSel();
    }
    // ---------- Server mode ----------
    // What the database is asked for: the same filter and sort shapes as here (only columns this sheet has; a choice list sorts
    // in its own order, as in the browser).
    function srvSpec(){
      return { q: st.q.trim(), conj: st.conj === "or" ? "or" : "and",
        ...(cfg.server.visibleOnly ? { cols: [...new Set([...(cfg.server.always || []), ...vc.map(c => c.key)])].sort() } : {}),
        filters: st.filters.filter(ready).map(f => ({ key: f.key, op: f.op, value: f.value })),
        sort: st.sort.filter(x => byKey[x.key]).map(x => { const c = byKey[x.key];
          return c.type === "select" && !c.text ? { key: x.key, dir: x.dir, order: opts(c).map(o => String(o.v)) } : { key: x.key, dir: x.dir }; }) };
    }
    function srvFetch(reset){
      clearTimeout(srv.t);
      const go = async () => {
        const my = ++srv.seq, spec = JSON.parse(srv.sig); srv.loading = true; srv.resetting = reset; statusBar();
        try {
          const r = await cfg.server.page({ ...spec, offset: reset ? 0 : data.length, limit: PAGE, count: reset });
          if (my !== srv.seq) return;
          const got = r.rows || [];
          if (reset) { data = got; srv.total = r.total ?? got.length; srv.allSig = null; rowSel.clear(); $sc.scrollTop = 0;
            if (!srv.measured && got.length) { srv.measured = true; measureAuto(); } }
          else data = data.concat(got);
          srv.done = got.length < PAGE || data.length >= (srv.total ?? 0);
        } catch (e) { if (my === srv.seq) { srv.done = true; say("Couldn't load the rows: " + (e.message || e)); } }
        finally { if (my === srv.seq) { srv.loading = false; srv.resetting = false; compute(); if (st.mode === "board") drawBoard(); else paint(); statusBar(); } }
      };
      if (reset) { srv.t = setTimeout(go, srv.first ? 0 : 250); srv.first = false; } else go();
    }
    function srvMore(){ if (srvOn && !sgOn() && !srv.loading && !srv.done && $sc.scrollTop + $sc.clientHeight > HEAD + bodyH - 500) srvFetch(false); }
    // Server-side Group (v8.32). A group's id (what st.collapsed keeps) is its key, "(empty)" for none; its heading is the key in
    // words: a choice's label, each tag's label, a month for a date column.
    const gId = k => k === "" || k === null || k === undefined ? "(empty)" : String(k);
    const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    function gLabel(c, k){
      if (k === "" || k === null || k === undefined) return "(empty)";
      if (DATEY(c.type)) { const m = /^(\d{4})-(\d{2})$/.exec(k); return m ? `${MONTHS[+m[2] - 1]} ${m[1]}` : k; }
      if (["tags", "multi"].includes(c.type)) { const o = opts(c); return String(k).split(", ").map(v => o.find(x => String(x.v) === v)?.l ?? v).join(", "); }
      if (c.type === "select") { const o = opts(c).find(x => String(x.v) === String(k)); return o ? o.l : String(k); }
      return String(k);
    }
    function grpLoad(){
      clearTimeout(grp.t); clearTimeout(srv.t); srv.seq++; const my = ++grp.seq;   // a page of ungrouped rows still on its way is dropped
      grp.list = null; grp.more = false; grp.rows = new Map(); data = []; rowSel.clear(); srv.allSig = null; srv.total = null; srv.loading = true; srv.resetting = true;
      grp.t = setTimeout(async () => {
        const spec = JSON.parse(srv.sig), c = byKey[st.group];
        try { const r = await srvGroupsFn({ q: spec.q, filters: spec.filters, conj: spec.conj, key: st.group, order: c.type === "select" && !c.text ? opts(c).map(o => String(o.v)) : null });
          if (my !== grp.seq) return;
          grp.list = r.groups || []; grp.more = !!r.more; grp.count = r.count ?? grp.list.length; srv.total = r.total ?? grp.list.reduce((a, g) => a + g.n, 0); $sc.scrollTop = 0; }
        catch (e) { if (my === grp.seq) { grp.list = []; srv.total = 0; say("Couldn't group the rows: " + (e.message || e)); } }
        finally { if (my === grp.seq) { srv.loading = false; srv.resetting = false; compute(); paint(); statusBar(); } }
      }, srv.first ? 0 : 250); srv.first = false;
    }
    async function grpFetch(k){
      if (k === null || !grp.list) return;
      let gr = grp.rows.get(k); if (!gr) grp.rows.set(k, gr = { rows: [], done: false, loading: false, err: "" });
      if (gr.loading || gr.done) return;
      gr.loading = true; gr.err = ""; const sig = grp.sig, spec = JSON.parse(srv.sig);
      try { const r = await cfg.server.page({ ...spec, group: { key: st.group, value: k }, offset: gr.rows.length, limit: PAGE, count: false });
        if (sig !== grp.sig) return;
        const got = r.rows || [], have = new Set(data.map(rk)), fresh = got.filter(x => !have.has(rk(x)));
        gr.rows.push(...fresh); data.push(...fresh);
        gr.done = got.length < PAGE || gr.rows.length >= (grp.list.find(g => g.k === k)?.n ?? 0);
        if (!srv.measured && got.length) { srv.measured = true; measureAuto(); } }
      catch (e) { if (sig === grp.sig) { gr.err = e.message || String(e); say("Couldn't load the group: " + gr.err); } }
      finally { if (sig === grp.sig) { gr.loading = false; compute(); paint(); } }
    }
    // Every row that matches (for Download and "Select all N matching"), 1,000 at a time
    async function srvAll(cols){
      const spec = JSON.parse(srv.sig), out = [];
      if ((srv.total || 0) > 1000) say(`Getting ${srv.total.toLocaleString()} rows…`);
      for (;;) { const r = await cfg.server.page({ ...spec, offset: out.length, limit: 1000, count: false, all: true, cols: cols || spec.cols }); const rs = r.rows || [];
        out.push(...rs); if (rs.length < 1000 || out.length >= 250000) break; }
      return out;
    }
    const allOn = () => srvOn && !sgOn() && srv.allSig !== null && srv.allSig === srv.sig && data.length > 0 && data.every(r => rowSel.has(rk(r)));
    const bulkRows = async () => allOn() ? await srvAll() : selectedRows();
    function clampSel(){ if (!sel) return; if (!vis.length || !vc.length) { sel = null; return; }
      const cl = p => ({ r: Math.max(0, Math.min(vis.length-1, p.r)), c: Math.max(0, Math.min(vc.length-1, p.c)) }); sel = { a: cl(sel.a), f: cl(sel.f) }; }
    function remember(){ if (sel && vis[sel.a.r] && vc[sel.a.c] && vis[sel.f.r] && vc[sel.f.c]) selKeys = { a:{ r: rk(vis[sel.a.r]), c: vc[sel.a.c].key }, f:{ r: rk(vis[sel.f.r]), c: vc[sel.f.c].key } }; else selKeys = null; }
    const box = () => sel && { r0: Math.min(sel.a.r, sel.f.r), r1: Math.max(sel.a.r, sel.f.r), c0: Math.min(sel.a.c, sel.f.c), c1: Math.max(sel.a.c, sel.f.c) };

    // ---------- Layout ----------
    host.innerHTML = "";
    const root = document.createElement("div"); root.className = "sh"; host.appendChild(root);
    root.innerHTML = `<div class="sh-vtabs" hidden role="tablist" aria-label="Views"></div><div class="sh-bar"></div><div class="sh-qf" hidden role="group" aria-label="Quick filters"></div><div class="sh-bulk" hidden></div>
      <div class="sh-topbar" hidden title="Scroll sideways"><div></div></div>
      <div class="sh-scroll" tabindex="0" role="grid" aria-label="${esc(cfg.label || "Spreadsheet")}"><div class="sh-head"></div><div class="sh-body"></div><div class="sh-sum"></div></div>
      <div class="sh-board" hidden></div><div class="sh-status" aria-live="polite"></div>`;
    const $vt = root.querySelector(".sh-vtabs"), $bar = root.querySelector(".sh-bar"), $qf = root.querySelector(".sh-qf"), $bulk = root.querySelector(".sh-bulk"), $sc = root.querySelector(".sh-scroll"), $head = root.querySelector(".sh-head"),
      $body = root.querySelector(".sh-body"), $sum = root.querySelector(".sh-sum"), $board = root.querySelector(".sh-board"), $status = root.querySelector(".sh-status");
    // A second sideways scrollbar above the sheet, kept in step with the real one (Kyle, Mon 23 Nov 2026: "We need a scrollbar
    // at the top of this, in addition to the one at the bottom").
    // v6.93 (Kyle, Tue 24 Nov 2026: "it jitters and hesitates as it nears the end"): the two bars must have the SAME scroll range
    // (the sheet's own bar is narrower by its vertical scrollbar, so the top bar ran out first and snapped the sheet back), and
    // only the bar being moved leads; the other just follows until it has been still for a moment.
    { const $tb = root.querySelector(".sh-topbar"); let lead = null, t = 0;
      const size = () => { const range = $sc.scrollWidth - $sc.clientWidth, need = range > 1; $tb.hidden = !need;
        if (need) $tb.firstElementChild.style.width = (range + $tb.clientWidth) + "px"; };
      const sync = (src, dst) => () => { if (lead && lead !== src) return; lead = src;
        if (Math.abs(dst.scrollLeft - src.scrollLeft) > 0.5) dst.scrollLeft = src.scrollLeft;
        clearTimeout(t); t = setTimeout(() => lead = null, 120); };
      $sc.addEventListener("scroll", sync($sc, $tb), { passive: true }); $tb.addEventListener("scroll", sync($tb, $sc), { passive: true });
      const ro = new ResizeObserver(size); ro.observe($sc); ro.observe($body); ro.observe($head); }
    // Fill the window (v6.17, Kyle Thu 19 Nov 2026: "this spreadsheet is impossible to work in" at half-screen width).
    function fit(){ if (!cfg.fill || !root.isConnected) return; const top = root.getBoundingClientRect().top + scrollY;
      root.style.height = Math.max(320, Math.floor(innerHeight - top - (cfg.fillGap ?? 14))) + "px"; }
    if (cfg.fill) { root.classList.add("sh-fill"); addEventListener("resize", fit, sig); requestAnimationFrame(fit); setTimeout(fit, 250); }
    else $sc.style.maxHeight = cfg.height || "calc(100vh - 150px)";

    function toolbar(){
      const n = st.filters.length, s = st.sort.length, h = st.hidden.length, k = st.colors.length;
      const cur = views.find(v => v.id === viewId);
      if (cfg.compactBar) {
        // One line (v6.17): the everyday five stay; Group, Colors, Rows, Board, Find & replace, Download, undo/redo and "?" sit under "…".
        $bar.classList.add("compact");
        $bar.innerHTML = `<input class="sh-search" type="search" placeholder="Search" value="${esc(st.q)}" aria-label="Search this sheet">
        <button class="sh-tb ${n?"on":""}" data-t="filter" title="Filter rows">⏷ <span class="lbl">Filter</span>${n?` (${n})`:""}</button>
        <button class="sh-tb ${s?"on":""}" data-t="sort" title="Sort rows">⇅ <span class="lbl">Sort</span>${s?` (${s})`:""}</button>
        <button class="sh-tb ${h?"on":""}" data-t="fields" title="Show, hide and reorder columns${h?` (${h} hidden)`:""}">☰ <span class="lbl">Columns</span></button>
        ${cfg.views && !cfg.viewTabs ? `<button class="sh-tb sh-vbtn ${viewId?"on":""}" data-t="views" title="Saved views">★ <span class="lbl">View: ${esc(cur ? cur.name : "Default")}</span> ▾</button>` : ""}
        <button class="sh-tb ${st.group || k || st.mode === "board" ? "on" : ""}" data-t="more" title="More: group, colors, row height, board, find and replace, export, undo" aria-haspopup="menu" aria-label="More tools">…</button><span class="sh-host"></span>
        <button class="sh-tb sh-exp" data-t="export" title="Export the rows showing: Excel, CSV, or copy for Google Sheets" aria-haspopup="menu">⤓ <span class="lbl">Export</span></button>`;
      } else
      $bar.innerHTML = `<input class="sh-search" type="search" placeholder="Search this sheet" value="${esc(st.q)}" aria-label="Search this sheet">
        <button class="sh-tb ${n?"on":""}" data-t="filter" title="Filter rows">⏷ <span class="lbl">Filter</span>${n?` (${n})`:""}</button>
        <button class="sh-tb ${s?"on":""}" data-t="sort" title="Sort rows">⇅ <span class="lbl">Sort</span>${s?` (${s})`:""}</button>
        <button class="sh-tb ${st.group?"on":""}" data-t="group" title="Group rows">▤ <span class="lbl">Group</span>${st.group&&byKey[st.group]?`: ${esc(byKey[st.group].label)}`:""}</button>
        <button class="sh-tb ${h?"on":""}" data-t="fields" title="Show, hide and reorder columns">☰ <span class="lbl">Columns</span>${h?` (${h} hidden)`:""}</button>
        <button class="sh-tb ${k?"on":""}" data-t="colors" title="Color rows or cells by a rule">◐ <span class="lbl">Colors</span>${k?` (${k})`:""}</button>
        <button class="sh-tb" data-t="height" title="Row height">↕ <span class="lbl">Rows: ${HEIGHT_NAMES[st.rowH] || "standard"}</span></button>
        <span class="sh-sep"></span>
        ${cfg.views ? `<button class="sh-tb ${viewId?"on":""}" data-t="views" title="Saved views">★ <span class="lbl">View: ${esc(cur ? cur.name : "Default")}</span> ▾</button>` : ""}
        ${boardCols().length ? `<button class="sh-tb ${st.mode==="board"?"on":""}" data-t="mode" title="Switch between the sheet and a board of cards">${st.mode==="board"?"▦ <span class='lbl'>Sheet</span>":"▥ <span class='lbl'>Board</span>"}</button>` : ""}
        ${canFind() ? `<button class="sh-tb" data-t="find" title="Find and replace (${MOD}+Shift+F)">⌕ <span class="lbl">Find &amp; replace</span></button>` : ""}
        <button class="sh-tb" data-t="export" title="Export the rows showing">⤓ <span class="lbl">Export</span></button>
        <span class="sh-sep"></span>
        <button class="sh-tb" data-t="undo" title="Undo (${MOD}+Z)" ${undo.length?"":"disabled"} aria-label="Undo"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg></button>
        <button class="sh-tb" data-t="redo" title="Redo (${MOD}+Shift+Z)" ${redo.length?"":"disabled"} aria-label="Redo"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg></button>
<span class="sh-host"></span>`;
      const q = $bar.querySelector(".sh-search");
      q.oninput = () => { st.q = q.value; compute(); paint(); save(); };
      q.onkeydown = e => { if (e.key === "Enter" || e.key === "ArrowDown") { e.preventDefault(); if (vis.length) { sel = { a:{r:0,c:0}, f:{r:0,c:0} }; remember(); paint(); $sc.focus(); } } if (e.key === "Escape") { q.value = ""; q.oninput(); } };
      $bar.querySelectorAll("[data-t]").forEach(b => b.onclick = () => ACT[b.dataset.t](b));
      if (cfg.toolbar) cfg.toolbar($bar.querySelector(".sh-host"));
      vtabs(); quick();
    }
    // ---------- Quick filters (v7.95, docs/pro-crm-study.html item 9: HubSpot's row of one-click filters) ----------
    // One row of chips under the toolbar, the same on every sheet: Owner, Stage / Status, List, Last activity (whichever columns
    // the sheet has), then "All filters" (the full builder). A chip is an ordinary filter on its column (is any of, or a date
    // preset), so it shows in Filter (n), is kept in saved views and works in server mode; picking a saved view sets the chips.
    // cfg.quick: [column keys] picks them by hand (in that order); cfg.quick: false turns the row off. Otherwise they are found
    // by column: QUICK_RULES below, first match per rule, columns with a choice list (select, multi, tags, check) or a date.
    const QUICK_RULES = [
      ["owner", c => /^(owner|owner_name|assigned_to|host|host_name|link_owner|added_by|coach|sender)$/.test(c.key) || /^(owner|host|link owner|coach|added by|sender)$/i.test(c.label)],
      ["status", c => (/(^|_)status$/.test(c.key) && !/email|plan/.test(c.key) || /^status$/i.test(c.label)) && !/^old /i.test(c.label)],
      ["stage", c => /(^|_)stage$/.test(c.key) && !/^old /i.test(c.label) || /^(lifecycle stage|opportunity stage)$/i.test(c.label)],
      ["list", c => /^(lists?|_lists?|list)$/.test(c.key) || /^lists?$/i.test(c.label)],
      ["activity", [c => DATEY(c.type) && /last activity/i.test(c.label), c => DATEY(c.type) && /last contact/i.test(c.label),
                    c => DATEY(c.type) && /last meeting|last booking|last payment|last purchase|last sold/i.test(c.label)]],
      ["created", c => DATEY(c.type) && /^(created|created date|added|brought in|made)$/i.test(c.label)],   // only when there is no activity date
      ["gate", c => c.key === "gate"],
      ["program", c => /^(program|category|tier|program_confirmed)$/.test(c.key) && /program|best fit/i.test(c.label)] ];
    // A column can chip when it has a choice list (or filterAs: "select", for a text column of a few repeating values) or is a
    // date. In server mode a choice column needs its options (the browser holds only the rows loaded so far).
    const quickable = c => c && c.quick !== false && (DATEY(c.type) || c.type === "check"
      || (["select", "multi", "tags"].includes(c.type) || c.filterAs === "select") && (!srvOn || opts(c).length > 0));
    function quickCols(){
      if (cfg.quick === false) return [];
      if (Array.isArray(cfg.quick)) return cfg.quick.map(k => byKey[k]).filter(quickable);
      const out = [];
      let act = false;
      QUICK_RULES.forEach(([k, t]) => { if (k === "created" && act) return; for (const one of [].concat(t)) { const c = cols.find(c => quickable(c) && !out.includes(c) && one(c)); if (c) { out.push(c); if (k === "activity") act = true; break; } } });
      return out.slice(0, 6);
    }
    // The values a chip offers: the column's choices, or (in the browser) the values its rows hold, most used first.
    function quickVals(c){
      const o = opts(c); if (o.length) return o;
      if (srvOn) return [];
      const n = new Map(); data.forEach(r => { const v = val(c, r); (Array.isArray(v) ? v : [v]).forEach(x => { if (x !== null && x !== undefined && x !== "") n.set(x, (n.get(x) || 0) + 1); }); });
      return [...n].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, 200).map(([v]) => ({ v, l: String(v) }));
    }
    const DATE_PRESETS = [["Today", "last", 0], ["Last 7 days", "last", 7], ["Last 30 days", "last", 30], ["Over 30 days ago", "older", 30], ["Over 90 days ago", "older", 90], ["Never", "empty", null]];
    const qShort = c => c.quickLabel || ({ owner_name: "Owner", assigned_to: "Owner", _status: "Status", _lists: "List", lists: "List", _list: "List" })[c.key] || c.label;
    function quickNow(c){   // what the chip says now: "" (no filter on it), the picked values, or "custom" (a filter the builder made)
      const fs = st.filters.filter(f => f.key === c.key); if (!fs.length) return "";
      const f = fs[0];
      if (fs.length > 1) return "custom";
      if (DATEY(c.type)) { const p = DATE_PRESETS.find(([, op, n]) => op === f.op && (n === null || +f.value === n)); return p ? p[0] : "custom"; }
      if (c.type === "check") return f.op === "yes" ? "Yes" : f.op === "no" ? "No" : "custom";
      if (f.op !== "any" || !Array.isArray(f.value)) return "custom";
      if (!f.value.length) return "";
      const o = opts(c), lab = v => v === "" ? "(empty)" : o.find(x => String(x.v) === String(v))?.l ?? String(v);
      return f.value.length === 1 ? lab(f.value[0]) : lab(f.value[0]) + " +" + (f.value.length - 1);
    }
    function quickSet(c, f){ st.filters = st.filters.filter(x => x.key !== c.key); if (f) st.filters.push({ key: c.key, ...f }); compute(); paint(); toolbar(); save(); }
    function quick(){
      const qc = quickCols(); $qf.hidden = !qc.length; if (!qc.length) { $qf.innerHTML = ""; return; }
      const any = qc.some(c => quickNow(c)), others = st.filters.filter(f => !qc.some(c => c.key === f.key)).length;
      $qf.innerHTML = qc.map(c => { const now = quickNow(c);
          return `<button type="button" class="sh-qc${now ? " on" : ""}" data-qf="${esc(c.key)}" aria-haspopup="dialog" title="${esc(c.label)}${now ? ": " + now : ""}">${esc(qShort(c))}${now ? `: <b>${esc(now)}</b>` : ""} <span aria-hidden="true">▾</span></button>`; }).join("")
        + `<button type="button" class="sh-qc sh-qall" data-qall title="Every filter, with and / or">⏷ All filters${others ? ` (${others} more)` : ""}</button>`
        + (any ? `<button type="button" class="sh-qx" data-qclr title="Clear the quick filters">Clear</button>` : "");
      $qf.querySelectorAll("[data-qf]").forEach(b => b.onclick = () => quickPop(b, byKey[b.dataset.qf]));
      $qf.querySelector("[data-qall]").onclick = e => filterPop(e.currentTarget);
      $qf.querySelector("[data-qclr]")?.addEventListener("click", () => { st.filters = st.filters.filter(f => !qc.some(c => c.key === f.key)); compute(); paint(); toolbar(); save(); });
    }
    function quickPop(b, c){
      const now = st.filters.find(f => f.key === c.key);
      if (DATEY(c.type)) return pop(b, `<h4>${esc(c.label)}</h4><div class="pane sh-qp">${[["Any time", "", null], ...DATE_PRESETS].map(([l, op, n]) => {
          const on = op ? now && now.op === op && (n === null || +now.value === n) : !now;
          return `<button type="button" class="mi${on ? " on" : ""}" data-qd="${esc(op)}" data-qn="${n ?? ""}" aria-pressed="${!!on}">${esc(l)}</button>`; }).join("")}</div>`, p => {
        p.querySelectorAll("[data-qd]").forEach(x => x.onclick = () => { const op = x.dataset.qd; closePop();
          quickSet(c, op ? (op === "empty" ? { op } : { op, value: +x.dataset.qn }) : null); }); });
      if (c.type === "check") return pop(b, `<h4>${esc(c.label)}</h4><div class="pane sh-qp">${[["Any", ""], ["Yes", "yes"], ["No", "no"]].map(([l, op]) =>
          `<button type="button" class="mi${(op ? now?.op === op : !now) ? " on" : ""}" data-qk="${op}">${l}</button>`).join("")}</div>`, p => {
        p.querySelectorAll("[data-qk]").forEach(x => x.onclick = () => { closePop(); quickSet(c, x.dataset.qk ? { op: x.dataset.qk } : null); }); });
      const vals = quickVals(c), chosen = now && now.op === "any" && Array.isArray(now.value) ? now.value.map(String) : [], many = vals.length > 10;
      pop(b, `<h4>${esc(c.label)}</h4><div class="pane sh-qp">${many ? `<input type="search" data-qs placeholder="Search ${esc(c.label.toLowerCase())}" aria-label="Search ${esc(c.label)}">` : ""}
        <div class="opts" style="max-height:260px;overflow:auto">${vals.map(o => `<label class="chk"><input type="checkbox" data-qv="${esc(o.v ?? "")}" ${chosen.includes(String(o.v ?? "")) ? "checked" : ""}> ${esc(o.l)}</label>`).join("") || `<p class="hint">No values yet.</p>`}
        <label class="chk"><input type="checkbox" data-qv="" ${chosen.includes("") ? "checked" : ""}> <i>(empty)</i></label></div>
        <div class="row"><button class="btn sm" type="button" data-qclr0>Clear</button></div></div>`, p => {
        const go = () => { const v = [...p.querySelectorAll("[data-qv]:checked")].map(x => { const o = vals.find(o => String(o.v ?? "") === x.dataset.qv); return o ? o.v : x.dataset.qv; });
          quickSet(c, v.length ? { op: "any", value: v } : null); };
        p.querySelectorAll("[data-qv]").forEach(x => x.onchange = go);
        p.querySelector("[data-qclr0]").onclick = () => { p.querySelectorAll("[data-qv]").forEach(x => x.checked = false); go(); };
        p.querySelector("[data-qs]")?.addEventListener("input", e => { const q = e.target.value.trim().toLowerCase();
          p.querySelectorAll(".opts label").forEach(l => l.style.display = !q || l.textContent.toLowerCase().includes(q) || l.querySelector("input").checked ? "" : "none"); }); });
    }
    // View tabs (v6.21, Phase 2): a row of saved views above the grid. The first tab is the sheet's own layout (allLabel); then
    // the team's stage views (seed_key, in their set order), then every other view this person can see. "+ view" saves the
    // current filters and layout as a new view, shared with the team unless unticked.
    // v8.18 (Kyle, Tue 15 Dec 2026: "is the views thing the most sensible ux?" then "Implement fables, suggestions"; migration 0412):
    // HubSpot's pattern. One row that never wraps: the sheet's own layout, then this person's tabs (team views marked default_tab,
    // their own views, and any they starred; their order, dragged), then "All views ▾" (every view, searchable, under group
    // headings, a star to make it a tab) and "+ view". Each tab has a ⋯ menu (also right-click): Rename, Save changes, Duplicate,
    // Share, Remove from my tabs, Pin to the sidebar, Delete. Team views: only admins rename, change or delete them.
    const isTab = v => v.tab_shown ?? (v.default_tab || (v.mine && !v.seed_key));
    const canManage = v => cfg.views.canManage ? cfg.views.canManage(v) : v.mine;
    const tabList = () => views.filter(isTab).sort((a, b) => (a.tab_pos ?? 1e9) - (b.tab_pos ?? 1e9) || (a.seed_key ? 0 : 1) - (b.seed_key ? 0 : 1) || (a.position ?? 999) - (b.position ?? 999) || a.name.localeCompare(b.name));
    const vTip = v => `${v.name}${v.seed_key ? " (team view)" : v.shared ? " (shared" + (v.mine ? "" : " by " + (v.ownerName || "a teammate")) + ")" : " (only you)"}`;
    function vtabs(){
      if (!cfg.viewTabs || !cfg.views) return;
      $vt.hidden = false; $vt.classList.add("one");
      const tabs = tabList(), cur = views.find(v => v.id === viewId), extra = cur && !tabs.includes(cur) ? cur : null;
      const tab = (v, tmp) => `<span class="sh-vtw${v.id === viewId ? " on" : ""}${tmp ? " tmp" : ""}" ${tmp ? "" : 'draggable="true"'} data-vw="${esc(v.id)}"><button class="sh-vt" role="tab" data-vt="${esc(v.id)}" aria-selected="${v.id === viewId}" title="${esc(vTip(v))}${tmp ? " · not one of your tabs" : ""}">${esc(v.name)}</button>${v.id === viewId ? `<button class="sh-vm" data-vm="${esc(v.id)}" title="View options" aria-label="Options for ${esc(v.name)}">⋯</button>` : ""}</span>`;
      $vt.innerHTML = [`<button class="sh-vt" role="tab" data-vt="" aria-selected="${!viewId}">${esc(cfg.allLabel || "All rows")}</button>`,
        ...tabs.map(v => tab(v)), extra ? tab(extra, true) : "",
        `<button class="sh-vt more" data-vall title="Every saved view: search, open, or star one to make it a tab">All views (${views.length}) ▾</button>`,
        `<button class="sh-vt add" data-vadd title="Save the current filters and columns as a new view">+ view</button>`].join("");
      $vt.querySelectorAll("[data-vt]").forEach(b => b.onclick = () => useView(b.dataset.vt));
      $vt.querySelectorAll("[data-vm]").forEach(b => b.onclick = e => { e.stopPropagation(); viewMenu(views.find(v => v.id === b.dataset.vm), b); });
      $vt.querySelectorAll("[data-vw]").forEach(w => w.oncontextmenu = e => { const v = views.find(x => x.id === w.dataset.vw); if (!v) return; e.preventDefault(); viewMenu(v, null, { x: e.clientX, y: e.clientY }); });
      // drag a tab sideways to reorder (saved per person)
      let dragId = null;
      $vt.querySelectorAll('[data-vw][draggable="true"]').forEach(w => {
        w.ondragstart = e => { dragId = w.dataset.vw; e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", dragId); } catch {} w.classList.add("drag"); };
        w.ondragend = () => { dragId = null; w.classList.remove("drag"); $vt.querySelectorAll(".dropl,.dropr").forEach(x => x.classList.remove("dropl", "dropr")); };
        w.ondragover = e => { if (!dragId || dragId === w.dataset.vw) return; e.preventDefault(); const r = w.getBoundingClientRect(), right = e.clientX > r.left + r.width / 2;
          $vt.querySelectorAll(".dropl,.dropr").forEach(x => x.classList.remove("dropl", "dropr")); w.classList.add(right ? "dropr" : "dropl"); };
        w.ondrop = async e => { e.preventDefault(); if (!dragId || dragId === w.dataset.vw) return; const right = w.classList.contains("dropr");
          const ids = tabList().map(v => v.id).filter(id => id !== dragId), at = ids.indexOf(w.dataset.vw) + (right ? 1 : 0); ids.splice(at, 0, dragId);
          try { await cfg.views.order(ids); await loadViews(); say("Tab order saved."); } catch (err) { say("Couldn't save the order: " + err.message); } };
      });
      $vt.querySelector("[data-vall]").onclick = e => allViewsPop(e.currentTarget);
      $vt.querySelector("[data-vadd]").onclick = e => addViewPop(e.target);
      $vt.querySelector(".sh-vtw.on, .sh-vt[aria-selected=\"true\"]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    // v8.26 (Workbench II batch 3, PDF p. 30): "Save this layout and its filters", a name, Share, Save view
    function addViewPop(at){
      pop(at, `<h4>Save as a new view</h4><div class="pane"><label class="sh-lab" for="sh-vn-${esc(cfg.id || "x")}">Save this layout and its filters</label><input type="text" id="sh-vn-${esc(cfg.id || "x")}" data-n placeholder="Name, e.g. Agency to qualify"><label class="chk"><input type="checkbox" data-sh> Share it with the team</label><div class="row"><button class="btn sm primary" data-a="new">Save view</button></div></div>`, p => {
        let busy = false;   // v8.09 (Fable test F6): a double-click made two views
        const go = async () => { const name = p.querySelector("[data-n]").value.trim(); if (!name) return p.querySelector("[data-n]").focus();
          if (busy) return; busy = true; const btn = p.querySelector('[data-a="new"]'); btn.disabled = true;
          try { const v = await cfg.views.save({ name, shared: p.querySelector("[data-sh]").checked, state: viewSnap() }); closePop(); if (!viewId) defSt = { ...snap(), filters: [], conj: "and" }; viewId = v.id; await loadViews(); save(); say(`Saved the "${name}" view. It's one of your tabs.`); } catch (err) { busy = false; btn.disabled = false; say("Couldn't save the view: " + err.message); } };
        p.querySelector('[data-a="new"]').onclick = go; p.querySelector("[data-n]").onkeydown = ev => { if (ev.key === "Enter") { ev.preventDefault(); go(); } }; setTimeout(() => p.querySelector("[data-n]").focus(), 0); });
    }
    function allViewsPop(b){
      const groupOf = v => v.seed_key || v.shared && !v.mine ? (v.grp || (v.seed_key ? "Team views" : "Shared by teammates")) : v.grp || "My views";
      const order = g => g === "My views" ? 2 : g === "Shared by teammates" ? 1 : 0;
      pop(b, `<h4>Saved views</h4><div class="pane"><input type="search" data-q placeholder="Find a view" aria-label="Find a view"></div><div data-list class="sh-vlist"></div>
        <p class="hint" style="margin:6px 8px 0">★ makes a view one of your tabs. Click a name to open it.</p><hr><button class="mi sh-vnew" data-vnew>+ Save this layout as a new view</button>`, (p, place) => {
        p.querySelector("[data-vnew]").onclick = () => addViewPop(b);
        const draw = () => { const q = p.querySelector("[data-q]").value.trim().toLowerCase(), hit = views.filter(v => !q || v.name.toLowerCase().includes(q) || (v.grp || "").toLowerCase().includes(q));
          const groups = [...new Set(hit.map(groupOf))].sort((a, c) => order(a) - order(c) || a.localeCompare(c));
          p.querySelector("[data-list]").innerHTML = groups.map(g => `<div class="sh-vgh">${esc(g)}</div>${hit.filter(v => groupOf(v) === g).sort((a, c) => (a.position ?? 999) - (c.position ?? 999) || a.name.localeCompare(c.name)).map(v =>
            `<div class="sh-vrow"><button class="sh-star${isTab(v) ? " on" : ""}" data-star="${esc(v.id)}" title="${isTab(v) ? "Remove from my tabs" : "Make it one of my tabs"}" aria-pressed="${isTab(v)}">${isTab(v) ? "★" : "☆"}</button><button class="mi" data-open="${esc(v.id)}">${v.id === viewId ? "✓ " : ""}${esc(v.name)}${v.seed_key ? ' <span class="hint">team</span>' : v.shared && !v.mine ? ` <span class="hint">by ${esc(v.ownerName || "a teammate")}</span>` : v.shared ? ' <span class="hint">shared</span>' : ""}</button></div>`).join("")}`).join("") || `<p class="muted" style="margin:6px 4px">No view matches.</p>`;
          p.querySelectorAll("[data-open]").forEach(x => x.onclick = () => { closePop(); useView(x.dataset.open); });
          p.querySelectorAll("[data-star]").forEach(x => x.onclick = async () => { const v = views.find(y => y.id === x.dataset.star), on = !isTab(v);
            try { await cfg.views.tab(v.id, on); await loadViews(); draw(); place(); say(on ? `"${v.name}" is one of your tabs now.` : `Removed "${v.name}" from your tabs. It stays here in All views.`); } catch (err) { say("Couldn't change it: " + err.message); } }); };
        p.querySelector("[data-q]").oninput = () => { draw(); place(); }; draw(); });
    }
    function viewMenu(v, b, at){
      if (!v) return; const can = canManage(v), team = !!v.seed_key;
      pop(b, `<h4>${esc(v.name)}${team ? ' <span class="hint">team view</span>' : ""}</h4>
        ${can ? `<button class="mi" data-a="rename">Rename…</button>${v.id === viewId ? `<button class="mi" data-a="update">Save changes to this view</button>` : ""}` : ""}
        <button class="mi" data-a="dup">Duplicate as my own view</button>
        ${can && !team ? `<button class="mi" data-a="share">${v.shared ? "Stop sharing it with the team" : "Share it with the team"}</button>` : ""}
        <button class="mi" data-a="tab">${isTab(v) ? "Remove from my tabs" : "Add to my tabs"}</button>
        ${cfg.views.pin ? `<button class="mi" data-a="pin">${cfg.views.isPinned(v.id) ? "Unpin from the sidebar" : "Pin to the sidebar"}</button>` : ""}
        ${can ? `<hr><button class="mi danger" data-a="del">Delete${team ? " for everyone" : ""}…</button>` : team ? `<p class="hint" style="margin:6px 4px 0">Only an admin can rename, change or delete a team view.</p>` : ""}`, p => {
        const act = (a, fn) => p.querySelector(`[data-a="${a}"]`)?.addEventListener("click", fn);
        act("rename", e => { e.target.outerHTML = `<div class="pane"><input type="text" data-n value="${esc(v.name)}"><button class="btn sm primary" data-ok>Rename</button></div>`;
          const inp = p.querySelector("[data-n]"); inp.focus(); inp.select();
          const go = async () => { const name = inp.value.trim(); if (!name || name === v.name) return closePop();
            try { await cfg.views.save({ ...v, name }); closePop(); await loadViews(); say(`Renamed to "${name}".`); } catch (err) { say("Couldn't rename it: " + err.message); } };
          p.querySelector("[data-ok]").onclick = go; inp.onkeydown = ev => { if (ev.key === "Enter") { ev.preventDefault(); go(); } }; });
        act("update", async () => { try { await cfg.views.save({ ...v, state: viewSnap() }); closePop(); await loadViews(); say(`Saved "${v.name}".`); } catch (err) { say("Couldn't save: " + err.message); } });
        act("dup", async () => { try { const n = await cfg.views.save({ name: ("Copy of " + v.name).slice(0, 80), shared: false, state: v.id === viewId ? viewSnap() : v.state }); closePop(); viewId = n.id; await loadViews(); apply(views.find(x => x.id === n.id)?.state || {}); save(); say(`Made "${"Copy of " + v.name}", only you can see it.`); } catch (err) { say("Couldn't duplicate it: " + err.message); } });
        act("share", async () => { try { await cfg.views.save({ ...v, shared: !v.shared }); closePop(); await loadViews(); say(v.shared ? "Only you can see it now." : "The team can see it now."); } catch (err) { say("Couldn't change it: " + err.message); } });
        act("tab", async () => { const on = !isTab(v); try { await cfg.views.tab(v.id, on); closePop(); if (!on && v.id === viewId) useView(""); await loadViews(); say(on ? `"${v.name}" is one of your tabs now.` : `Removed "${v.name}" from your tabs. It's still in All views.`); } catch (err) { say("Couldn't change it: " + err.message); } });
        act("pin", async () => { const on = !cfg.views.isPinned(v.id); try { await cfg.views.pin(v.id, on); closePop(); say(on ? `Pinned "${v.name}" to the sidebar.` : `Unpinned "${v.name}".`); } catch (err) { say("Couldn't change the pin: " + err.message); } });
        act("del", e => { e.target.outerHTML = `<div class="pane"><p>Delete the "${esc(v.name)}" view${team ? " for the whole team" : v.shared ? " (the team uses it too)" : ""}? This can't be undone. No data is touched.${team ? " To hide it just for you, use Remove from my tabs instead." : ""}</p><div class="row"><button class="btn sm" data-yes style="color:var(--bad)">Delete the view</button><button class="btn sm" data-no>Keep it</button></div></div>`;
          p.querySelector("[data-no]").onclick = closePop;
          p.querySelector("[data-yes]").onclick = async () => { try { await cfg.views.remove(v.id); closePop(); if (v.id === viewId) { viewId = ""; apply({}); } await loadViews(); save(); say("Deleted the view."); } catch (err) { say("Couldn't delete it: " + err.message); } }; });
      }, at);
    }
    // Switching views keeps the person's own layout for the first tab: it's put aside when they pick a view and comes back after.
    let defSt = null;
    function useView(id){
      if (id === viewId) return;
      if (!viewId) defSt = snap();
      viewId = id; const v = views.find(x => x.id === id);
      // v8.04 (Opus test B13): the first tab ("All contacts") is the person's own layout, never a view's filters
      if (v) apply(v.state); else { apply({ ...(defSt || {}), filters: [], conj: "and" }); defSt = null; }
      rowSel.clear(); save(); paint();
    }
    const ACT = { filter: filterPop, sort: sortPop, group: groupPop, fields: fieldsPop, colors: colorsPop, height: heightPop, views: viewsPop,
      mode: () => { st.mode = st.mode === "board" ? "grid" : "board"; if (!st.boardKey) st.boardKey = boardCols()[0]?.key || ""; full(); save(); }, find: findPop, export: exportPop, undo: doUndo, redo: doRedo, help: helpPop, more: morePop };
    // A toolbar button to anchor a pop-up on; in the one-line toolbar the tools under "…" anchor on "…".
    const anchor = t => $bar.querySelector(`[data-t="${t}"]`) || $bar.querySelector('[data-t="more"]') || $bar;
    function morePop(b){
      const k = st.colors.length;
      const items = [canGroup() && ["group", `▤ Group${st.group && byKey[st.group] ? `: ${esc(byKey[st.group].label)}` : ""}`], ["colors", `◐ Colors${k ? ` (${k})` : ""}`],
        ["height", `↕ Row height: ${HEIGHT_NAMES[st.rowH] || "standard"}`],
        boardCols().length && !srvOn && ["mode", st.mode === "board" ? "▦ Back to the sheet" : "▥ Board (cards in lanes)"],
        canFind() && ["find", `⌕ Find &amp; replace <kbd>${MOD}+Shift+F</kbd>`], ["export", "⤓ Export"],
        ["undo", `↶ Undo <kbd>${MOD}+Z</kbd>`, !undo.length], ["redo", `↷ Redo <kbd>${MOD}+Shift+Z</kbd>`, !redo.length]].filter(Boolean);
      pop(b, items.map(([t, l, off]) => `<button class="mi" data-mt="${t}" ${off ? "disabled" : ""}>${l}</button>`).join(""), p => {
        p.querySelectorAll("[data-mt]").forEach(x => x.onclick = () => { const t = x.dataset.mt; closePop(); ACT[t](b); }); });
    }
    // cfg.bulk may be a function of the current saved view (v6.21): each stage view shows that stage's actions.
    const bulkList = () => (typeof cfg.bulk === "function" ? cfg.bulk(views.find(v => v.id === viewId) || null) : cfg.bulk) || [];
    function bulkBar(){
      const n = [...rowSel].filter(k => data.some(r => rk(r) === k)).length;
      // v8.04 (Opus test P1): over the toolbar, not above the rows, so ticking a box never pushes the rows down
      if (n) { $bulk.style.top = $bar.offsetTop + "px"; $bulk.style.minHeight = $bar.offsetHeight + "px"; }
      // cfg.bulkAlways (v6.97, Kyle Tue 24 Nov 2026: "a qualify button that would be grayed out unless a checkbox was clicked"):
      // the action buttons always show; each button's off(rows) returns why it can't run now (hover shows it, a click says it).
      if (cfg.bulkAlways) {
        // v7.9 (Kyle, Wed 2 Dec 2026: "this doesn't seem like a normal UI"): like Gmail / HubSpot / Airtable, the bar appears only
        // once a row is ticked; a button that doesn't apply to the ticked rows shows greyed, with why on hover.
        $bulk.hidden = !n; if (!n) return;
        const rows = selectedRows(), offOf = b => b.off ? b.off(rows) || "" : "";
        const L = bulkList();
        $bulk.innerHTML = `<b class="sh-bn">${n.toLocaleString()} selected</b>
          ${L.map((b,i) => { if (b.toggle) return `<label class="sh-tog"><input type="checkbox" data-bt="${i}" ${b.toggle.get() ? "checked" : ""}> ${esc(b.toggle.label(rows))}</label>`;   // v7.37: a choice that goes with the button before it
            const why = offOf(b); return `<button class="btn sm ${i===0?"primary":""}" data-bh="${i}" ${why ? `aria-disabled="true" title="${esc(why)}"` : b.tip ? `title="${esc(b.tip)}"` : ""}>${esc(b.label)}</button>`; }).join("")}
          <button class="btn sm" data-b="clear">Clear selection</button>`;
        $bulk.querySelector('[data-b="clear"]')?.addEventListener("click", () => { rowSel.clear(); paint(); });
        $bulk.querySelectorAll("[data-bt]").forEach(x => x.onchange = () => L[+x.dataset.bt].toggle.set(x.checked));
        $bulk.querySelectorAll("[data-bh]").forEach(x => x.onclick = () => { const b = L[+x.dataset.bh], why = offOf(b);
          if (why) { say(why); return; } b.run(selectedRows()); });
        return;
      }
      $bulk.hidden = !n; if (!n) return;
      const every = srvOn && !sgOn() && n === data.length && (srv.total || 0) > data.length, all = allOn();
      // v8.26 (Workbench II batch 3, PDF p. 21): the count says its scope: the rows ticked here, or every row that matches
      $bulk.innerHTML = `<b class="sh-bn">${all ? `All ${srv.total.toLocaleString()} matching selected` : `${n.toLocaleString()} selected`}</b>${srvOn && !all && (srv.total || 0) > n ? `<span class="sh-bscope">of ${srv.total.toLocaleString()} matching</span>` : ""}
        ${every && !all ? `<button class="btn sm" data-b="allm">Select all ${srv.total.toLocaleString()} that match</button>` : ""}
        ${bulkList().map((b,i) => `<button class="btn sm ${i===0?"primary":""}" data-bh="${i}">${esc(b.label)}</button>`).join("")}
        ${cols.some(c => c.editable && c.bulkSet !== false) ? `<button class="btn sm" data-b="set">Change a field for all ${n}</button>` : ""}
        <button class="btn sm" data-b="copy">Copy rows</button><button class="btn sm" data-b="export">Export selected</button>
        <button class="btn sm" data-b="clear">Clear selection</button>`;
      $bulk.querySelector('[data-b="set"]')?.addEventListener("click", e => setFieldPop(e.target));
      $bulk.querySelector('[data-b="allm"]')?.addEventListener("click", () => { srv.allSig = srv.sig; paint(); });
      $bulk.querySelector('[data-b="copy"]').onclick = async () => { const rows = await bulkRows(); copyText(rowsToTSV(rows, vc)); say(`Copied ${rows.length} rows. Paste them into Google Sheets or Excel.`); };
      $bulk.querySelector('[data-b="export"]').onclick = e => exportPop(e.target, true);
      $bulk.querySelector('[data-b="clear"]').onclick = () => { rowSel.clear(); paint(); };
      $bulk.querySelectorAll("[data-bh]").forEach(b => b.onclick = async () => { const x = bulkList()[+b.dataset.bh]; if (x.ask) return askPop(b, x); x.run(await bulkRows()); });
    }
    // v7.65: a bulk action that needs one value first (Set owner, Add tag, Remove tag)
    function askPop(btn, b){
      const rows = selectedRows(), nAll = allOn() ? srv.total : rows.length, a = b.ask, o = (typeof a.options === "function" ? a.options(rows) : a.options || []).map(x => x && typeof x === "object" ? { v:x.value, l:String(x.label ?? x.value) } : { v:x, l:String(x) });
      const dl = "sh-ask-" + Math.random().toString(36).slice(2);
      pop(btn, `<h4>${esc(a.title || b.label)}</h4><div class="pane">${a.type === "select"
          ? `<select data-in>${a.empty ? `<option value="">${esc(a.empty)}</option>` : ""}${o.map(x => `<option value="${esc(x.v)}">${esc(x.l)}</option>`).join("")}</select>`
          : `<input type="text" data-in list="${dl}" placeholder="${esc(a.placeholder || "")}" maxlength="60"><datalist id="${dl}">${o.map(x => `<option value="${esc(x.v)}">`).join("")}</datalist>`}
        <div class="row"><button class="btn sm primary" data-go>${esc((a.go || b.label) + " · " + nAll.toLocaleString())}</button></div></div>`, p => {
        const inp = p.querySelector("[data-in]"), go = async () => { const v = inp.value.trim(); if (a.type !== "select" && !v) return inp.focus();
          const val = a.type === "select" ? (o.find(x => String(x.v) === inp.value)?.v ?? null) : v; closePop(); await b.run(await bulkRows(), val); };
        p.querySelector("[data-go]").onclick = go; inp.onkeydown = e => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); go(); } else if (e.key === "Escape") closePop(); };
        setTimeout(() => inp.focus(), 0);
      });
    }
    function header(){
      const sortOf = k => st.sort.findIndex(s => s.key === k), filtered = k => st.filters.some(f => f.key === k);
      const bx = box(), all = vis.length && vis.every(r => rowSel.has(rk(r)));
      $head.innerHTML = `<div class="sh-hrow" style="width:${totalW}px"><div class="sh-g" style="width:${G}px;height:${HEAD}px"><input type="checkbox" data-all ${all?"checked":""} title="Select every row shown" aria-label="Select every row shown"></div>${vc.map((c, i) => {
        const si = sortOf(c.key), s = si >= 0 ? st.sort[si] : null;
        return `<div class="sh-h ${i<fz?"sh-fz":""} ${i===fz-1?"sh-fzlast":""} ${bx && bx.r0===0 && bx.r1===vis.length-1 && i>=bx.c0 && i<=bx.c1?"csel":""}" data-hc="${i}" style="width:${ws[i]}px;${i<fz?`left:${xs[i]}px;`:""}" title="${esc(c.hint || c.label)}${c.editable?"":" (read-only)"}">
          <span class="sh-hl" title="${esc(c.label)}">${esc(c.label)}</span>${s?`<span class="sh-hi">${s.dir==="asc"?"▲":"▼"}${st.sort.length>1?si+1:""}</span>`:""}${filtered(c.key)?`<span class="sh-hi" title="Filtered">⏷</span>`:""}
          <button class="sh-hm" data-hm="${i}" title="More for this column" aria-label="More for ${esc(c.label)}">▾</button><span class="sh-rz" data-rz="${i}" title="Drag to resize. Double-click to fit."></span></div>`; }).join("")}</div>`;
    }
    function summary(){
      // Off unless a sheet asks for it (Kyle, Thu 12 Nov 2026: not wanted on Vetting, then "We do not need this in all leads").
      if (!cfg.summary) { $sum.hidden = true; $sum.style.display = "none"; return; }
      $sum.style.width = totalW + "px";
      $sum.innerHTML = `<div class="sh-g" style="width:${G}px">${vis.length.toLocaleString()}</div>` + vc.map((c, i) => {
        const k = st.sums[c.key] || (NUMERIC(c.type) ? "sum" : "filled");
        return `<div class="sh-s ${i<fz?"sh-fz":""}" data-sc="${i}" style="width:${ws[i]}px;${i<fz?`left:${xs[i]}px;`:""}" title="Click to change what this shows">${k==="none"?"":esc(sumText(c, k))}</div>`; }).join("");
    }
    function sumText(c, k){
      const rows = vis, n = rows.length, f = rows.filter(r => !empty(c, r)).length;
      const nums = () => rows.map(r => val(c, r)).filter(v => v !== null && v !== undefined && v !== "" && !isNaN(+v)).map(Number);
      const fmtN = x => (Math.round(x * 100) / 100).toLocaleString();
      switch (k) {
        case "filled": return `${f.toLocaleString()} filled`;
        case "empty": return `${(n - f).toLocaleString()} empty`;
        case "unique": return `${new Set(rows.map(r => text(c, r).toLowerCase()).filter(Boolean)).size.toLocaleString()} unique`;
        case "pct": return n ? `${Math.round(f / n * 100)}% filled` : "";
        case "sum": { const a = nums(); return a.length ? `Sum ${fmtN(a.reduce((x,y)=>x+y,0))}` : ""; }
        case "avg": { const a = nums(); return a.length ? `Average ${fmtN(a.reduce((x,y)=>x+y,0) / a.length)}` : ""; }
        case "min": { const a = nums(); return a.length ? `Smallest ${fmtN(Math.min(...a))}` : ""; }
        case "max": { const a = nums(); return a.length ? `Largest ${fmtN(Math.max(...a))}` : ""; }
        case "checked": return `${rows.filter(r => val(c, r)).length.toLocaleString()} checked`;
        case "earliest": case "latest": { const d = rows.map(r => val(c, r)).filter(Boolean).map(String).sort(); return d.length ? (k === "earliest" ? "Earliest " : "Latest ") + fmtDate(k === "earliest" ? d[0] : d[d.length-1]) : ""; }
      }
      return "";
    }

    function display(c, row, q){
      if (c.html) return c.html(row);
      const v = val(c, row);
      const hl = s => { s = esc(s); if (!q) return s; const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig"); return s.replace(re, m => `<mark>${m}</mark>`); };
      if (v === null || v === undefined || v === "") return "";
      switch (c.type) {
        case "check": return `<span class="sh-chk ${v?"on":""}">${v?"✓":""}</span>`;
        case "url": { const s = String(v); return /^https?:\/\//i.test(s) ? `<a href="${esc(s)}" target="_blank" rel="noopener" title="${esc(s)}">${hl(s.replace(/^https?:\/\/(www\.)?/i, ""))}</a>` : hl(s); }
        case "email": return hl(String(v));
        case "select": { const l = text(c, row); return c.pill ? `<span class="pill ${esc(c.pill(v))}">${hl(l)}</span>` : hl(l); }
        case "multi": case "tags": return (Array.isArray(v) ? v : [v]).map(x => `<span class="sh-chip">${hl(x)}</span>`).join("");
        case "date": return esc(fmtDate(v));
        case "datetime": return esc(fmtTime(v));
        case "money": return isNaN(+v) ? hl(v) : "$" + (+v).toLocaleString();
        case "number": return isNaN(+v) ? hl(v) : (+v).toLocaleString();
        case "percent": return isNaN(+v) ? hl(v) : (+v).toLocaleString() + "%";
      }
      const s = text(c, row);
      if (/^https?:\/\/\S+$/i.test(s)) return `<a href="${esc(s)}" target="_blank" rel="noopener" title="${esc(s)}">${hl(s.replace(/^https?:\/\/(www\.)?/i, ""))}</a>`;
      return hl(s);
    }
    const ready = f => byKey[f.key] && (noValue(f.op) || (Array.isArray(f.value) ? f.value.length : f.value !== "" && f.value !== undefined && f.value !== null));
    function colorOf(row, where){ for (const k of st.colors) { if (!ready(k)) continue; if ((k.where || "row") !== where.w || (where.w === "cell" && k.key !== where.key)) continue; if (test(k, row)) return "k-" + k.color; } return ""; }

    // v8.26 (Workbench II batch 3; the brief's "Record opening"): the primary field (the name) carries a quiet ↗ that opens the
    // record, always visible and reachable with Tab. It does what double-clicking the name does (Kyle's decision, kept): the docked
    // pane on a sheet with one, otherwise the host's onOpen. Clicking the cell itself still only selects it, so editing a name never
    // opens the record by accident. cfg.openArrow: false turns it off.
    const primaryKey = () => cfg.openArrow === false || !(cfg.dock || cfg.onOpen) ? null : (cfg.openKey || cfg.columns[0]?.key || null);
    const openWord = cfg.dock ? "Open the record" : (cfg.openLabel || "Open the full record");
    const OR_SVG = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 11 11 5"/><path d="M6 5h5v5"/></svg>`;
    function openRec(r){ const row = vis[r]; if (!row) return; window.getSelection?.()?.removeAllRanges();
      if (cfg.dock) { const ci = vc.findIndex(c => c.key === primaryKey()); select(r, Math.max(0, ci)); openDrawer(row); } else cfg.onOpen?.(row); }
    function paint(){ cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); }
    function draw(){
      if (!root.isConnected) return destroy();
      if (st.mode === "board") return;
      const rh = RH(), top = Math.max(0, $sc.scrollTop - HEAD), h = $sc.clientHeight || 600;
      const i0 = Math.max(0, itemAt(top) - 6), i1 = Math.min(items.length, itemAt(top + h) + 7);
      $body.style.height = bodyH + "px"; $body.style.width = totalW + "px";
      const bx = box(), q = st.q.trim(), fb = fill && fillBox(), out = [], pk = primaryKey(), want = [];
      for (let ii = i0; ii < i1; ii++) {
        const it = items[ii], y = iy[ii], rh = ih[ii];
        if (it.type === "g") { const gid = it.id ?? it.label, shut = st.collapsed.includes(gid);
          out.push(`<div class="sh-grp" data-g="${esc(gid)}" role="button" tabindex="-1" aria-expanded="${!shut}" style="top:${y}px;height:${rh}px;width:${totalW}px"><span>${shut?"▸":"▾"} ${esc(it.col.label)}: ${esc(it.label)} <small>${it.n.toLocaleString()}</small></span></div>`); continue; }
        if (it.type === "m") { if (it.k !== null && !it.loading && !it.err) want.push(it.k);
          out.push(`<div class="sh-gmore" ${it.k !== null ? `data-gm="${esc(it.k)}"` : ""} style="top:${y}px;height:${rh}px;width:${totalW}px"><span>${it.note ? esc(it.note) : it.err ? `Couldn't load these rows. <u>Try again</u>` : `Loading ${Math.min(it.left, PAGE).toLocaleString()} more of ${it.left.toLocaleString()}…`}</span></div>`); continue; }
        const r = it.i, row = vis[r], key = rk(row), rs = rowSel.has(key);
        const rc = [cfg.rowClass?.(row) || "", colorOf(row, { w:"row" }), rs ? "rsel" : "", drawerRow !== null && key === drawerRow ? "sh-open" : ""].join(" ");
        let cells = `<div class="sh-g" style="width:${G}px;height:${rh}px"><input type="checkbox" data-rs="${r}" ${rs?"checked":""} aria-label="Select row"><span class="sh-n">${esc(cfg.rowNumber ? cfg.rowNumber(row) : r + 1)}</span><button class="sh-x" data-x="${r}" title="Expand this row (Space)" aria-label="Expand row">⤢</button></div>`;
        vc.forEach((c, i) => {
          const inSel = bx && r >= bx.r0 && r <= bx.r1 && i >= bx.c0 && i <= bx.c1, act = sel && sel.a.r === r && sel.a.c === i;
          const inFill = fb && r >= fb.r0 && r <= fb.r1 && i >= fb.c0 && i <= fb.c1 && !inSel;
          const ed = canEditCell(c, row), was = chg[key + "\u0001" + c.key];
          const cls = ["sh-c", i < fz ? "sh-fz" : "", i === fz-1 ? "sh-fzlast" : "", ed ? "" : "ro", NUMERIC(c.type) ? "num" : "", c.mono ? "mono" : "", (st.wrap.includes(c.key) || c.wrap) ? "wrap" : "",
            cfg.cellClass?.(row, c) || "", colorOf(row, { w:"cell", key:c.key }), was !== undefined ? "chg" : "", inSel ? "sel" : "", act ? "act" : "", inFill ? "fillx" : "",
            found && found.r === r && found.c === i ? "found" : ""].filter(Boolean).join(" ");
          const note = cfg.cellTip?.(row, c) || "";
          const tip = [note, was !== undefined ? `Was: ${was === "" || was === null || was === undefined ? "(empty)" : Array.isArray(was) ? was.join(", ") : was}` : text(c, row)].filter(Boolean).join("\n");
          const handle = bx && r === bx.r1 && i === bx.c1 && !editing ? `<i class="sh-fh" data-fh title="Drag to fill"></i>` : "";
          const orec = c.key === pk ? `<button type="button" class="sh-or" data-orec="${r}" aria-label="${esc(openWord)}: ${esc(text(c, row) || "this row")}" title="${esc(openWord)} (or double-click the name)">${OR_SVG}</button>` : "";
          cells += `<div class="${cls}${orec ? " sh-pc" : ""}" data-r="${r}" data-c="${i}" role="gridcell" style="width:${ws[i]}px;height:${rh}px;${i<fz?`left:${xs[i]}px;`:""}" title="${esc(String(tip).slice(0, 400))}"><span class="sh-t">${display(c, row, q)}</span>${orec}${handle}</div>`;
        });
        out.push(`<div class="sh-row ${r % 2 ? "z" : ""} ${rc}" data-ri="${r}" style="top:${y}px;height:${rh}px;width:${totalW}px">${cells}</div>`);
      }
      const anyF = st.q.trim() || st.filters.some(ready), noMatch = srvOn ? anyF : scoped.length;
      $body.innerHTML = out.join("") || (srvOn && srv.loading ? `<div class="sh-empty">Loading…</div>` : noMatch ? `<div class="sh-empty">No rows match. <button class="btn sm" data-clearall>Clear the search and filters</button></div>` : `<div class="sh-empty">${esc(cfg.empty || "Nothing here yet.")}</div>`);
      $body.querySelector("[data-clearall]")?.addEventListener("click", () => { st.q = ""; st.filters = []; full(); save(); });
      header(); summary(); bulkBar(); statusBar();
      root.classList.toggle("h-medium", st.rowH === "medium"); root.classList.toggle("h-tall", st.rowH === "tall" || st.rowH === "xtall"); root.classList.toggle("h-xtall", st.rowH === "xtall");
      if (editing) placeEditor();
      want.forEach(k => grpFetch(k));   // an open group's next rows, once its "more" line is on screen
    }
    function statusBar(){
      const bx = box(); let selTxt = "";
      if (bx && (bx.r1 > bx.r0 || bx.c1 > bx.c0)) {
        const nums = []; let n = 0;
        for (let r = bx.r0; r <= bx.r1; r++) for (let c = bx.c0; c <= bx.c1; c++) { n++; const v = val(vc[c], vis[r]); if (NUMERIC(vc[c].type) && v !== null && v !== "" && !isNaN(+v)) nums.push(+v); }
        selTxt = `${n.toLocaleString()} cells selected` + (nums.length ? ` · Sum ${nums.reduce((a,b)=>a+b,0).toLocaleString()} · Average ${(Math.round(nums.reduce((a,b)=>a+b,0)/nums.length*100)/100).toLocaleString()}` : "");
      } else if (sel && vc[sel.a.c] && vis[sel.a.r]) selTxt = `${esc(vc[sel.a.c].label)}${canEditCell(vc[sel.a.c], vis[sel.a.r]) ? "" : " (read-only)"}`;
      const vl = viewLabel(); if (vl !== lastLabel) { lastLabel = vl; cfg.onView?.(vl); }
      // v7.9 (Kyle, Wed 2 Dec 2026: "Maybe Total Rows - 21?"): the bar under the grid gives the row count, not the view's name again.
      const shownN = vis.length, totalN = scoped.length, rowsTxt = srvOn ? (srv.total === null || srv.resetting ? "Loading…" : `Total rows: ${srv.total.toLocaleString()}${sgOn() && grp.list ? ` in ${grp.count.toLocaleString()} group${grp.count === 1 ? "" : "s"}` : ""}`)
        : shownN !== totalN ? `Rows: ${shownN.toLocaleString()} of ${totalN.toLocaleString()}` : `Total rows: ${totalN.toLocaleString()}`;
      $status.innerHTML = `<span class="sh-vname">${rowsTxt}</span>${selTxt ? `<span>${selTxt}</span>` : ""}<span class="sh-saving ${statusErr?"err":""}">${busy ? "Saving…" : esc(statusMsg)}</span>`;
    }
    // The name of what's showing (v6.17): the saved view's name, or a short description of the filters and search.
    let lastLabel = null;
    // v8.20 (Workbench II batch 1): one filter in words ("Owner: Kyle"), also used by the kept-filter chips
    const filterText = f => { const c = byKey[f.key], L = c.label, vals = Array.isArray(f.value) ? f.value.map(v => v === "" ? "(empty)" : String(label(c, v) ?? v)) : [];
        switch (f.op) {
          case "any": return c.bare ? vals.join(" or ") : `${L}: ${vals.join(" or ")}`;
          case "none": return `${L}: not ${vals.join(" or ")}`;
          case "empty": return `${L} empty`; case "not_empty": return `${L} filled`;
          case "yes": return L; case "no": return `Not ${L.toLowerCase()}`;
        }
        const opl = ((OPS[opKindC(c)] || []).find(o => o[0] === f.op) || [, f.op])[1];
        return `${L} ${opl.replace(" … ", ` ${f.value} `)}${/…/.test(opl) ? "" : " " + f.value}`; };
    function describeView(){
      const cur = views.find(v => v.id === viewId), one = filterText;
      const fl = st.filters.filter(ready), q = st.q.trim();
      let s = cur ? cur.name : fl.map(one).join(st.conj === "or" ? " or " : " · ");
      if (q) s = (s ? s + " · " : "") + `“${q}”`;
      if (!s) s = cfg.allLabel || cfg.label || "All rows";
      return s.length > 70 ? s.slice(0, 68) + "…" : s;
    }
    function viewLabel(){ if (srvOn) return `${describeView()} · ${srv.total === null ? "…" : srv.total.toLocaleString()}`; const shown = vis.length, total = scoped.length; return `${describeView()} · ${shown !== total ? `${shown.toLocaleString()} of ${total.toLocaleString()}` : total.toLocaleString()}`; }
    function full(){ compute(); toolbar(); if (st.mode === "board") { $sc.hidden = true; $board.hidden = false; drawBoard(); statusBar(); } else { $sc.hidden = false; $board.hidden = true; draw(); } }

    // ---------- Edits ----------
    function parse(c, s){
      if (s === null || s === undefined) s = "";
      if (typeof s !== "string") return { v: s };
      const t = s.trim();
      switch (c.type) {
        case "number": case "money": { if (!t) return { v:null }; const n = +t.replace(/[$,\s]/g, ""); if (isNaN(n)) return { err:`"${t}" isn't a number` };
          // v8.09 (Fable test F10, P3): counts, ranks and amounts can't be below 0 (a column can allow it with signed: true), and a
          // number too big for the database is refused here in plain words
          if (n < 0 && !c.signed) return { err:`${c.label} can't be below 0` };
          if (Math.abs(n) > (c.type === "money" ? 1e9 : 2147483647)) return { err:`${t} is too big for ${c.label}` };
          return { v:n }; }
        case "check": return { v: /^(y|yes|true|1|x|✓|✔|on|checked)$/i.test(t) };
        case "select": { if (!t) return { v:null }; const o = opts(c).find(o => String(o.l).toLowerCase() === t.toLowerCase() || String(o.v).toLowerCase() === t.toLowerCase());
          return o ? { v:o.v } : c.allowNew ? { v:t } : { err:`"${t}" isn't one of the choices for ${c.label}` }; }
        case "multi": case "tags": return { v: t ? t.split(/[,\n;]+/).map(x => x.trim()).filter(Boolean) : [] };
        case "date": { if (!t) return { v:null }; let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return { v:`${m[1]}-${m[2].padStart(2,"0")}-${m[3].padStart(2,"0")}` };
          m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/); if (m) { const y = m[3].length === 2 ? "20" + m[3] : m[3]; return { v:`${y}-${m[1].padStart(2,"0")}-${m[2].padStart(2,"0")}` }; }
          const d = new Date(t); return isNaN(d) ? { err:`"${t}" isn't a date` } : { v: isoDay(d) }; }
        case "url": { if (!t) return { v:null };   // v8.09 (F10): a web link must be one (https:// is added when it's missing)
          let u = t; if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = "https://" + u.replace(/^\/+/, "");
          let p = null; try { p = new URL(u); } catch {}
          return p && /^https?:$/.test(p.protocol) && !/\s/.test(t) && /\.[a-z]{2,}$/i.test(p.hostname) ? { v:u } : { err:`"${t}" isn't a web link` }; }
        case "email": { if (!t) return { v:null }; const e = t.replace(/^mailto:/i, ""); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || c.loose ? { v: c.loose ? t : e.toLowerCase() } : { err:`"${t}" isn't an email address` }; }
        default: return { v: t === "" ? (c.blank ?? null) : (c.type === "long" ? s : t) };
      }
    }
    const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null) || ((a ?? "") === "" && (b ?? "") === "");
    async function commit(list, { raw = false, quiet = false, tag = "" } = {}){
      const out = [], errs = [];
      list.forEach(({ row, key, value, raw: rawOne }) => {
        const c = byKey[key]; if (!c || !row || !canEditCell(c, row)) return;
        const p = raw || rawOne ? { v: value } : parse(c, value);
        if (p.err) return errs.push(p.err);
        if (!p.err && c.validate) { const e = c.validate(p.v, row); if (e) return errs.push(e); }
        const old = val(c, row); if (same(old, p.v)) return;
        out.push({ row, rk: rk(row), key, old, value: p.v });
      });
      if (errs.length) { say(errs.length > 1 ? `${errs[0]} (and ${errs.length - 1} more). Those cells weren't changed.` : `${errs[0]}. Not changed.`); }
      if (!out.length) return false;
      return run(out, tag);
    }
    // Saves run one after another, so a second edit to a row never races the first.
    let queue = Promise.resolve();
    function run(changes, tag){ busy++; statusBar(); const p = queue.then(() => run1(changes, tag)); queue = p.catch(() => {}); return p; }
    async function run1(changes, tag){
      changes.forEach(ch => { const fresh = data.find(r => rk(r) === ch.rk); if (fresh) ch.row = fresh; }); statusErr = false; statusBar();
      try { await cfg.onEdit(changes);
        changes.forEach(ch => { const k = ch.rk + "\u0001" + ch.key; if (!(k in chg)) chg[k] = ch.old; else if (same(chg[k], ch.value)) delete chg[k]; });
        if (tag !== "undo" && tag !== "redo") { undo.push(changes); if (undo.length > 200) undo.shift(); redo = []; }
        statusMsg = `Saved ${changes.length === 1 ? "1 change" : changes.length.toLocaleString() + " changes"} · ${new Date().toLocaleTimeString([], { hour:"numeric", minute:"2-digit" })}`; return true;
      } catch (e) { statusErr = true; statusMsg = "Not saved: " + (e.message || e); say("Not saved: " + (e.message || e)); return false; }
      finally { busy--; toolbar(); paint(); }
    }
    async function doUndo(){ const b = undo.pop(); if (!b) return; const back = b.map(ch => ({ ...ch, row: data.find(r => rk(r) === ch.rk), old: ch.value, value: ch.old })).filter(ch => ch.row);
      if (await run(back, "undo")) { redo.push(b); say(`Undone (${b.length === 1 ? "1 change" : b.length + " changes"}).`); } else undo.push(b); toolbar(); }
    async function doRedo(){ const b = redo.pop(); if (!b) return; const fwd = b.map(ch => ({ ...ch, row: data.find(r => rk(r) === ch.rk) })).filter(ch => ch.row);
      if (await run(fwd, "redo")) { undo.push(b); say("Redone."); } else redo.push(b); toolbar(); }

    // ---------- Cell editor ----------
    function cellBox(r, c){ const ii = itemOf[r], y = HEAD + iy[ii], left = c < fz ? xs[c] + $sc.scrollLeft : xs[c]; return { x:left, y, w:ws[c], h:ih[ii] }; }
    function placeEditor(){ if (!editing) return; const b = cellBox(editing.r, editing.c), el = editing.el;
      el.style.left = b.x + "px"; el.style.top = b.y + "px"; el.style.minWidth = b.w + "px"; if (el.tagName !== "DIV") el.style.width = Math.max(b.w, editing.wide || 0) + "px"; }
    function startEdit(seed){
      if (!sel || editing) return; const r = sel.a.r, c = sel.a.c, col = vc[c], row = vis[r];
      if (!canEditCell(col, row)) { if (!peekCell(r, c)) say(`${col.label} can't be changed here.`); return; }
      if (col.type === "check") { commit([{ row, key: col.key, value: !val(col, row) }], { raw:true }); return; }
      scrollTo(r, c);
      if (col.type === "select") return pickEditor(r, c, seed);
      if (col.type === "tags") return tagEditor(r, c, seed);
      const long = col.type === "long" || col.long || col.type === "multi" || col.type === "tags" || !["short", "compact"].includes(st.rowH);
      const el = document.createElement(long ? "textarea" : "input"); el.className = "sh-ed";
      if (!long) el.type = col.type === "date" ? "date" : NUMERIC(col.type) ? "text" : "text";
      const cur = col.type === "multi" ? (val(col, row) || []).join(", ") : col.type === "date" ? (val(col, row) || "") : text(col, row);
      el.value = seed !== undefined ? seed : cur; if (long) el.rows = Math.max(2, Math.min(8, String(el.value).split("\n").length + 1));
      editing = { r, c, el, wide: long ? Math.max(ws[c], 320) : Math.max(ws[c], 200) }; $sc.appendChild(el); placeEditor(); el.focus();
      if (col.type !== "date") { try { el.setSelectionRange(el.value.length, el.value.length); } catch {} }
      const done = (move) => { if (!editing || editing.el !== el) return; const v = el.value; editing = null; el.remove(); $sc.focus({ preventScroll:true });
        if (move !== "cancel") commit([{ row, key: col.key, value: v }]); if (move && move !== "cancel") moveBy(move === "down" ? 1 : move === "up" ? -1 : 0, move === "right" ? 1 : move === "left" ? -1 : 0, false); else paint(); };
      el.onkeydown = e => { e.stopPropagation();
        if (e.key === "Escape") { e.preventDefault(); done("cancel"); }
        else if (e.key === "Enter" && !(long && (e.altKey || e.shiftKey))) { e.preventDefault(); done(e.shiftKey ? "up" : "down"); }
        else if (e.key === "Tab") { e.preventDefault(); done(e.shiftKey ? "left" : "right"); } };
      el.onblur = () => setTimeout(() => done(), 0);
    }
    // v8.16 (Kyle, Tue 15 Dec 2026: clicking a read-only list cell "doesn't show more offers or open up into anything"): a cell that
    // can't be changed opens a read-only box with its whole value (every tag, the full text); Esc, a click outside or Enter closes it.
    function peekCell(r, c){
      const col = vc[c], row = vis[r], v = val(col, row);
      if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length) || col.type === "check") return false;
      scrollTo(r, c);
      const el = document.createElement("div"); el.className = "sh-peek"; el.tabIndex = -1;
      const items = Array.isArray(v) ? v : null;
      el.innerHTML = `<div class="sh-peek-h">${esc(col.label)}${items ? ` <small>${items.length}</small>` : ""} <span class="muted">· read-only</span></div>`
        + (items ? `<div class="sh-peek-b">${items.map(x => `<span class="sh-chip">${esc(x)}</span>`).join("")}</div>` : `<div class="sh-peek-b sh-peek-t">${esc(text(col, row))}</div>`);
      editing = { r, c, el, wide: Math.max(ws[c], 320) }; $sc.appendChild(el); placeEditor(); el.style.width = Math.max(ws[c], 320) + "px"; el.focus({ preventScroll:true });
      const done = () => { if (!editing || editing.el !== el) return; editing = null; el.remove(); $sc.focus({ preventScroll:true }); paint(); };
      el.onkeydown = e => { e.stopPropagation(); if (["Escape", "Enter", "Tab"].includes(e.key)) { e.preventDefault(); done(); } };
      el.onblur = () => setTimeout(done, 0);
      return true;
    }
    function pickEditor(r, c, seed){
      const col = vc[c], row = vis[r], o = opts(col), cur = val(col, row);
      const el = document.createElement("div"); el.className = "sh-pick";
      el.innerHTML = `<input placeholder="Type to find a choice" value="${esc(seed || "")}"><ul role="listbox"></ul>`;
      editing = { r, c, el }; $sc.appendChild(el); placeEditor();
      // v8.04 (Opus test P4): in a sheet of one or two rows the choices were cut off; the sheet grows while the list is open
      const grow = () => { const need = el.offsetTop + el.offsetHeight + 8 - $sc.scrollTop; if (need > $sc.clientHeight) $sc.style.minHeight = need + "px"; };
      const inp = el.querySelector("input"), ul = el.querySelector("ul"); let hi = 0, list = [];
      const drawL = () => { const t = inp.value.trim().toLowerCase(); list = [{ v:null, l:"(empty)" }, ...o].filter(x => !t || x.l.toLowerCase().includes(t));
        hi = Math.min(hi, Math.max(0, list.length-1));
        ul.innerHTML = list.map((x, i) => `<li data-i="${i}" class="${i===hi?"on":""} ${same(x.v, cur)?"cur":""}">${esc(x.l)}</li>`).join("") || `<li class="muted">No match</li>`;
        ul.children[hi]?.scrollIntoView({ block:"nearest" }); };
      const done = (pick, move) => { if (!editing || editing.el !== el) return; editing = null; el.remove(); $sc.style.minHeight = ""; $sc.focus({ preventScroll:true });
        if (pick) commit([{ row, key: col.key, value: pick.v }], { raw:true }); if (move) moveBy(move, 0, false); else paint(); };
      inp.oninput = () => { hi = 0; drawL(); if (inp.value.trim() && list.length > 1 && list[0].v === null) { hi = 1; drawL(); } };
      inp.onkeydown = e => { e.stopPropagation();
        if (e.key === "ArrowDown") { e.preventDefault(); hi = Math.min(list.length-1, hi+1); drawL(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); hi = Math.max(0, hi-1); drawL(); }
        else if (e.key === "Enter") { e.preventDefault(); done(list[hi], 1); }
        else if (e.key === "Tab") { e.preventDefault(); done(list[hi]); moveBy(0, e.shiftKey ? -1 : 1, false); }
        else if (e.key === "Escape") { e.preventDefault(); done(null); } };
      ul.onmousedown = e => { const li = e.target.closest("li[data-i]"); if (!li) return; e.preventDefault(); done(list[+li.dataset.i]); };
      inp.onblur = () => setTimeout(() => done(null), 0);
      drawL(); if (seed) inp.oninput(); else { hi = Math.max(0, list.findIndex(x => same(x.v, cur))); drawL(); } grow(); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length);
    }

    // v7.65: tags as chips with type-ahead. Enter adds the highlighted (or typed) tag; Enter on an empty box saves; Tab saves and
    // moves right; Backspace on an empty box removes the last chip; Esc cancels.
    function tagEditor(r, c, seed){
      const col = vc[c], row = vis[r], start = [...(val(col, row) || [])]; let cur = [...start], hi = 0, list = [];
      const el = document.createElement("div"); el.className = "sh-pick sh-taged";
      el.innerHTML = `<div class="sh-tchips"></div><input placeholder="Add a tag" value="${esc(seed || "")}" maxlength="60" aria-label="${esc(col.label)}"><ul role="listbox"></ul>`;
      editing = { r, c, el }; $sc.appendChild(el); placeEditor();
      const inp = el.querySelector("input"), ul = el.querySelector("ul"), box = el.querySelector(".sh-tchips");
      const has = t => cur.some(x => x.toLowerCase() === t.toLowerCase());
      const drawC = () => { box.innerHTML = cur.map((t, i) => `<span class="sh-chip">${esc(t)}<button type="button" data-rm="${i}" aria-label="Remove ${esc(t)}">×</button></span>`).join(""); placeEditor(); };
      const drawL = () => { const t = inp.value.trim(), tl = t.toLowerCase();
        list = opts(col).map(x => x.l).filter(x => !has(x) && (!tl || x.toLowerCase().includes(tl))).slice(0, 50).map(x => ({ v:x, l:x }));
        if (t && col.create && !has(t) && !opts(col).some(x => x.l.toLowerCase() === tl)) list.push({ v:t, l:`Add “${t}”`, add:true });
        hi = Math.min(hi, Math.max(0, list.length - 1));
        ul.innerHTML = list.map((x, i) => `<li data-i="${i}" class="${i===hi?"on":""}">${esc(x.l)}</li>`).join("");
        ul.children[hi]?.scrollIntoView({ block:"nearest" }); };
      const add = x => { if (!x) return; const t = String(x.v).replace(/\s+/g, " ").trim().slice(0, 60); if (t && !has(t)) cur.push(t); inp.value = ""; hi = 0; drawC(); drawL(); };
      const done = (save, move) => { if (!editing || editing.el !== el) return; editing = null; el.remove(); $sc.focus({ preventScroll:true });
        if (save && !same(cur, start)) commit([{ row, key: col.key, value: cur }], { raw:true }); if (move) moveBy(0, move, false); else paint(); };
      inp.oninput = () => { hi = 0; drawL(); };
      inp.onkeydown = e => { e.stopPropagation();
        if (e.key === "ArrowDown") { e.preventDefault(); hi = Math.min(list.length - 1, hi + 1); drawL(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); hi = Math.max(0, hi - 1); drawL(); }
        else if (e.key === "Enter") { e.preventDefault(); if (inp.value.trim()) add(list[hi] || (col.create ? { v: inp.value } : null)); else done(true); }
        else if (e.key === "Tab") { e.preventDefault(); if (inp.value.trim() && list[hi]) add(list[hi]); done(true, e.shiftKey ? -1 : 1); }
        else if (e.key === "Escape") { e.preventDefault(); done(false); }
        else if (e.key === "Backspace" && !inp.value && cur.length) { cur.pop(); drawC(); drawL(); } };
      el.onmousedown = e => { const li = e.target.closest("li[data-i]"), rm = e.target.closest("[data-rm]");
        if (li) { e.preventDefault(); add(list[+li.dataset.i]); } else if (rm) { e.preventDefault(); cur.splice(+rm.dataset.rm, 1); drawC(); drawL(); }
        else if (e.target !== inp) e.preventDefault(); };
      inp.onblur = () => setTimeout(() => { if (!el.contains(document.activeElement)) done(true); }, 0);
      drawC(); drawL(); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length);
    }

    // ---------- Selection and moving ----------
    function scrollTo(r, c){
      const ii = itemOf[r]; if (ii === undefined) return; const rh = ih[ii], y = iy[ii], vh = $sc.clientHeight - HEAD - SUM;
      if (y < $sc.scrollTop) $sc.scrollTop = y; else if (y + rh > $sc.scrollTop + vh) $sc.scrollTop = y + rh - vh;
      if (c !== undefined && c >= fz) { const fzW = fz ? xs[fz-1] + ws[fz-1] : G, x = xs[c], w = ws[c];
        if (x - fzW < $sc.scrollLeft) $sc.scrollLeft = x - fzW; else if (x + w > $sc.scrollLeft + $sc.clientWidth) $sc.scrollLeft = x + w - $sc.clientWidth; }
    }
    function select(r, c, extend){ if (!vis.length || !vc.length) return; r = Math.max(0, Math.min(vis.length-1, r)); c = Math.max(0, Math.min(vc.length-1, c));
      if (extend && sel) sel.f = { r, c }; else sel = { a:{ r, c }, f:{ r, c } }; found = null; remember(); scrollTo(extend ? r : r, c); paint();
      if (!extend) cfg.onCursor?.(vis[r]); }   // v7.18: the page can time how long a row was under the cursor
    function moveBy(dr, dc, extend){ if (!sel) return select(0, 0); const p = extend ? sel.f : sel.a; select(p.r + dr, p.c + dc, extend); }

    function rangeText(bx){ const lines = []; for (let r = bx.r0; r <= bx.r1; r++) { const a = []; for (let c = bx.c0; c <= bx.c1; c++) a.push(tsvCell(text(vc[c], vis[r]))); lines.push(a.join("\t")); } return lines.join("\n"); }
    const rowsToTSV = (rows, cs) => [cs.map(c => tsvCell(c.label)).join("\t"), ...rows.map(r => cs.map(c => tsvCell(text(c, r))).join("\t"))].join("\n");
    async function copyText(t){ try { await navigator.clipboard.writeText(t); } catch { const ta = document.createElement("textarea"); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); } }
    function clearRange(){ const bx = box(); if (!bx) return; const list = [];
      for (let r = bx.r0; r <= bx.r1; r++) for (let c = bx.c0; c <= bx.c1; c++) { const col = vc[c]; list.push({ row: vis[r], key: col.key, value: col.type === "check" ? false : col.type === "multi" ? [] : null }); }
      commit(list, { raw:true }); }
    function pasteText(t){
      if (!sel) return; const grid = parseTSV(t).filter((r, i, a) => !(i === a.length - 1 && r.length === 1 && r[0] === "")); if (!grid.length) return;
      const bx = box(), list = [];
      if (grid.length === 1 && grid[0].length === 1 && (bx.r1 > bx.r0 || bx.c1 > bx.c0)) {   // one value into a range: fill it
        for (let r = bx.r0; r <= bx.r1; r++) for (let c = bx.c0; c <= bx.c1; c++) list.push({ row: vis[r], key: vc[c].key, value: grid[0][0] });
      } else {
        grid.forEach((line, dr) => line.forEach((v, dc) => { const r = bx.r0 + dr, c = bx.c0 + dc; if (vis[r] && vc[c]) list.push({ row: vis[r], key: vc[c].key, value: v }); }));
        const r1 = Math.min(vis.length-1, bx.r0 + grid.length - 1), c1 = Math.min(vc.length-1, bx.c0 + Math.max(...grid.map(l => l.length)) - 1);
        sel = { a:{ r:bx.r0, c:bx.c0 }, f:{ r:r1, c:c1 } }; remember();
        if (bx.r0 + grid.length > vis.length) say(`Only ${vis.length - bx.r0} of the ${grid.length} pasted rows fit; the rest were left off.`);
      }
      commit(list);
    }
    function fillDown(){ const bx = box(); if (!bx) return; const list = [];
      if (bx.r1 === bx.r0) { if (bx.r0 === 0) return; for (let c = bx.c0; c <= bx.c1; c++) list.push({ row: vis[bx.r0], key: vc[c].key, value: val(vc[c], vis[bx.r0 - 1]) }); }
      else for (let r = bx.r0 + 1; r <= bx.r1; r++) for (let c = bx.c0; c <= bx.c1; c++) list.push({ row: vis[r], key: vc[c].key, value: val(vc[c], vis[bx.r0]) });
      commit(list, { raw:true }); }
    function fillBox(){ const bx = box(); if (!fill || !bx) return null; const t = fill.to;
      if (t.r > bx.r1) return { r0: bx.r1 + 1, r1: t.r, c0: bx.c0, c1: bx.c1, dir:"down" };
      if (t.r < bx.r0) return { r0: t.r, r1: bx.r0 - 1, c0: bx.c0, c1: bx.c1, dir:"up" };
      if (t.c > bx.c1) return { r0: bx.r0, r1: bx.r1, c0: bx.c1 + 1, c1: t.c, dir:"right" };
      if (t.c < bx.c0) return { r0: bx.r0, r1: bx.r1, c0: t.c, c1: bx.c0 - 1, dir:"left" };
      return null; }
    function applyFill(){ const bx = box(), fb = fillBox(); fill = null; if (!fb) return paint(); const list = [], h = bx.r1 - bx.r0 + 1, w = bx.c1 - bx.c0 + 1;
      for (let r = fb.r0; r <= fb.r1; r++) for (let c = fb.c0; c <= fb.c1; c++) {
        const sr = fb.dir === "down" ? bx.r0 + (r - fb.r0) % h : fb.dir === "up" ? bx.r1 - (fb.r1 - r) % h : r;
        const sc = fb.dir === "right" ? bx.c0 + (c - fb.c0) % w : fb.dir === "left" ? bx.c1 - (fb.c1 - c) % w : c;
        const from = vc[sc], to = vc[c]; list.push({ row: vis[r], key: to.key, value: from === to ? val(from, vis[sr]) : text(from, vis[sr]), raw: from === to });
      }
      sel = { a:{ r: Math.min(bx.r0, fb.r0), c: Math.min(bx.c0, fb.c0) }, f:{ r: Math.max(bx.r1, fb.r1), c: Math.max(bx.c1, fb.c1) } }; remember();
      commit(list); paint(); }

    // ---------- Mouse ----------
    const cellAt = (x, y) => { const el = document.elementFromPoint(x, y)?.closest?.(".sh-c[data-r]"); return el && root.contains(el) ? { r: +el.dataset.r, c: +el.dataset.c } : null; };
    $sc.addEventListener("mousedown", e => {
      if (e.button !== 0) return;
      const t = e.target;
      if (t.closest(".sh-ed,.sh-pick,.sh-peek")) return;
      if (t.closest(".sh-rz")) return startResize(e, +t.closest(".sh-rz").dataset.rz);
      if (t.closest(".sh-hm")) { e.preventDefault(); return colMenu(t.closest(".sh-hm"), +t.closest(".sh-hm").dataset.hm); }
      const h = t.closest(".sh-h[data-hc]"); if (h) return startHeaderDrag(e, +h.dataset.hc);
      if (t.closest(".sh-s[data-sc]")) return sumMenu(t.closest(".sh-s"), +t.closest(".sh-s").dataset.sc);
      if (t.closest("[data-fh]")) { e.preventDefault(); const bx = box(); fill = { to:{ r: bx.r1, c: bx.c1 } }; drag = "fill"; return; }
      const gm = t.closest(".sh-gmore[data-gm]"); if (gm) { const gr = grp.rows.get(gm.dataset.gm); if (gr) gr.err = ""; grpFetch(gm.dataset.gm); return; }
      const g = t.closest(".sh-grp"); if (g) { const k = g.dataset.g; st.collapsed = st.collapsed.includes(k) ? st.collapsed.filter(x => x !== k) : [...st.collapsed, k]; compute(); paint(); save(); return; }
      if (t.closest("a,button,input,select,textarea,label")) return;   // links and the host's buttons in cells work as normal
      const c = t.closest(".sh-c[data-r]"); if (!c) return;
      e.preventDefault(); $sc.focus({ preventScroll:true });
      const r = +c.dataset.r, ci = +c.dataset.c;
      // v7.15: a double-click on a cell is caught here, not by "dblclick": the first click's repaint replaces the cell, and
      // the browser then never fires dblclick (Kyle, Fri 4 Dec: double-clicking a name after searching opened nothing).
      const now = Date.now();
      if (!e.shiftKey && lastDown && lastDown.r === r && lastDown.c === ci && now - lastDown.t < 500) { lastDown = null; cellDbl = now; cellDouble(r, ci); return; }
      lastDown = { r, c: ci, t: now };
      select(r, ci, e.shiftKey); drag = "sel";
    }, sig);
    let lastDown = null, cellDbl = 0;
    function cellDouble(r, ci){
      if (cfg.dock && vc[ci]?.key === (cfg.openKey || vc[0]?.key)) { window.getSelection?.()?.removeAllRanges(); select(r, ci); openDrawer(vis[r]); return; }
      if (cfg.onOpen && (cfg.openCols || []).includes(vc[ci]?.key)) { window.getSelection?.()?.removeAllRanges(); cfg.onOpen(vis[r]); return; }
      select(r, ci); startEdit();
    }
    // Double-click (v6.17): with a docked pane, the row number or the name cell opens the row in the pane; every other cell
    // edits as before (the name still edits with Enter, F2 or typing, or in the pane).
    $sc.addEventListener("dblclick", e => { const z = e.target.closest(".sh-rz"); if (z) { fitWidth(+z.dataset.rz); return; }
      if (Date.now() - cellDbl < 800 && e.target.closest(".sh-c[data-r]")) return;   // v7.15: mousedown already handled it
      if (cfg.dock && !e.target.closest("a,button,input")) { const g = e.target.closest(".sh-row .sh-g"), oc = e.target.closest(".sh-c[data-r]");
        if (g || (oc && vc[+oc.dataset.c]?.key === (cfg.openKey || vc[0]?.key))) { const r = g ? +g.closest(".sh-row").dataset.ri : +oc.dataset.r;
          window.getSelection?.()?.removeAllRanges(); select(r, oc ? +oc.dataset.c : 0); openDrawer(vis[r]); return; } }
      const c = e.target.closest(".sh-c[data-r]"); if (!c || e.target.closest("a,button")) return;
      if (cfg.onOpen && (cfg.openCols || []).includes(vc[+c.dataset.c]?.key)) { window.getSelection?.()?.removeAllRanges(); cfg.onOpen(vis[+c.dataset.r]); return; }   // v7.9
      select(+c.dataset.r, +c.dataset.c); startEdit(); }, sig);
    window.addEventListener("mousemove", e => {
      if (!drag) return; const p = cellAt(e.clientX, e.clientY);
      const rc = $sc.getBoundingClientRect(); if (e.clientY > rc.bottom - 24) $sc.scrollTop += 18; else if (e.clientY < rc.top + HEAD + 10) $sc.scrollTop -= 18;
      if (e.clientX > rc.right - 24) $sc.scrollLeft += 18; else if (e.clientX < rc.left + 30) $sc.scrollLeft -= 18;
      if (!p) return;
      if (drag === "sel") { if (sel.f.r !== p.r || sel.f.c !== p.c) { sel.f = p; remember(); paint(); } }
      else if (drag === "fill") { const bx = box(); const dr = p.r > bx.r1 ? p.r - bx.r1 : p.r < bx.r0 ? bx.r0 - p.r : 0, dcol = p.c > bx.c1 ? p.c - bx.c1 : p.c < bx.c0 ? bx.c0 - p.c : 0;
        fill.to = dr >= dcol ? { r: p.r, c: bx.c1 } : { r: bx.r1, c: p.c }; paint(); }
    }, sig);
    window.addEventListener("mouseup", () => { if (drag === "fill") applyFill(); drag = null; }, sig);
    $sc.addEventListener("click", e => {
      const cb = e.target.closest("[data-rs]"); if (cb) { const r = +cb.dataset.rs, k = rk(vis[r]);
        if (e.shiftKey && lastTick !== null && typeof lastTick === "number") { const [a, b] = [Math.min(lastTick, r), Math.max(lastTick, r)]; for (let i = a; i <= b; i++) rowSel.add(rk(vis[i])); }
        else cb.checked ? rowSel.add(k) : rowSel.delete(k); lastTick = r; paint(); return; }
      if (e.target.closest("[data-all]")) { const on = e.target.checked; vis.forEach(r => on ? rowSel.add(rk(r)) : rowSel.delete(rk(r))); paint(); return; }
      const x = e.target.closest("[data-x]"); if (x) { openDrawer(vis[+x.dataset.x]); return; }
      const o = e.target.closest("[data-orec]"); if (o) { e.preventDefault(); e.stopPropagation(); openRec(+o.dataset.orec); return; }
    }, sig);
    $sc.addEventListener("contextmenu", e => {
      const h = e.target.closest(".sh-h[data-hc]");   // right-click a heading: the column menu (wrap text, fit width, sort…)
      if (h) { e.preventDefault(); return colMenu(h.querySelector(".sh-hm") || h, +h.dataset.hc); }
      const c = e.target.closest(".sh-c[data-r]"); if (!c) return; e.preventDefault();
      const r = +c.dataset.r, ci = +c.dataset.c, bx = box(); if (!bx || r < bx.r0 || r > bx.r1 || ci < bx.c0 || ci > bx.c1) select(r, ci); cellMenu(e.clientX, e.clientY); }, sig);
    $sc.addEventListener("scroll", () => { paint(); srvMore(); }, { ...sig, passive:true });
    new ResizeObserver(() => paint()).observe($sc);

    function startResize(e, i){ e.preventDefault(); e.stopPropagation(); const x0 = e.clientX, w0 = ws[i], key = vc[i].key, h = e.target; h.classList.add("on");
      const mv = ev => { st.widths[key] = Math.max(50, Math.round(w0 + ev.clientX - x0)); compute(); draw(); };
      const up = () => { h.classList.remove("on"); removeEventListener("mousemove", mv); removeEventListener("mouseup", up); save(); };
      addEventListener("mousemove", mv); addEventListener("mouseup", up); }
    function fitWidth(i){ const c = vc[i], cv = document.createElement("canvas").getContext("2d"); cv.font = "13.5px " + getComputedStyle(root).fontFamily;
      let w = cv.measureText(c.label.toUpperCase()).width + 60; vis.slice(0, 400).forEach(r => { w = Math.max(w, cv.measureText(text(c, r)).width + 30); });
      st.widths[c.key] = Math.min(560, Math.max(60, Math.round(w))); compute(); paint(); save(); }
    function startHeaderDrag(e, i){
      e.preventDefault(); const x0 = e.clientX, shift = e.shiftKey; let moving = false, to = i;
      const hs = () => [...$head.querySelectorAll(".sh-h[data-hc]")];
      const mv = ev => { if (!moving && Math.abs(ev.clientX - x0) < 6) return; moving = true; hs()[i]?.classList.add("drag");
        hs().forEach(h => h.classList.remove("dropL","dropR")); const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".sh-h[data-hc]");
        if (el) { const j = +el.dataset.hc, rc = el.getBoundingClientRect(), right = ev.clientX > rc.left + rc.width / 2; to = right ? j + 1 : j; el.classList.add(right ? "dropR" : "dropL"); } };
      const up = () => { removeEventListener("mousemove", mv); removeEventListener("mouseup", up);
        if (!moving) { toggleSort(vc[i].key, shift); return; }
        const key = vc[i].key, target = vc[to]?.key; const o = st.order.filter(k => k !== key); const at = target ? o.indexOf(target) : o.length;
        if (to !== i && to !== i + 1) { o.splice(at < 0 ? o.length : at, 0, key); st.order = o; }
        full(); save(); };
      addEventListener("mousemove", mv); addEventListener("mouseup", up);
    }
    function toggleSort(key, add){ const cur = st.sort.find(s => s.key === key);
      if (!add) st.sort = !cur ? [{ key, dir:"asc" }] : cur.dir === "asc" ? [{ key, dir:"desc" }] : [];
      else { if (!cur) st.sort.push({ key, dir:"asc" }); else if (cur.dir === "asc") cur.dir = "desc"; else st.sort = st.sort.filter(s => s !== cur); }
      full(); save();
      const s = st.sort.find(x => x.key === key); say(s ? `Sorted by ${byKey[key].label}, ${s.dir === "asc" ? "A to Z (smallest first)" : "Z to A (largest first)"}.` : `${byKey[key].label} no longer sorts.`); }

    // ---------- Keyboard ----------
    $sc.addEventListener("keydown", e => {
      if (editing || e.target !== $sc) return;
      const m = e.metaKey || e.ctrlKey, k = e.key;
      if (m && (k === "z" || k === "Z")) { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
      if (m && k === "y") { e.preventDefault(); doRedo(); return; }
      if (m && k === "a") { e.preventDefault(); if (vis.length) { sel = { a:{ r:0, c:0 }, f:{ r: vis.length-1, c: vc.length-1 } }; remember(); paint(); } return; }
      if (m && k === "d") { e.preventDefault(); fillDown(); return; }
      if (m && e.shiftKey && (k === "f" || k === "F")) { e.preventDefault(); findPop(anchor("find")); return; }
      if (m && k === "f") { e.preventDefault(); $bar.querySelector(".sh-search").focus(); return; }
      if (m && (k === "c" || k === "x" || k === "v")) return;   // handled by the copy, cut and paste events
      if (!sel) { if (/^Arrow|Tab|Enter/.test(k)) { e.preventDefault(); select(0, 0); } return; }
      const page = Math.max(1, Math.floor(($sc.clientHeight - HEAD - SUM) / RH()) - 1);
      const moves = { ArrowUp:[-1,0], ArrowDown:[1,0], ArrowLeft:[0,-1], ArrowRight:[0,1] };
      if (moves[k]) { e.preventDefault(); const [dr, dc] = moves[k], p = e.shiftKey ? sel.f : sel.a;
        if (m) select(dr ? (dr > 0 ? vis.length-1 : 0) : p.r, dc ? (dc > 0 ? vc.length-1 : 0) : p.c, e.shiftKey); else moveBy(dr, dc, e.shiftKey); return; }
      if (k === "Tab") { e.preventDefault(); moveBy(0, e.shiftKey ? -1 : 1); return; }
      if (k === "PageDown" || k === "PageUp") { e.preventDefault(); moveBy(k === "PageDown" ? page : -page, 0, e.shiftKey); return; }
      if (k === "Home") { e.preventDefault(); m ? select(0, 0, e.shiftKey) : select(sel.a.r, 0, e.shiftKey); return; }
      if (k === "End") { e.preventDefault(); m ? select(vis.length-1, vc.length-1, e.shiftKey) : select(sel.a.r, vc.length-1, e.shiftKey); return; }
      if (k === "Enter" || k === "F2") { e.preventDefault(); if (e.shiftKey && k === "Enter") return moveBy(-1, 0); startEdit(); return; }
      if (k === "Escape") { e.preventDefault(); if (box().r1 !== box().r0 || box().c1 !== box().c0) { sel = { a: sel.a, f: { ...sel.a } }; remember(); paint(); } else if (rowSel.size) { rowSel.clear(); paint(); } return; }
      if (k === "Delete" || k === "Backspace") { e.preventDefault(); clearRange(); return; }
      if (k === " ") { e.preventDefault(); const col = vc[sel.a.c]; if (col.type === "check") startEdit(); else openDrawer(vis[sel.a.r]); return; }
      if (k === "?" ) { e.preventDefault(); helpPop(anchor("help")); return; }
      if (k.length === 1 && !m && !e.altKey) { e.preventDefault(); startEdit(k); }
    }, sig);
    const ours = () => root.isConnected && (document.activeElement === $sc) && !editing;
    document.addEventListener("copy", e => { if (!ours() || !sel) return; e.preventDefault(); const bx = box(); e.clipboardData.setData("text/plain", rangeText(bx));
      const n = (bx.r1-bx.r0+1)*(bx.c1-bx.c0+1); if (n > 1) say(`Copied ${n.toLocaleString()} cells.`); }, sig);
    document.addEventListener("cut", e => { if (!ours() || !sel) return; e.preventDefault(); e.clipboardData.setData("text/plain", rangeText(box())); clearRange(); }, sig);
    document.addEventListener("paste", e => { if (!ours() || !sel) return; e.preventDefault(); pasteText(e.clipboardData.getData("text/plain")); }, sig);

    // ---------- Pop-ups ----------
    let popEl = null;
    function pop(anchor, html, mount, at){
      closePop(); const p = document.createElement("div"); p.className = "sh-pop"; p.innerHTML = html; document.body.appendChild(p); popEl = p;
      // v7.73: the toolbar redraws when a filter is added (Filter -> Filter (1)), which removes the button this opened from; find the
      // new one, or keep the box where it is (Kyle's screenshot, Wed 9 Dec 2026: the filter box jumped to the top-left, under the top bar).
      const tkey = anchor?.dataset?.t;
      const place = () => { if (!at && anchor && !anchor.isConnected) { const a = tkey && root.querySelector(`[data-t="${tkey}"]`); if (a) anchor = a; else if (p.style.top) return; }
        const r = at ? { left: at.x, bottom: at.y, top: at.y } : anchor.getBoundingClientRect(), pw = p.offsetWidth, ph = p.offsetHeight;
        // v7.9: open below the button; go above only if it fits there without slipping under the app's top bar; otherwise stay
        // below and scroll inside (Kyle's screenshot, Wed 2 Dec 2026: the Group menu opened above and was cut off).
        const topMin = (document.querySelector("header.bar")?.getBoundingClientRect().bottom || 0) + 8;
        const below = innerHeight - 8 - (r.bottom + 4), above = (at ? at.y : r.top) - 4 - topMin;
        let x = Math.min(r.left, innerWidth - pw - 12), y = r.bottom + 4; p.style.maxHeight = "";
        if (ph > below && ph <= above) y = (at ? at.y : r.top) - ph - 4;
        else if (ph > below) { p.style.maxHeight = Math.max(160, below) + "px"; p.style.overflowY = "auto"; }
        p.style.left = Math.max(8, x) + "px"; p.style.top = y + "px"; };
      p.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); closePop(); $sc.focus({ preventScroll:true }); } });
      mount?.(p, place); place(); setTimeout(() => p.querySelector("input:not([type=checkbox]),select,button.mi")?.focus(), 0); return p;
    }
    function closePop(){ popEl?.remove(); popEl = null; }
    document.addEventListener("mousedown", e => { if (popEl && !popEl.contains(e.target) && !e.target.closest(".sh-tb,.sh-hm,[data-b],.sh-qc")) closePop(); }, sig);
    // v7.74 (Kyle, Wed 9 Dec 2026: organize the filter and column lists "like professional software does"): columns can carry a
    // group (cfg.groups gives the order); the pickers show them under group headings, with a search box for filters and columns.
    const grouped = () => cols.some(c => c.group);
    const RETIRED = "Retired";
    const gOf = c => c.retired ? RETIRED : (c.group || "Other");
    const groupOrder = () => [...new Set([...(cfg.groups || []), ...cols.filter(c => !c.retired).map(gOf)]), ...(cols.some(c => c.retired) ? [RETIRED] : [])];
    const inGroups = list => groupOrder().map(g => [g, list.filter(c => gOf(c) === g)]).filter(([, l]) => l.length);
    const colOpts = (cur, filter = () => true) => { const one = c => `<option value="${esc(c.key)}" ${c.key===cur?"selected":""}>${esc(c.label)}</option>`;
      const live = cols.filter(c => filter(c) && !c.retired), old = cols.filter(c => filter(c) && c.retired);
      return grouped() ? inGroups(cols.filter(filter)).map(([g, l]) => `<optgroup label="${esc(g)}">${l.map(one).join("")}</optgroup>`).join("")
        : live.map(one).join("") + (old.length ? `<optgroup label="${RETIRED} (old fields)">${old.map(one).join("")}</optgroup>` : ""); };
    // The searchable field list (filters): group headings, the current field marked
    const fieldList = (cur, filter = () => true) => `<input type="search" data-fq placeholder="Search fields" aria-label="Search fields"><div class="sh-fl" role="listbox">${
      inGroups(cols.filter(filter)).map(([g, l]) => `<div class="sh-fgh" data-g="${esc(g)}">${esc(g)}</div>${l.map(c => `<button type="button" class="mi${c.key===cur?" on":""}" data-pk="${esc(c.key)}" data-g="${esc(g)}" role="option" aria-selected="${c.key===cur}">${esc(c.label)}</button>`).join("")}`).join("")}</div>`;
    const fieldSearch = box => { const q = box.querySelector("[data-fq]").value.trim().toLowerCase();
      box.querySelectorAll("[data-pk]").forEach(b => b.hidden = !!q && !b.textContent.toLowerCase().includes(q) && !b.dataset.g.toLowerCase().includes(q));
      box.querySelectorAll(".sh-fgh").forEach(h => h.hidden = ![...box.querySelectorAll(`[data-pk][data-g="${CSS.escape(h.dataset.g)}"]`)].some(b => !b.hidden)); };

    function condEditor(list, onChange, { colors = false } = {}){
      return (p, place) => {
        let picking = null;   // the filter whose field list is open
        const draw = () => {
          const pane = p.querySelector(".conds");
          pane.innerHTML = list.map((f, i) => { const c = byKey[f.key] || cols[0], kind = opKindC(c);
            const ops = OPS[kind].map(([v, l]) => `<option value="${v}" ${v===f.op?"selected":""}>${esc(l)}</option>`).join("");
            let input = "";
            if (!noValue(f.op)) {
              if (kind === "select") { const chosen = f.value || [], many = opts(c).length > 15; input = `${many ? `<input type="search" data-os placeholder="Search ${esc(c.label)}" style="width:100%;margin-bottom:4px">` : ""}<div class="opts" ${many ? 'style="max-height:220px;overflow:auto"' : ""}>${[{ v:"", l:"(empty)" }, ...opts(c)].map(o => `<label class="chk"><input type="checkbox" data-ov="${esc(o.v ?? "")}" ${chosen.includes(o.v ?? "")?"checked":""}> ${esc(o.l)}</label>`).join("")}</div>`; }
              else if (kind === "date" && (f.op === "last" || f.op === "next" || f.op === "older")) input = `<input type="number" min="0" data-v value="${esc(f.value ?? 7)}" style="width:80px"> days`;
              else input = `<input ${kind==="date"?'type="date"':kind==="number"?'type="number"':'type="text"'} data-v value="${esc(f.value ?? "")}" placeholder="Value">`;
            }
            return `<div class="cond" data-i="${i}">${i ? (colors ? `<span class="hint">then</span>` : `<select data-conj ${i>1?"disabled":""}><option value="and" ${st.conj==="and"?"selected":""}>and</option><option value="or" ${st.conj==="or"?"selected":""}>or</option></select>`) : `<span class="hint">${colors ? "If" : "Where"}</span>`}
              ${grouped() ? `<button type="button" class="sh-fk" data-kb aria-expanded="${picking === i}" title="${esc(c.group || "")}">${c.group ? `<span class="sh-fg">${esc(c.group)} ›</span> ` : ""}${esc(c.label)} ▾</button>` : `<select data-k>${colOpts(c.key)}</select>`}<select data-op>${ops}</select>${input}
              ${colors ? `<span class="row">${COLORS.map(k => `<button class="sw k-${k} ${f.color===k?"on":""}" data-sw="${k}" title="${COLOR_NAMES[k]}" aria-label="${COLOR_NAMES[k]}"></button>`).join("")}</span><select data-where><option value="row" ${(f.where||"row")==="row"?"selected":""}>the row</option><option value="cell" ${f.where==="cell"?"selected":""}>just that cell</option></select>` : ""}
              <button class="x" data-del title="Remove">×</button>${picking === i ? `<div class="sh-fpick">${fieldList(c.key)}</div>` : ""}</div>`; }).join("") || `<p class="hint">${colors ? "No color rules yet." : "No filters yet. Every row shows."}</p>`;
          pane.querySelectorAll(".cond").forEach(el => { const f = list[+el.dataset.i];
            const setKey = k => { f.key = k; const c = byKey[f.key]; f.op = OPS[opKindC(c)][0][0]; f.value = opKindC(c) === "select" ? [] : ""; picking = null; draw(); onChange(); };
            el.querySelector("[data-k]")?.addEventListener("change", e => setKey(e.target.value));
            el.querySelector("[data-kb]")?.addEventListener("click", () => { picking = picking === +el.dataset.i ? null : +el.dataset.i; draw(); pane.querySelector("[data-fq]")?.focus(); });
            const fp = el.querySelector(".sh-fpick");
            if (fp) { fp.querySelector("[data-fq]").oninput = () => fieldSearch(fp);
              fp.querySelector("[data-fq]").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); const b = [...fp.querySelectorAll("[data-pk]")].find(b => !b.hidden); if (b) setKey(b.dataset.pk); } };
              fp.querySelectorAll("[data-pk]").forEach(b => b.onclick = () => setKey(b.dataset.pk));
              fp.querySelector(".on")?.scrollIntoView({ block: "nearest" }); }
            el.querySelector("[data-op]").onchange = e => { f.op = e.target.value; if ((f.op === "last" || f.op === "next" || f.op === "older") && !f.value) f.value = 7; draw(); onChange(); };
            el.querySelector("[data-v]")?.addEventListener("input", e => { f.value = e.target.value; onChange(); });
            el.querySelector("[data-os]")?.addEventListener("input", e => { const q = e.target.value.trim().toLowerCase(); el.querySelectorAll(".opts label").forEach(l => { l.style.display = !q || l.textContent.toLowerCase().includes(q) || l.querySelector("input").checked ? "" : "none"; }); });
            el.querySelectorAll("[data-ov]").forEach(b => b.onchange = () => { f.value = [...el.querySelectorAll("[data-ov]:checked")].map(x => { const v = x.dataset.ov; const o = opts(byKey[f.key]).find(o => String(o.v ?? "") === v); return o ? o.v : v; }); onChange(); });
            el.querySelector("[data-conj]")?.addEventListener("change", e => { st.conj = e.target.value; draw(); onChange(); });
            el.querySelectorAll("[data-sw]").forEach(b => b.onclick = () => { f.color = b.dataset.sw; draw(); onChange(); });
            el.querySelector("[data-where]")?.addEventListener("change", e => { f.where = e.target.value; onChange(); });
            el.querySelector("[data-del]").onclick = () => { list.splice(+el.dataset.i, 1); draw(); onChange(); };
          });
          place();
        };
        p.querySelector("[data-add]").onclick = () => { const c = (sel && vc[sel.a.c]) || vc[0] || cols[0]; list.push({ key: c.key, op: OPS[opKindC(c)][0][0], value: opKindC(c) === "select" ? [] : "", ...(colors ? { color: COLORS[list.length % COLORS.length], where:"row" } : {}) }); draw(); onChange(); };
        p.querySelector("[data-clear]")?.addEventListener("click", () => { list.splice(0); draw(); onChange(); });
        draw();
      };
    }
    function filterPop(b){ pop(b, `<h4>Filter rows</h4><div class="pane"><div class="conds"></div><div class="row"><button class="btn sm" data-add>+ Add a filter</button><button class="btn sm" data-clear>Clear all</button></div></div>`,
      condEditor(st.filters, () => { compute(); paint(); toolbar(); save(); })); }
    function colorsPop(b){ pop(b, `<h4>Color rows or cells</h4><div class="pane"><div class="conds"></div><div class="row"><button class="btn sm" data-add>+ Add a color rule</button><button class="btn sm" data-clear>Clear all</button></div></div>`,
      condEditor(st.colors, () => { paint(); toolbar(); save(); }, { colors:true })); }
    function sortPop(b){
      pop(b, `<h4>Sort rows</h4><div class="pane"><div class="srt"></div><div class="row"><button class="btn sm" data-add>+ Add a sort</button><button class="btn sm" data-clear>Clear</button></div></div>`, (p, place) => {
        const draw = () => { const el = p.querySelector(".srt");
          el.innerHTML = st.sort.map((s, i) => `<div class="cond" data-i="${i}"><span class="hint">${i ? "then by" : "Sort by"}</span><select data-k>${colOpts(s.key)}</select><select data-d><option value="asc" ${s.dir==="asc"?"selected":""}>A → Z, 1 → 9</option><option value="desc" ${s.dir==="desc"?"selected":""}>Z → A, 9 → 1</option></select>${i?`<button class="x" data-up title="Move up">↑</button>`:""}<button class="x" data-del title="Remove">×</button></div>`).join("") || `<p class="hint">Not sorted. Rows are in their original order.</p>`;
          el.querySelectorAll(".cond").forEach(c => { const s = st.sort[+c.dataset.i];
            c.querySelector("[data-k]").onchange = e => { s.key = e.target.value; go(); }; c.querySelector("[data-d]").onchange = e => { s.dir = e.target.value; go(); };
            c.querySelector("[data-up]")?.addEventListener("click", () => { const i = +c.dataset.i; [st.sort[i-1], st.sort[i]] = [st.sort[i], st.sort[i-1]]; go(); });
            c.querySelector("[data-del]").onclick = () => { st.sort.splice(+c.dataset.i, 1); go(); }; }); place(); };
        const go = () => { draw(); compute(); paint(); toolbar(); save(); };
        p.querySelector("[data-add]").onclick = () => { const used = st.sort.map(s => s.key); const c = vc.find(c => !used.includes(c.key)) || cols[0]; st.sort.push({ key:c.key, dir:"asc" }); go(); };
        p.querySelector("[data-clear]").onclick = () => { st.sort = []; go(); };
        draw(); });
    }
    function groupPop(b){
      pop(b, `<h4>Group rows</h4><div class="pane"><select data-g><option value="">Don't group</option>${colOpts(st.group, c => c.type !== "long")}</select>${st.group?`<div class="row"><button class="btn sm" data-all="0">Expand all</button><button class="btn sm" data-all="1">Collapse all</button></div>`:""}</div>`, p => {
        p.querySelector("[data-g]").onchange = e => { st.group = e.target.value; st.collapsed = []; full(); save(); groupPop(b); };
        p.querySelectorAll("[data-all]").forEach(x => x.onclick = () => { st.collapsed = x.dataset.all === "1" ? (sgOn() ? (grp.list || []).map(g => gId(g.k)) : [...new Set(data.map(r => text(byKey[st.group], r) || "(empty)"))]) : []; compute(); paint(); save(); });
      });
    }
    // v8.26 (Workbench II batch 3, PDF p. 19 "Columns & display"): row height and colours sit at the top of Columns, one click
    // each (they stay under "…" too). Hide/show, order (drag), widths (drag a heading's edge), frozen (a heading's menu) as before.
    const RH_SEG = [["compact","Compact"],["short","Standard"],["medium","Roomy"],["tall","Tall"],["xtall","Extra tall"]];
    const vsBlock = () => `<div class="sh-vs"><div class="sh-cl-h">Row height</div><div class="sh-seg" role="group" aria-label="Row height">${RH_SEG.map(([h, l]) =>
        `<button type="button" data-rh="${h}" aria-pressed="${st.rowH === h}">${l}</button>`).join("")}</div>
      <button type="button" class="sh-vsc" data-vcol>◐ Colour rules${st.colors.length ? ` (${st.colors.length})` : ""} <span class="hint">colour rows or cells by a rule</span></button></div><div class="sh-cl-h">Visible fields</div>`;
    const vsWire = p => { p.querySelectorAll("[data-rh]").forEach(x => x.onclick = () => { st.rowH = x.dataset.rh; compute(); paint(); toolbar(); save();
        p.querySelectorAll("[data-rh]").forEach(y => y.setAttribute("aria-pressed", String(y === x))); });
      p.querySelector("[data-vcol]").onclick = () => { closePop(); colorsPop(anchor("colors")); }; };
    function fieldsPop(b){
      if (grouped()) return fieldsPopGrouped(b);
      pop(b, `<h4>Columns &amp; display</h4><div class="pane">${vsBlock()}<input type="text" data-q placeholder="Find a column" aria-label="Find a column"><div class="row"><button class="btn sm" data-show>Show all</button><button class="btn sm" data-hide>Hide all</button></div><div class="opts fl" style="max-height:340px"></div></div>`, (p, place) => {
        const draw = () => { const q = p.querySelector("[data-q]").value.toLowerCase(); const el = p.querySelector(".fl");
          const hitc = st.order.map(k => byKey[k]).filter(c => c && c.label.toLowerCase().includes(q)), oldc = hitc.filter(c => c.retired);
          el.innerHTML = [...hitc.filter(c => !c.retired), ...oldc].map(c => `${c === oldc[0] ? `<div class="sh-fgh">${RETIRED} (old fields)</div>` : ""}<label class="chk" draggable="true" data-k="${esc(c.key)}"><span style="cursor:grab;color:var(--muted)">⠿</span><input type="checkbox" ${st.hidden.includes(c.key)?"":"checked"}> ${esc(c.label)}${c.editable?"":` <span class="hint">read-only</span>`}</label>`).join("");
          el.querySelectorAll("label[data-k]").forEach(l => { const k = l.dataset.k;
            l.querySelector("input").onchange = e => { st.hidden = e.target.checked ? st.hidden.filter(x => x !== k) : [...st.hidden, k]; full(); save(); };
            l.ondragstart = e => e.dataTransfer.setData("text/x-col", k); l.ondragover = e => e.preventDefault();
            l.ondrop = e => { e.preventDefault(); const from = e.dataTransfer.getData("text/x-col"); if (!from || from === k) return; const o = st.order.filter(x => x !== from); o.splice(o.indexOf(k), 0, from); st.order = o; full(); save(); draw(); }; });
          place(); };
        p.querySelector("[data-q]").oninput = draw; vsWire(p);
        p.querySelector("[data-show]").onclick = () => { st.hidden = []; full(); save(); draw(); };
        p.querySelector("[data-hide]").onclick = () => { st.hidden = cols.slice(1).map(c => c.key); full(); save(); draw(); };
        draw(); });
    }
    // v7.74: grouped like HubSpot's "Choose which columns you see": search, every field under its group to tick, and the shown
    // columns in their order on the right (drag to reorder, × to hide).
    function fieldsPopGrouped(b){
      pop(b, `<h4>Columns &amp; display</h4><div class="pane">${vsBlock()}<input type="search" data-q placeholder="Search columns" aria-label="Search columns"><div class="sh-cols2"><div><div class="sh-cl-h">All columns</div><div class="opts sh-fl" data-all style="max-height:360px"></div></div><div><div class="sh-cl-h">Shown <span data-n></span></div><div class="opts" data-shown style="max-height:360px"></div><div class="row"><button class="btn sm" data-hide>Hide all</button></div></div></div></div>`, (p, place) => {
        const draw = () => { const q = p.querySelector("[data-q]").value.trim().toLowerCase(), hit = c => !q || c.label.toLowerCase().includes(q) || (c.group || "").toLowerCase().includes(q);
          p.querySelector("[data-all]").innerHTML = inGroups(cols.filter(hit)).map(([g, l]) => `<div class="sh-fgh">${esc(g)}</div>${l.map(c => `<label class="chk" data-k="${esc(c.key)}"><input type="checkbox" ${st.hidden.includes(c.key)?"":"checked"} ${c === cols[0] ? "disabled" : ""}> ${esc(c.label)}</label>`).join("")}`).join("") || `<p class="hint">No column matches.</p>`;
          const shown = st.order.map(k => byKey[k]).filter(c => c && !st.hidden.includes(c.key));
          p.querySelector("[data-n]").textContent = `(${shown.length})`;
          p.querySelector("[data-shown]").innerHTML = shown.filter(hit).map(c => `<div class="chk" draggable="true" data-k="${esc(c.key)}"><span style="cursor:grab;color:var(--muted)">⠿</span><span style="flex:1">${esc(c.label)}</span>${c === cols[0] ? "" : `<button class="x" data-x title="Hide" aria-label="Hide ${esc(c.label)}">×</button>`}</div>`).join("");
          p.querySelectorAll("[data-all] label[data-k] input").forEach(i => i.onchange = e => { const k = i.closest("[data-k]").dataset.k; st.hidden = e.target.checked ? st.hidden.filter(x => x !== k) : [...st.hidden, k]; full(); save(); draw(); });
          p.querySelectorAll("[data-shown] [data-k]").forEach(l => { const k = l.dataset.k;
            l.querySelector("[data-x]")?.addEventListener("click", () => { st.hidden = [...st.hidden, k]; full(); save(); draw(); });
            l.ondragstart = e => e.dataTransfer.setData("text/x-col", k); l.ondragover = e => e.preventDefault();
            l.ondrop = e => { e.preventDefault(); const from = e.dataTransfer.getData("text/x-col"); if (!from || from === k) return; const o = st.order.filter(x => x !== from); o.splice(o.indexOf(k), 0, from); st.order = o; full(); save(); draw(); }; });
          place(); };
        p.querySelector("[data-q]").oninput = draw; vsWire(p);
        p.querySelector("[data-hide]").onclick = () => { st.hidden = cols.slice(1).map(c => c.key); full(); save(); draw(); };
        draw(); setTimeout(() => p.querySelector("[data-q]").focus(), 0); });
    }
    function heightPop(b){
      pop(b, `<h4>Row height</h4>${[["compact","Compact (32px, one line)"],["short","Standard (36px, one line)"],["medium","Roomy (48px, two lines in wrapped columns)"],["tall","Tall (four lines)"],["xtall","Extra tall (seven lines)"]].map(([h, l]) => `<button class="mi" data-h="${h}">${st.rowH===h?"✓":"<span style='width:1ch'></span>"} ${l}</button>`).join("")}`, p => {
        p.querySelectorAll("[data-h]").forEach(x => x.onclick = () => { st.rowH = x.dataset.h; closePop(); compute(); paint(); toolbar(); save(); }); });
    }
    function colMenu(b, i){
      const c = vc[i], fzd = i < fz;
      pop(b, `<h4>${esc(c.label)}</h4>
        <button class="mi" data-a="asc">Sort A → Z (1 → 9)</button><button class="mi" data-a="desc">Sort Z → A (9 → 1)</button><button class="mi" data-a="addsort">Add as a second sort</button><hr>
        <button class="mi" data-a="filter">Filter by this column…</button>${!canGroup() ? "" : `<button class="mi" data-a="group">${st.group===c.key?"Stop grouping":"Group by this column"}</button>`}<button class="mi" data-a="color">Color by this column…</button><hr>
        <button class="mi" data-a="selcol">Select the whole column</button><button class="mi" data-a="wrap">${st.wrap.includes(c.key)?"✓ ":""}Wrap text</button><button class="mi" data-a="fit">Fit width to contents</button>
        <button class="mi" data-a="freeze">${fzd && i === fz-1 ? "Unfreeze columns" : "Freeze columns up to here"}</button>
        <button class="mi" data-a="left" ${i?"":"disabled"}>Move left</button><button class="mi" data-a="right" ${i<vc.length-1?"":"disabled"}>Move right</button><button class="mi" data-a="hide">Hide this column</button>
        ${c.hint?`<hr><p class="hint" style="padding:0 10px 6px;max-width:320px">${esc(c.hint)}</p>`:""}${c.editable?"":`<p class="hint" style="padding:0 10px 6px">Read-only here.</p>`}`, p => {
        p.querySelectorAll("[data-a]").forEach(x => x.onclick = () => { const a = x.dataset.a; closePop();
          if (a === "asc" || a === "desc") { st.sort = [{ key:c.key, dir:a }]; full(); save(); }
          if (a === "addsort") { st.sort = st.sort.filter(s => s.key !== c.key); st.sort.push({ key:c.key, dir:"asc" }); full(); save(); }
          if (a === "filter") { st.filters.push({ key:c.key, op: OPS[opKindC(c)][0][0], value: opKindC(c) === "select" ? [] : "" }); filterPop($bar.querySelector('[data-t="filter"]')); }
          if (a === "group") { st.group = st.group === c.key ? "" : c.key; st.collapsed = []; full(); save(); }
          if (a === "color") { st.colors.push({ key:c.key, op: OPS[opKindC(c)][0][0], value: opKindC(c) === "select" ? [] : "", color:"green", where:"row" }); colorsPop($bar.querySelector('[data-t="colors"]')); }
          if (a === "selcol") { sel = { a:{ r:0, c:i }, f:{ r: vis.length-1, c:i } }; remember(); paint(); $sc.focus(); }
          if (a === "wrap") { st.wrap = st.wrap.includes(c.key) ? st.wrap.filter(k => k !== c.key) : [...st.wrap, c.key]; full(); save(); }
          if (a === "fit") fitWidth(i);
          if (a === "freeze") { st.frozen = fzd && i === fz-1 ? 0 : i + 1; full(); save(); }
          if (a === "left" || a === "right") { const o = st.order, k1 = c.key, k2 = vc[i + (a === "left" ? -1 : 1)].key, p1 = o.indexOf(k1), p2 = o.indexOf(k2); [o[p1], o[p2]] = [o[p2], o[p1]]; full(); save(); }
          if (a === "hide") { st.hidden.push(c.key); full(); save(); say(`${c.label} is hidden. Show it again from Columns.`); }
        }); });
    }
    function sumMenu(b, i){ const c = vc[i], cur = st.sums[c.key] || (NUMERIC(c.type) ? "sum" : "filled");
      pop(b, `<h4>Bottom row: ${esc(c.label)}</h4>${sumsFor(c.type).map(k => `<button class="mi" data-k="${k}">${k===cur?"✓ ":""}${SUMS[k]}</button>`).join("")}`, p => {
        p.querySelectorAll("[data-k]").forEach(x => x.onclick = () => { st.sums[c.key] = x.dataset.k; closePop(); summary(); save(); }); }); }
    function cellMenu(x, y){
      const bx = box(), r = sel.a.r, row = vis[r], c = vc[sel.a.c], one = bx.r0 === bx.r1 && bx.c0 === bx.c1;
      pop(null, `<button class="mi" data-a="copy">Copy <kbd>${MOD}+C</kbd></button><button class="mi" data-a="cut">Cut <kbd>${MOD}+X</kbd></button><button class="mi" data-a="paste">Paste <kbd>${MOD}+V</kbd></button><hr>
        <button class="mi" data-a="edit" ${canEditCell(c,row)?"":"disabled"}>Edit this cell <kbd>Enter</kbd></button><button class="mi" data-a="filldown">Fill down <kbd>${MOD}+D</kbd></button><button class="mi" data-a="clear">Clear ${one?"this cell":"these cells"} <kbd>Delete</kbd></button><hr>
        <button class="mi" data-a="only">Show only rows where ${esc(c.label)} is "${esc(text(c,row).slice(0,30) || "(empty)")}"</button><button class="mi" data-a="hide">Hide rows where it's this</button><hr>
        <button class="mi" data-a="showall">Show all the text in this cell</button><button class="mi" data-a="wrapcol">${st.wrap.includes(c.key)?"✓ ":""}Wrap text in this column</button><hr>
        <button class="mi" data-a="open">Expand this row <kbd>Space</kbd></button><button class="mi" data-a="pick">${rowSel.has(rk(row))?"Unselect":"Select"} ${one?"this row":"these rows"}</button>
        ${cfg.onOpen?`<button class="mi" data-a="full">${esc(cfg.openLabel || "Open the full record")}</button>`:""}`, p => {
        p.querySelectorAll("[data-a]").forEach(b => b.onclick = async () => { const a = b.dataset.a; closePop(); $sc.focus({ preventScroll:true });
          if (a === "copy") { await copyText(rangeText(bx)); say("Copied."); }
          if (a === "cut") { await copyText(rangeText(bx)); clearRange(); }
          if (a === "paste") { try { pasteText(await navigator.clipboard.readText()); } catch { say(`Press ${MOD}+V to paste.`); } }
          if (a === "edit") startEdit(); if (a === "filldown") fillDown(); if (a === "clear") clearRange();
          // Kyle, Thu 12 Nov 2026: right-click to see all the text in a cell.
          if (a === "showall") { const t = text(c, row) || "(empty)";
            pop(null, `<h4>${esc(c.label)}</h4><div style="max-width:520px;max-height:60vh;overflow:auto;white-space:pre-wrap;word-break:break-word;font-size:15px;line-height:1.5;padding:2px 2px 6px">${esc(t)}</div><button class="btn sm" data-x>Close</button>`,
              p2 => { p2.querySelector("[data-x]").onclick = () => { closePop(); $sc.focus({ preventScroll:true }); }; }, { x, y }); return; }
          if (a === "wrapcol") { st.wrap = st.wrap.includes(c.key) ? st.wrap.filter(k => k !== c.key) : [...st.wrap, c.key]; full(); save(); }
          if (a === "only" || a === "hide") { const v = val(c, row), kind = opKindC(c);
            st.filters.push(kind === "select" ? { key:c.key, op: a === "only" ? "any" : "none", value:[v ?? ""] } : empty(c, row) ? { key:c.key, op: a === "only" ? "empty" : "not_empty" } : kind === "check" ? { key:c.key, op: (!!v) === (a === "only") ? "yes" : "no" } : { key:c.key, op: a === "only" ? "is" : "is_not", value: kind === "date" ? String(v).slice(0,10) : text(c, row) });
            if (kind === "date" && !empty(c,row)) st.filters[st.filters.length-1].op = a === "only" ? "on" : "not_empty";
            full(); save(); }
          if (a === "open") openDrawer(row);
          if (a === "pick") { const add = !rowSel.has(rk(row)); for (let i = bx.r0; i <= bx.r1; i++) add ? rowSel.add(rk(vis[i])) : rowSel.delete(rk(vis[i])); paint(); }
          if (a === "full") cfg.onOpen(row);
        }); }, { x, y });
    }
    function findPop(b){
      if (srvOn) return srvReplace ? srvFindPop(b) : say("Find and replace isn't available on this list.");
      pop(b, `<h4>Find and replace</h4><div class="pane">
        <input type="text" data-f placeholder="Find"><input type="text" data-r placeholder="Replace with (leave empty to just find)">
        <select data-in><option value="">In every column you can change</option>${vc.filter(c => c.editable).map(c => `<option value="${esc(c.key)}">In ${esc(c.label)}</option>`).join("")}</select>
        <label class="chk"><input type="checkbox" data-case> Match upper and lower case</label><label class="chk"><input type="checkbox" data-whole> Whole cell only</label>
        <div class="row"><button class="btn sm" data-next>Find next</button><button class="btn sm" data-one>Replace</button><button class="btn sm primary" data-all>Replace all</button></div><p class="hint" data-msg>Only rows that are showing are searched.</p></div>`, p => {
        const g = s => p.querySelector(s), msg = m => g("[data-msg]").textContent = m;
        const matcher = () => { const f = g("[data-f]").value; if (!f) return null; const flags = g("[data-case]").checked ? "g" : "gi", e = f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); return new RegExp(g("[data-whole]").checked ? `^${e}$` : e, flags); };
        const inCols = () => { const k = g("[data-in]").value; return vc.map((c, i) => [c, i]).filter(([c]) => k ? c.key === k : true); };
        const hits = () => { const re = matcher(); if (!re) return []; const out = []; vis.forEach((row, r) => inCols().forEach(([c, i]) => { re.lastIndex = 0; if (re.test(text(c, row))) out.push({ r, c: i }); })); return out; };
        let at = -1;
        g("[data-next]").onclick = () => { const h = hits(); if (!h.length) { found = null; paint(); return msg("Not found."); } at = (at + 1) % h.length; found = h[at]; sel = { a:{ ...found }, f:{ ...found } }; remember(); scrollTo(found.r, found.c); paint(); msg(`${at + 1} of ${h.length}`); };
        g("[data-one]").onclick = () => { if (!found) return g("[data-next]").onclick(); const re = matcher(), c = vc[found.c], row = vis[found.r]; if (!re || !canEditCell(c, row)) return msg("That cell can't be changed.");
          commit([{ row, key: c.key, value: text(c, row).replace(re, g("[data-r]").value) }]).then(() => g("[data-next]").onclick()); };
        g("[data-all]").onclick = async () => { const re = matcher(); if (!re) return msg("Type something to find."); const list = hits().filter(h => canEditCell(vc[h.c], vis[h.r])).map(h => ({ row: vis[h.r], key: vc[h.c].key, value: text(vc[h.c], vis[h.r]).replace(re, g("[data-r]").value) }));
          if (!list.length) return msg("Nothing to replace in cells you can change.");
          const ok = await commit(list); msg(ok ? `Replaced in ${list.length} cell${list.length === 1 ? "" : "s"}. ${MOD}+Z undoes it.` : "Nothing was replaced."); };
        g("[data-f]").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); g("[data-next]").onclick(); } };
      });
    }
    // v8.32 (Kyle, Tue 15 Dec 2026: "add it"): Find & replace on a server-side list (Contacts). It works in the database over every
    // row the search and filters match, or only the ticked rows; it previews first (how many would change, which can't, a few
    // before -> after), then one click with the count makes the change. The database applies each column's own rules and logs
    // every change; it can't be undone with Ctrl+Z.
    function srvFindPop(b){
      const rc = (srvReplace.cols || []).map(k => byKey[k]).filter(Boolean), noun = srvReplace.noun || ["row", "rows"];
      if (!rc.length) return say("Nothing on this list can be changed with Find and replace.");
      const ticked = !allOn() && rowSel.size ? selectedRows() : null, nw = n => `${n.toLocaleString()} ${n === 1 ? noun[0] : noun[1]}`;
      const scope = ticked ? `only the <b>${nw(ticked.length)}</b> you ticked` : `<b>every ${noun[0]}</b> that matches the search and filters${srv.total !== null ? ` (${nw(srv.total)})` : ""}`;
      pop(b, `<h4>Find and replace</h4><div class="pane sh-fr">
        <p class="hint" style="margin:0 0 6px">Looks in ${scope}.</p>
        <select data-in aria-label="Which column">${rc.map(c => `<option value="${esc(c.key)}">In ${esc(c.label)}</option>`).join("")}</select>
        <input type="text" data-f placeholder="Find" aria-label="Find"><input type="text" data-r placeholder="Replace with (leave empty to remove)" aria-label="Replace with">
        <label class="chk"><input type="checkbox" data-case> Match upper and lower case</label><label class="chk"><input type="checkbox" data-whole> Whole cell only (for tags: a whole tag)</label>
        <div class="row"><button class="btn sm" data-prev>Preview</button></div><div data-out aria-live="polite"></div></div>`, (p, place) => {
        const g = s => p.querySelector(s), out = g("[data-out]");
        const args = apply => { const spec = JSON.parse(srv.sig || "{}");
          return { q: spec.q || "", filters: spec.filters || [], conj: spec.conj || "and", ids: ticked ? ticked.map(rk) : null, key: g("[data-in]").value,
            find: g("[data-f]").value, repl: g("[data-r]").value, matchCase: g("[data-case]").checked, whole: g("[data-whole]").checked, apply }; };
        const reset = () => { out.innerHTML = ""; place(); };
        p.querySelectorAll("[data-in],[data-f],[data-r],[data-case],[data-whole]").forEach(x => x.addEventListener(x.type === "checkbox" || x.tagName === "SELECT" ? "change" : "input", reset));
        const preview = async () => {
          if (!g("[data-f]").value) { out.innerHTML = `<p class="hint">Type something to find.</p>`; place(); return g("[data-f]").focus(); }
          out.innerHTML = `<p class="hint">Counting…</p>`; place();
          let r; try { r = await srvReplace.run(args(false)); } catch (e) { out.innerHTML = `<p class="hint" style="color:var(--bad)">${esc(e.message || e)}</p>`; place(); return; }
          const n = r.matches || 0, cant = r.cant || 0, lim = r.limit || 1000, col = byKey[g("[data-in]").value];
          if (!n) { out.innerHTML = `<p class="hint">Nothing to change: no ${esc(col.label.toLowerCase())} matches.</p>`; place(); return; }
          out.innerHTML = `<p style="margin:8px 0 4px"><b>${nw(n)}</b> would change.${cant ? ` <span style="color:var(--bad)">${nw(cant)} can't (${col.key === "name" ? "a name can't be empty" : "the owner must be someone on the team"}) and will be listed as failed.</span>` : ""}</p>
            <table class="sh-frx"><thead><tr><th>${esc(col.label)} now</th><th>After</th></tr></thead><tbody>${(r.examples || []).map(x => `<tr${x.ok ? "" : ' class="bad"'}><td>${esc(x.before || "(empty)")}</td><td>${esc(x.after || "(empty)")}${x.ok ? "" : " ✕"}</td></tr>`).join("")}</tbody></table>
            ${n > lim ? `<p class="hint">That's more than ${lim.toLocaleString()} at once. Narrow it down with a filter, a search or ticked rows.</p>`
              : cant >= n ? `<p class="hint">None of these can change, so there is nothing to replace.</p>`
              : `<div class="row"><button class="btn sm primary" data-go>Replace in ${nw(n - cant)}</button></div><p class="hint">This can't be undone with ${MOD}+Z. Each change is kept in the ${esc(noun[0])}'s history.</p>`}`;
          place();
          g("[data-go]")?.addEventListener("click", async e => { const btn = e.currentTarget; btn.disabled = true; btn.textContent = "Replacing…";
            let a; try { a = await srvReplace.run(args(true)); } catch (er) { out.innerHTML = `<p class="hint" style="color:var(--bad)">Nothing was replaced: ${esc(er.message || er)}</p>`; place(); return; }
            const fails = a.errors || [];
            out.innerHTML = `<p style="margin:8px 0 4px"><b>Replaced in ${nw(a.changed || 0)}.</b>${a.failed ? ` <span style="color:var(--bad)">${nw(a.failed)} failed:</span>` : ""}</p>
              ${fails.length ? `<ul class="hint" style="margin:0 0 6px;padding-left:18px">${fails.map(f => `<li>${esc(f.name || "")}: ${esc(f.error || "")}</li>`).join("")}${a.failed > fails.length ? `<li>and ${(a.failed - fails.length).toLocaleString()} more</li>` : ""}</ul>` : ""}`;
            place(); say(`Replaced in ${nw(a.changed || 0)}${a.failed ? `; ${a.failed} failed` : ""}.`);
            srv.sig = null; grp.sig = null; full(); });
        };
        g("[data-prev]").onclick = preview;
        g("[data-f]").onkeydown = g("[data-r]").onkeydown = e => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); preview(); } else if (e.key === "Escape") closePop(); };
        setTimeout(() => g("[data-f]").focus(), 0);
      });
    }
    function exportPop(b, onlySel){
      const viaSrv = srvOn && (allOn() || (!onlySel && !rowSel.size));
      const pick = onlySel || rowSel.size ? selectedRows() : vis, n = viaSrv ? (srv.total ?? pick.length) : pick.length, name = (cfg.fileName || cfg.id || "sheet").replace(/[^\w\- ]+/g, "");
      pop(b, `<h4>Export ${n.toLocaleString()} ${!viaSrv && (onlySel || rowSel.size) ? "selected" : allOn() ? "selected" : "matching"} rows</h4><button class="mi" data-x="xlsx">Excel file (.xlsx)</button><button class="mi" data-x="csv">CSV file (.csv)</button><button class="mi" data-x="copy">Copy to paste into Google Sheets</button><p class="hint" style="padding:4px 10px">Only the columns showing, in this order.</p>`, p => {
        p.querySelectorAll("[data-x]").forEach(x => x.onclick = async () => { closePop(); let rows0 = pick;
          if (viaSrv) { try { rows0 = await srvAll(vc.map(c => c.key)); } catch (e) { say("Couldn't get the rows: " + (e.message || e)); return; } }
          const rows = rows0, n = rows.length, aoa = [vc.map(c => c.label), ...rows.map(r => vc.map(c => text(c, r)))];
          if (x.dataset.x === "copy") { copyText(rowsToTSV(rows, vc)); say(`Copied ${n} rows with headings.`); return; }
          if (x.dataset.x === "xlsx" && window.XLSX) { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "Sheet1"); XLSX.writeFile(wb, name + ".xlsx"); return; }
          const blob = new Blob(["﻿" + aoa.map(l => l.map(v => csvCell(String(v))).join(",")).join("\r\n")], { type:"text/csv" });
          const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name + ".csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }); });
    }
    // v8.02 (exploratory test): no field is picked to start with (it was Name, so a quick Enter could rename every ticked row).
    // Names and email addresses (identity: true, the first column, email columns, or name / email / first / last name) sit
    // apart at the end and ask once more, in the sheet's own box, before changing. Retired fields aren't offered.
    const IDENT_KEYS = ["name", "email", "first_name", "last_name", "alt_emails"];
    const isIdentity = c => c.identity === true || (c.identity !== false && (c === cols[0] || c.type === "email" || IDENT_KEYS.includes(c.key)));
    const rowsWord = n => `${n} row${n === 1 ? "" : "s"}`;
    function setFieldPop(b){
      const rows = selectedRows(), ed = cols.filter(c => c.editable && c.type !== "long" && c.bulkSet !== false && !c.retired);
      const one = c => `<option value="${esc(c.key)}">${esc(c.label)}</option>`, plain = ed.filter(c => !isIdentity(c)), ident = ed.filter(isIdentity);
      pop(b, `<h4>Change a field for ${rowsWord(rows.length)}</h4><div class="pane"><select data-k aria-label="Which field"><option value="">Pick a field…</option>${plain.map(one).join("")}${ident.length ? `<optgroup label="Names and emails (asks first)">${ident.map(one).join("")}</optgroup>` : ""}</select><div data-v></div><div class="row"><button class="btn sm primary" data-go disabled>Change ${rowsWord(rows.length)}</button></div><p class="hint">${MOD}+Z undoes it.</p></div>`, (p, place) => {
        const vEl = p.querySelector("[data-v]"), kEl = p.querySelector("[data-k]"), go = p.querySelector("[data-go]");
        const drawV = () => { const c = byKey[kEl.value]; go.disabled = !c;
          vEl.innerHTML = !c ? "" : c.type === "select" ? `<select data-in><option value="">(empty)</option>${opts(c).map(o => `<option value="${esc(o.v)}">${esc(o.l)}</option>`).join("")}</select>`
            : c.type === "check" ? `<label class="chk"><input type="checkbox" data-in> Checked</label>` : `<input ${c.type==="date"?'type="date"':'type="text"'} data-in placeholder="New value${c.type==="multi"?" (separate with commas)":""}">`; place(); };
        kEl.onchange = drawV; drawV(); setTimeout(() => kEl.focus(), 0);
        const run = async (c, value) => { closePop(); const ok = await commit(rows.map(row => ({ row, key: c.key, value })), { raw: c.type === "check" || c.type === "select" });
          if (ok) say(`Changed ${c.label} for ${rowsWord(rows.length)}.`); };
        go.onclick = async () => { const c = byKey[kEl.value]; if (!c) return kEl.focus(); const inp = vEl.querySelector("[data-in]");
          const value = c.type === "check" ? inp.checked : c.type === "select" ? (opts(c).find(o => String(o.v) === inp.value)?.v ?? null) : inp.value;
          if (!isIdentity(c)) return run(c, value);
          const shown = c.type === "check" ? (value ? "checked" : "unchecked") : String(value ?? "").trim() || "(empty)";
          p.querySelector(".pane").innerHTML = `<p style="margin:0 0 8px">Change <b>${esc(c.label)}</b> to “${esc(shown)}” on <b>${rowsWord(rows.length)}</b>?</p>
            <p class="hint" style="margin:0 0 10px">${rows.length > 1 ? `Every one of the ${rows.length} rows gets the same ${esc(c.label.toLowerCase())}, so they can't be told apart by it any more. ` : ""}${MOD}+Z undoes it right after.</p>
            <div class="row"><button class="btn sm" data-yes style="color:var(--bad)">Yes, change ${rowsWord(rows.length)}</button><button class="btn sm" data-no>Cancel</button></div>`;
          place(); p.querySelector("[data-no]").onclick = closePop; p.querySelector("[data-yes]").onclick = () => run(c, value); p.querySelector("[data-no]").focus(); };
      });
    }
    function helpPop(b){ const K = SHORTCUTS();
      pop(b, `<h4>Shortcuts</h4><div class="sh-help">${K.map(([k, d]) => `<kbd>${esc(k)}</kbd><span>${esc(d)}</span>`).join("")}</div>`);
    }

    // ---------- Saved views ----------
    const LS = "bpf-sheet:" + (cfg.id || "x");
    const snap = () => { const { q, ...s } = st; return clone(s); };
    // v8.09 (Fable test C9): a saved view keeps the search words too (a view saved on "test fable" opened on every row)
    const viewSnap = () => st.q.trim() ? { ...snap(), q: st.q.trim() } : snap();
    function save(){ if ($rem) remNote(); if (!cfg.remember) return; try { localStorage.setItem(LS, JSON.stringify({ viewId, st: snap(), def: viewId ? (defSt || null) : null })); } catch {} }
    // A view's state may name its columns with show: [keys] (v6.21, the team's stage views): those show, in that order, and the
    // rest are hidden, so a view doesn't have to list every column the sheet has.
    // v7.19: a saved layout or view hides only the columns it hid itself; a column added since it was saved follows the sheet's
    // defaults (shown, unless the sheet starts it hidden)
    function newCols(saved){ const o = saved && saved.order || []; if (!o.length) return;
      const fresh = cfg.columns.map(c => c.key).filter(k => !o.includes(k)), dh = [...((cfg.defaults || {}).hidden || []), ...retiredKeys()];
      if (fresh.length) st.hidden = [...(st.hidden || []).filter(k => !fresh.includes(k)), ...fresh.filter(k => dh.includes(k))]; }
    function apply(s){ s = clone(s || {}); if (Array.isArray(s.show)) { const keys = cfg.columns.map(c => c.key), sh = s.show.filter(k => keys.includes(k));
        s.order = [...sh, ...keys.filter(k => !sh.includes(k))]; s.hidden = keys.filter(k => !sh.includes(k)); delete s.show; }
      // a view with search words opens on them; leaving it for one without clears them (other searches stay as typed)
      const prevQ = (views.find(x => x.id === lastViewQ) || {}).state?.q || "";
      st = { ...baseState(), ...s, q: typeof s.q === "string" ? s.q : (prevQ && st.q.trim() === prevQ ? "" : st.q) }; lastViewQ = viewId; newCols(s); setColumns(cfg.columns); full(); }
    // v7.72: a pinned view opens straight in it (cfg.startView, from #screen?view=<id>)
    let startDone = false;
    async function loadViews(){ if (!cfg.views) return; try { views = await cfg.views.list(); } catch { views = []; }
      if (cfg.startView && !startDone) { startDone = true; if (views.some(v => v.id === cfg.startView)) { if (viewId !== cfg.startView) useView(cfg.startView); } }
      if (cfg.scope) full(); else { toolbar(); statusBar(); } }
    function viewsPop(b){
      const cur = views.find(v => v.id === viewId), mine = v => v.mine;
      pop(b, `<h4>Saved views</h4>
        <button class="mi" data-v="">${viewId?"":"✓ "}${esc(cfg.allLabel || "Default")}</button>
        ${views.map(v => `<button class="mi" data-v="${esc(v.id)}">${v.id===viewId?"✓ ":""}${esc(v.name)}${v.shared?` <span class="hint">shared${v.mine?"":" by " + esc(v.ownerName || "a teammate")}</span>`:""}</button>`).join("")}<hr>
        ${cfg.views.pin ? (cur ? `<button class="mi" data-a="pin">${cfg.views.isPinned(cur.id) ? "Unpin from the sidebar" : "Pin to the sidebar"}</button><hr>` : "") : ""}
        ${cur && mine(cur) ? `<button class="mi" data-a="update">Save changes to "${esc(cur.name)}"</button><button class="mi" data-a="share">${cur.shared?"Stop sharing it with the team":"Share it with the team"}</button><button class="mi danger" data-a="del">Delete "${esc(cur.name)}"…</button><hr>` : ""}
        <div class="pane"><input type="text" data-n placeholder="Name for a new view, e.g. My leads to vet"><label class="chk"><input type="checkbox" data-sh> Share it with the team</label>${cfg.views.pin ? `<label class="chk"><input type="checkbox" data-pn> Pin it to the sidebar</label>` : ""}<button class="btn sm primary" data-a="new">Save this layout as a new view</button>
        </div>`, p => {
        p.querySelectorAll("[data-v]").forEach(x => x.onclick = () => { closePop(); useView(x.dataset.v); const v = views.find(v => v.id === viewId); say(v ? `Showing the "${v.name}" view.` : "Showing the default view."); });
        p.querySelector('[data-a="new"]').onclick = async () => { const name = p.querySelector("[data-n]").value.trim(); if (!name) return p.querySelector("[data-n]").focus();
          try { const pn = !!p.querySelector("[data-pn]")?.checked; const v = await cfg.views.save({ name, shared: p.querySelector("[data-sh]").checked, state: viewSnap() }); closePop(); viewId = v.id; await loadViews(); save();
            if (pn) await cfg.views.pin(v.id, true); say(`Saved the "${name}" view${pn ? " and pinned it" : ""}.`); } catch (e) { say("Couldn't save the view: " + e.message); } };
        p.querySelector('[data-a="pin"]')?.addEventListener("click", async () => { const on = !cfg.views.isPinned(cur.id);
          try { await cfg.views.pin(cur.id, on); closePop(); say(on ? `Pinned "${cur.name}" to the sidebar.` : `Unpinned "${cur.name}".`); } catch (e) { say("Couldn't change the pin: " + e.message); } });
        p.querySelector('[data-a="update"]')?.addEventListener("click", async () => { try { await cfg.views.save({ ...cur, state: viewSnap() }); closePop(); await loadViews(); say(`Saved "${cur.name}".`); } catch (e) { say("Couldn't save: " + e.message); } });
        p.querySelector('[data-a="share"]')?.addEventListener("click", async () => { try { await cfg.views.save({ ...cur, shared: !cur.shared }); closePop(); await loadViews(); say(cur.shared ? "Only you can see it now." : "The team can see it now."); } catch (e) { say("Couldn't change it: " + e.message); } });
        p.querySelector('[data-a="del"]')?.addEventListener("click", e => { const box = e.target; box.outerHTML = `<div class="pane"><p>Delete the "${esc(cur.name)}" view? This can't be undone. No data is touched.</p><div class="row"><button class="btn sm" data-yes style="color:var(--bad)">Delete the view</button><button class="btn sm" data-no>Keep it</button></div></div>`;
          p.querySelector("[data-no]").onclick = closePop;
          p.querySelector("[data-yes]").onclick = async () => { try { await cfg.views.remove(cur.id); closePop(); viewId = ""; await loadViews(); apply({}); save(); say("Deleted the view."); } catch (err) { say("Couldn't delete it: " + err.message); } }; });
      });
    }

    // ---------- Board ----------
    const boardCols = () => cols.filter(c => c.type === "select" && c.board !== false && opts(c).length && opts(c).length <= 30);
    function drawBoard(){
      const c = byKey[st.boardKey] || boardCols()[0]; if (!c) return;
      const lanes = [...opts(c), { v:null, l:"(empty)" }], show = vc.filter(x => x.key !== c.key).slice(0, 5), title = show[0];
      $board.innerHTML = `<div style="flex:0 0 auto;align-self:flex-start;display:flex;flex-direction:column;gap:6px;min-width:150px"><label class="hint" style="font-size:13px;color:var(--muted)">Cards in lanes by</label><select data-bk style="padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:var(--bg)">${boardCols().map(x => `<option value="${esc(x.key)}" ${x.key===c.key?"selected":""}>${esc(x.label)}</option>`).join("")}</select><span class="hint" style="font-size:13px;color:var(--muted)">Drag a card to another lane to change it.</span></div>` +
        lanes.map(l => { const rows = vis.filter(r => same(val(c, r), l.v)); if (l.v === null && !rows.length) return "";
          return `<div class="sh-lane" data-lane="${esc(JSON.stringify(l.v))}"><h5>${esc(l.l)} <small>${rows.length}</small></h5>${rows.slice(0, 300).map(r => `<div class="sh-card" draggable="${canEditCell(c, r)}" data-k="${esc(String(rk(r)))}"><b>${esc(title ? text(title, r) : "")}</b>${show.slice(1).map(x => text(x, r) ? `<span title="${esc(x.label)}">${esc(text(x, r))}</span>` : "").join("")}</div>`).join("")}${rows.length > 300 ? `<span class="hint">+${rows.length - 300} more</span>` : ""}</div>`; }).join("");
      $board.querySelector("[data-bk]").onchange = e => { st.boardKey = e.target.value; drawBoard(); save(); };
      $board.querySelectorAll(".sh-card").forEach(el => { el.ondragstart = e => e.dataTransfer.setData("text/x-row", el.dataset.k); el.onclick = () => openDrawer(data.find(r => String(rk(r)) === el.dataset.k)); });
      $board.querySelectorAll(".sh-lane").forEach(el => { el.ondragover = e => { e.preventDefault(); el.classList.add("over"); }; el.ondragleave = () => el.classList.remove("over");
        el.ondrop = async e => { e.preventDefault(); el.classList.remove("over"); const k = e.dataTransfer.getData("text/x-row"), row = data.find(r => String(rk(r)) === k); if (!row) return;
          const v = JSON.parse(el.dataset.lane); if (await commit([{ row, key: c.key, value: v }], { raw:true })) say(`Moved to ${v === null ? "(empty)" : label(c, v)}.`); drawBoard(); }; });
    }

    // ---------- Expanded row ----------
    let drawerRow = null, drawerFresh = false;   // drawerFresh: the next draw is a newly opened row (not a redraw of the same one)
    function openDrawer(row){
      if (!row) return; closeDrawer(); drawerRow = rk(row); drawerFresh = true;
      const dock = !!cfg.dock, d = document.createElement("aside"); d.className = "sh-drawer" + (dock ? " sh-dock" : ""); d.setAttribute("role", dock ? "complementary" : "dialog"); d.tabIndex = -1;
      // Docked (v6.17): a right-hand pane with no shade, so the table stays usable; Escape or ✕ closes it.
      if (dock) { document.body.append(d); document.body.classList.add("sh-docked"); root.classList.add("sh-dockhost"); paint(); }
      else { const shade = document.createElement("div"); shade.className = "sh-shade"; document.body.append(shade, d); shade.onclick = closeDrawer; }
      const drawD = () => {
        const row = data.find(r => rk(r) === drawerRow); if (!row) return closeDrawer();
        const i = vis.indexOf(row), all = st.order.map(k => byKey[k]).filter(Boolean);
        d.innerHTML = `<header><button class="btn sm" data-p ${i>0?"":"disabled"} title="Previous row (↑)">↑</button><button class="btn sm" data-n ${i>=0&&i<vis.length-1?"":"disabled"} title="Next row (↓)">↓</button><h3>${esc(text(all[0], row) || "Row")}</h3>${cfg.onOpen?`<button class="btn sm" data-o>${esc(dock ? cfg.dockOpenLabel || "Full page" : cfg.openLabel || "Open the full record")}</button>`:""}<button class="btn sm" data-c title="Close (Escape)">✕</button></header>
          <div class="body">${dock && cfg.drawerBody ? `<div data-rec></div>` : `${dock && cfg.drawerHead ? `<div data-head></div>` : ""}<div data-fields></div><div data-extra></div>`}</div>`;
        // The row's fields as editors (one per column, the sheet's own commit, undo and change marks). v6.24: drawerBody gets this
        // as api.fields(host, keys) so the host can place the fields inside its own record layout (the lead record's tabs).
        const fieldsInto = (host, keys) => { if (!host) return;
          const list = keys ? keys.map(k => byKey[k]).filter(Boolean) : all;
          host.innerHTML = `${list.map(c => { const ed = canEditCell(c, row), v = val(c, row), was = chg[rk(row) + "\u0001" + c.key];
            let input;
            if (!ed) input = `<div class="ro">${display(c, row, "") || `<span class="muted">—</span>`}</div>`;
            else if (c.type === "select") input = `<select data-k="${esc(c.key)}"><option value="">—</option>${opts(c).map(o => `<option value="${esc(o.v)}" ${same(o.v, v)?"selected":""}>${esc(o.l)}</option>`).join("")}</select>`;
            else if (c.type === "check") input = `<label class="chk"><input type="checkbox" data-k="${esc(c.key)}" ${v?"checked":""}> Yes</label>`;
            else if (c.type === "long" || c.long || c.type === "multi") input = `<textarea data-k="${esc(c.key)}" rows="${c.type==="multi"?2:4}">${esc(c.type === "multi" ? (v||[]).join(", ") : text(c, row))}</textarea>`;
            else input = `<input data-k="${esc(c.key)}" ${c.type==="date"?'type="date"':'type="text"'} value="${esc(c.type==="date" ? (v||"") : text(c, row))}">`;
            return `<div class="df ${was!==undefined?"chg":""}" data-key="${esc(c.key)}"><label>${esc(c.label)}${st.hidden.includes(c.key)?" <i>hidden in the sheet</i>":""}</label>${input}${was!==undefined?`<span class="was">Changed. Was: ${esc(Array.isArray(was)?was.join(", "):was ?? "(empty)") || "(empty)"}</span>`:""}${cfg.cellTip?.(row, c)?`<span class="aiw">${esc(cfg.cellTip(row, c))}</span>`:""}</div>`; }).join("")}`;
          host.querySelectorAll("[data-k]").forEach(el => { const c = byKey[el.dataset.k];
            const go = async () => { const value = c.type === "check" ? el.checked : c.type === "select" ? (opts(c).find(o => String(o.v) === el.value)?.v ?? null) : el.value;
              if (await commit([{ row, key: c.key, value }], { raw: c.type === "check" || c.type === "select" })) setTimeout(drawD, 50);
              // v8.12 (Fable test P4): a refused value ("isn't an email address. Not changed.") goes back to what is saved
              else { const cur = data.find(r => rk(r) === rk(row)) || row, v = val(c, cur);
                if (c.type === "check") el.checked = !!v; else if (c.type === "select") el.value = v ?? ""; else if (c.type === "date") el.value = v || ""; else el.value = c.type === "multi" ? (v || []).join(", ") : text(c, cur);
                el.closest(".df")?.classList.add("bad"); setTimeout(() => el.closest(".df")?.classList.remove("bad"), 2500); } };
            el.onchange = go; if (el.tagName === "INPUT" && el.type === "text") el.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); el.blur(); } }; }); };

        d.querySelector("[data-c]").onclick = closeDrawer;
        d.querySelector("[data-o]")?.addEventListener("click", () => { closeDrawer(); cfg.onOpen(row); });
        d.querySelector("[data-p]").onclick = () => { drawerRow = rk(vis[i-1]); drawerFresh = true; drawD(); select(i-1, sel ? sel.a.c : 0); d.focus({ preventScroll:true }); };
        d.querySelector("[data-n]").onclick = () => { drawerRow = rk(vis[i+1]); drawerFresh = true; drawD(); select(i+1, sel ? sel.a.c : 0); d.focus({ preventScroll:true }); };
        if (dock && cfg.drawerBody) { cfg.drawerBody(row, d.querySelector("[data-rec]"), { fields: fieldsInto, fresh: drawerFresh }); drawerFresh = false; return; }
        fieldsInto(d.querySelector("[data-fields]"));
        if (dock && cfg.drawerHead) cfg.drawerHead(row, d.querySelector("[data-head]"));
        if (cfg.drawer) cfg.drawer(row, d.querySelector("[data-extra]"));
      };
      d.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); closeDrawer(); return; }
        // Up and down arrows move to the previous or next row of the current view (not while typing).
        if (dock && (e.key === "ArrowUp" || e.key === "ArrowDown") && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) { e.preventDefault(); d.querySelector(e.key === "ArrowUp" ? "[data-p]" : "[data-n]")?.click(); } });
      drawD(); (dock ? d : d.querySelector("[data-c]")).focus({ preventScroll:true }); openDrawer.redraw = drawD;
    }
    function closeDrawer(){ document.querySelectorAll(".sh-drawer,.sh-shade").forEach(e => e.remove()); document.body.classList.remove("sh-docked"); root.classList.remove("sh-dockhost");
      if (drawerRow !== null) { drawerRow = null; $sc.focus({ preventScroll:true }); paint(); } openDrawer.redraw = null; }
    document.addEventListener("keydown", e => { if (e.key === "Escape" && drawerRow !== null && !popEl) closeDrawer(); }, sig);

    // ---------- API ----------
    function selectedRows(){ return data.filter(r => rowSel.has(rk(r))); }
    function setRows(rows){ data = rows || []; measureAuto(); compute(); if (st.mode === "board") drawBoard(); else paint(); if (openDrawer.redraw && document.activeElement?.closest?.(".sh-drawer") == null) openDrawer.redraw(); statusBar(); }
    function destroy(){ ac.abort(); closePop(); closeDrawer(); }
    // Leaving the screen closes a docked pane (it lives on the page body, not inside the sheet).
    addEventListener("hashchange", () => setTimeout(() => { if (!root.isConnected) destroy(); }, 0), sig);
    setColumns(cfg.columns);
    if (cfg.remember) { try { const s = JSON.parse(localStorage.getItem(LS) || "null"); if (s) { viewId = s.viewId || ""; st = { ...baseState(), ...s.st, q:"" }; if (cfg.freshFilters) { const b = baseState(); if (s.viewId && s.def) st = { ...baseState(), ...s.def, q:"" }; viewId = ""; st.filters = b.filters; st.conj = b.conj; st.group = b.group; st.collapsed = []; } newCols({ order: st.order }); setColumns(cfg.columns); } } catch {} }
    // v8.04 (Opus test C9): filters remembered from the last visit are said above the rows, with Clear
    // v8.20 (Workbench II batch 1): as quiet chips, one per kept filter with its value and a × to drop just that one, and
    // "Show all" (the old Clear filters: back to the sheet's own base filters, which always stay)
    $rem = document.createElement("div"); $rem.className = "sh-rem"; $rem.hidden = true; $bar.after($rem);
    remF = st.filters.length && JSON.stringify(st.filters) !== JSON.stringify(baseState().filters) ? JSON.stringify(st.filters) : null;
    function remNote(){ if (remF && JSON.stringify(st.filters) !== remF) remF = null;
      $rem.hidden = !remF; if (!remF) return;
      const base = baseState().filters.map(f => JSON.stringify(f)), kept = st.filters.map((f, i) => [f, i]).filter(([f]) => !base.includes(JSON.stringify(f)));
      if (!kept.length) { $rem.hidden = true; return; }
      const txt = f => { try { return byKey[f.key] ? (ready(f) ? filterText(f) : byKey[f.key].label) : f.key; } catch { return byKey[f.key]?.label || f.key; } };
      $rem.innerHTML = `<span class="sh-remh">Kept from your last visit:</span>${kept.map(([f, i]) => `<span class="sh-chip" title="${esc(txt(f))}"><span class="sh-chipt">${esc(txt(f))}</span><button type="button" data-remx="${i}" aria-label="Remove the filter ${esc(txt(f))}" title="Remove this filter">×</button></span>`).join("")}<button class="sh-remall" type="button" data-remclear title="Clear the kept filters and show every row">Show all</button>`;
      $rem.querySelectorAll("[data-remx]").forEach(b => b.onclick = () => { st.filters.splice(+b.dataset.remx, 1);
        remF = JSON.stringify(st.filters) !== JSON.stringify(baseState().filters) ? JSON.stringify(st.filters) : null; full(); save(); remNote(); });
      $rem.querySelector("[data-remclear]").onclick = () => { st.filters = clone(baseState().filters); remF = null; full(); save(); remNote(); }; }
    data = cfg.rows || []; measureAuto(); full(); loadViews(); remNote();
    return {
      el: root, setRows, selectedRows, destroy,
      setColumns(list){ cfg.columns = list; setColumns(list); full(); },
      visibleRows: () => vis.slice(), getState: snap, setState: s => { apply(s); save(); },
      addFilter(f){ st.filters = st.filters.filter(x => x.key !== f.key); st.filters.push(f); full(); save(); },
      setFilters(list){ st.filters = clone(list); full(); save(); },
      refresh: () => full(), fit, reload(){ if (srvOn) { srv.sig = null; grp.sig = null; full(); } }, total: () => srvOn ? srv.total : vis.length, viewLabel, focus: () => $sc.focus(), status(m){ statusMsg = m; statusErr = false; statusBar(); },
      clearChanges(){ chg = {}; paint(); }, edit: (list, o) => commit(list, o), changes: () => ({ ...chg }), openRow: row => openDrawer(row), redrawDrawer: () => openDrawer.redraw?.(),
      currentView: () => views.find(v => v.id === viewId) || null,
      // v7.18: where the cursor is, and put it on a row
      cursor: () => sel && vis[sel.a.r] ? { row: vis[sel.a.r], r: sel.a.r, c: sel.a.c } : null,
      selectAt(r, c){ if (!vis.length) return; select(r, c ?? (sel ? sel.a.c : 0)); $sc.focus({ preventScroll:true }); },
    };
  }
  // The keyboard and mouse shortcuts: the ? key opens them on a sheet, and the Help page lists them (v7.9: the ? button left the
  // toolbar; Kyle, Wed 2 Dec 2026: "remove the ? ... move it to a help section").
  function SHORTCUTS(){ return [["Arrow keys","Move"],["Shift + arrows","Select more cells"],[`${MOD} + arrows`,"Jump to the edge"],["Enter or F2","Edit the cell (Enter again saves and moves down)"],["Type anything","Replace the cell with what you type"],["Tab / Shift+Tab","Save and move right / left"],["Escape","Cancel the edit"],["Delete","Clear the selected cells"],
        [`${MOD} + C / X / V`,"Copy, cut, paste (works with Google Sheets and Excel)"],[`${MOD} + D`,"Fill down"],["Drag the blue square","Fill down or across"],[`${MOD} + Z`,"Undo"],[`${MOD} + Shift + Z`,"Redo"],[`${MOD} + A`,"Select every cell"],["Space","Expand the row"],[`${MOD} + F`,"Search"],[`${MOD} + Shift + F`,"Find and replace"],
        ["Click a heading","Sort (again to reverse); Shift-click for a second sort"],["Drag a heading","Move the column"],["Drag a heading's edge","Resize (double-click to fit)"],["Right-click a cell","More actions"],["Click the bottom row","Choose a count, sum or average"]]; }
  window.Sheet = { create, parseTSV, shortcuts: SHORTCUTS };
})();

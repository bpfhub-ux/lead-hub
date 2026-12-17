// BPF Hub shell (v7.91-, Sat 12 Dec 2026; Kyle: "go ahead and do all the recommended changes", docs/pro-crm-study.html).
// The parts every screen shares, kept out of index.html:
//   - one drawn icon set (HubShell.icon)
//   - the top bar: search in the middle, a + button (new task, note, lead, list, do not contact), the notification bell
//     (notify.js), ? help, and the person's menu holding "CRM test", the version and Sign out (study item 3)
//   - the search box doubles as a command bar (Cmd/Ctrl+K): it finds records and screens, runs actions, and shows the last
//     records you opened when it is empty (study item 4; recent records are rows in recent_records, migration 0384)
// index.html hands over what these need through HubShell.init(bridge): the Supabase client, the app state and its helpers.
(function(){
  "use strict";
  let H = null;   // the bridge from index.html (set by init)

  // ---------- icons: one set, 24px grid, stroke only, drawn for the Hub ----------
  const P = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
    tasks: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="m8 12 3 3 5-6"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
    pin: '<path d="M9 3.5h6l-1 6 3.5 3.5h-11L10 9.5z"/><path d="M12 13v7.5"/>',
    contacts: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c2 .8 3.2 2.5 3.5 5.2"/>',
    leads: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8"/>',
    clients: '<path d="M12 3.5 14 8l5 .5-3.8 3.3 1.1 4.9L12 14.2l-4.3 2.5 1.1-4.9L5 8.5 10 8z"/><path d="M8 17.5 7 21l5-2 5 2-1-3.5"/>',
    orders: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    products: '<path d="M12 3 20.5 7.5v9L12 21l-8.5-4.5v-9z"/><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9"/>',
    prospect: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/><path d="M8 10.5h5M10.5 8v5"/>',
    outreach: '<path d="M3.5 6h17v12h-17z"/><path d="m3.5 6.5 8.5 6.5 8.5-6.5"/>',
    consults: '<rect x="3" y="6" width="12.5" height="12" rx="2.5"/><path d="m15.5 10.5 5.5-3v9l-5.5-3"/>',
    pipeline: '<rect x="3.5" y="4" width="4.5" height="16" rx="1.5"/><rect x="9.8" y="4" width="4.5" height="11" rx="1.5"/><rect x="16" y="4" width="4.5" height="7" rx="1.5"/>',
    reports: '<path d="M4 20.5h16"/><path d="M6.5 17v-5M11 17V7M15.5 17v-8M20 17V4"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.3a2.6 2.6 0 0 1 5 .9c0 1.8-2.5 2.2-2.5 3.8"/><path d="M12 17.2v.1"/>',
    bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    note: '<path d="M6 3.5h8.5L19 8v12.5H6z"/><path d="M14 3.5V8h5M9 12.5h7M9 16h5"/>',
    taskadd: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M12 8v8M8 12h8"/>',
    useradd: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5 1.7 0 3.2.5 4.3 1.4"/><path d="M18 14v6M15 17h6"/>',
    upload: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 15v5h16v-5"/>',
    ban: '<circle cx="12" cy="12" r="8.5"/><path d="m6 6 12 12"/>',
    out: '<path d="M14 4h5.5v16H14"/><path d="M10 8l-4 4 4 4M6 12h10"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 20.5c.8-4 4-6 8-6s7.2 2 8 6"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    go: '<path d="M5 12h13M13 6.5 18.5 12 13 17.5"/>',
    keys: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6.5 10h1M10.5 10h1M14.5 10h1M8 14h8"/>',
    reply: '<path d="M10 8 4.5 12.5 10 17"/><path d="M4.5 12.5H14a5.5 5.5 0 0 1 5.5 5.5v1"/>',
    spark: '<path d="M12 3.5 13.8 10l6.7 2-6.7 2L12 20.5 10.2 14 3.5 12l6.7-2z"/>',
    at: '<circle cx="12" cy="12" r="3.5"/><path d="M15.5 12v1.5a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.3 6.7"/>',
    alert: '<path d="M12 4 21 19.5H3z"/><path d="M12 10v4.5M12 17.2v.1"/>',
    list: '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><path d="M4.5 6.5h.1M4.5 12h.1M4.5 17.5h.1"/>',
    checkall: '<path d="m2.5 12.5 4 4 8-9"/><path d="m11.5 16 1 .5 8-9"/>',
    dot: '<circle cx="12" cy="12" r="3"/>',
    mail: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="m3.5 7 8.5 6 8.5-6"/>',   // v7.93 record page buttons
    phone: '<path d="M6.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2 2A16.5 16.5 0 0 1 4.5 5.5a2 2 0 0 1 2-2z"/>'
  };
  const icon = (name, cls) => `<svg class="hi${cls ? " " + cls : ""}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${P[name] || P.dot}</svg>`;

  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const initials = n => String(n || "?").trim().split(/\s+/).slice(0, 2).map(w => w[0] || "").join("").toUpperCase() || "?";

  // ---------- the record that is open (for actions that fit it) ----------
  const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
  function openRecord(){
    const m = String(H?.S.route || "").match(new RegExp(`^(lead|contact|product|order)/(${UUID})`, "i"));
    return m ? { kind: m[1].toLowerCase(), id: m[2] } : null;
  }
  // The lead behind the open page: a lead page, or a contact page whose contact has a lead record.
  async function openLead(){
    const r = openRecord(); if (!r) return null;
    if (r.kind === "lead") { const { data } = await H.sb.from("leads").select("id,name,owner").eq("id", r.id).maybeSingle(); return data || null; }
    if (r.kind === "contact") { const { data } = await H.sb.from("leads").select("id,name,owner").eq("contact", r.id).is("merged_into", null).order("created_at").limit(1);
      return (data || [])[0] || null; }
    return null;
  }
  const rerouteIf = re => { if (re.test(H.S.route || "")) H.route(); };

  // ---------- actions (the + menu and the command bar share them) ----------
  async function actNewTask(){
    const L = await openLead();
    const row = await H.askNewTask(L ? `New task: ${L.name}` : "New task", L?.id);
    if (!row) return;
    const { error } = await H.sb.from("tasks").insert(row);
    if (error) return H.toast("Couldn't add it: " + error.message);
    H.toast(row.assigned_to && row.assigned_to !== H.S.me.id ? `Task added. ${H.S.team[row.assigned_to] || "They"} will see it in their inbox.` : "Task added");
    rerouteIf(/^(tasks|today|lead\/)/);
  }
  async function actNewNote(){
    await H.teamNames();
    let L = await openLead();
    if (!L) { L = await pickLead("New note: which lead?"); if (!L) return; }
    const v = await H.askForm(`Note on ${L.name}`, `
      <div class="field"><label>Note</label><textarea name="text" rows="5" required placeholder="What happened, what they said. Type @ and a name to mention a teammate."></textarea></div>
      <div class="inline" style="gap:8px"><div class="field" style="flex:1"><label>Type</label><select name="kind">${H.NOTE_KINDS.map(k => `<option value="${esc(k)}">${esc(H.kindLabel ? H.kindLabel(k) : k)}</option>`).join("")}</select></div>
        <label class="inline" style="gap:6px;align-self:flex-end;padding-bottom:6px;font-size:14.5px"><input type="checkbox" name="pin"> Pin it</label></div>
      <p class="muted" style="margin:0;font-size:13.5px">A teammate you @mention gets it in their inbox (the bell).</p>`, "Add the note");
    if (!v || !String(v.text || "").trim()) return;
    const text = v.text.trim(), pin = !!v.pin, now = new Date().toISOString();
    const { data: deal } = await H.sb.from("opportunities").select("id").eq("lead", L.id).in("status", ["In progress", "Stalled"]).order("created_at", { ascending: false }).limit(1);
    const { data, error } = await H.sb.from("notes").insert({ lead: L.id, opportunity: (deal || [])[0]?.id || null, text, author: H.S.me.id, kind: v.kind || "General",
      pinned: pin, pinned_at: pin ? now : null, pinned_by: pin ? H.S.me.id : null }).select("id").single();
    if (error) return H.toast("Couldn't add the note: " + error.message);
    const ids = H.mentionedIds(text);
    if (ids.length) { const { error: me } = await H.sb.from("note_mentions").insert(ids.map(member => ({ note: data.id, member })));
      H.toast(me ? "Note added, but the mentions weren't saved: " + me.message : `Note added. ${ids.map(i => H.S.team[i]).filter(Boolean).join(", ")} will see it in their inbox.`); }
    else H.toast("Note added");
    rerouteIf(new RegExp(`^(lead|contact)/`));
  }
  async function actAddLead(){
    const v = await H.askForm("Add a lead", `<div class="field"><label>Name</label><input name="name" required autocomplete="off" placeholder="The author's name"></div>
      <p class="muted" style="margin:0;font-size:13.5px">It's added as yours, with the source Quick add. The Gatekeeper checks it straight away.</p>`, "Add the lead");
    const name = String(v?.name || "").trim(); if (!name) return;
    if (!(await H.quickAddOk(name))) return;   // v8.09 (Fable test C21): a lead with this name already? Open it, or add anyway
    const { data, error } = await H.sb.from("leads").insert({ name, source: "Quick add", stage: "New", owner: H.S.me.id }).select("id,gate").single();
    if (error) return H.toast("Couldn't add it: " + error.message);
    H.toast(`Added ${name}. The Gatekeeper says ${data.gate}.`);
    location.hash = "#lead/" + data.id;
  }
  async function actDnc(){
    const v = await H.askForm("Add to Do not contact", `
      <div class="inline" style="gap:8px"><div class="field" style="flex:0 0 130px"><label>Kind</label><select name="kind">${H.DNC_KINDS.map(k => `<option>${esc(k)}</option>`).join("")}</select></div>
        <div class="field" style="flex:1"><label>Name, pen name, email or domain</label><input name="value" required autocomplete="off"></div></div>
      <div class="field"><label>Reason</label><select name="reason">${H.DNC_REASONS.map(k => `<option ${k === "Said no thanks" ? "selected" : ""}>${esc(k)}</option>`).join("")}</select></div>
      <div class="field"><label>Note (optional)</label><input name="note"></div>`, "Add it");
    if (!v || !String(v.value || "").trim()) return;
    const row = { kind: v.kind, value: v.value.trim(), reason: v.reason, added_at: new Date().toISOString().slice(0, 10), added_by: H.S.me.id };
    if (v.note) row.note = v.note;
    const { error } = await H.sb.from("suppression").insert(row);
    if (error) return H.toast(error.code === "23505" ? "That's already on the list." : "Couldn't add it: " + error.message);
    H.toast("Added. Matching leads were re-checked.");
    rerouteIf(/^dnc/);
  }
  const ACTIONS = [
    { k: "task", label: "New task", icon: "taskadd", words: "add create to do todo remind", run: actNewTask },
    { k: "note", label: "New note", icon: "note", words: "add comment mention write", run: actNewNote },
    { k: "lead", label: "Add lead", icon: "useradd", words: "new create author person quick", run: actAddLead },
    { k: "upload", label: "Upload a list", icon: "upload", words: "import excel csv file", run: () => H.pickFile() },
    { k: "dnc", label: "Add to Do not contact", icon: "ban", words: "dnc suppress block stop unsubscribe", run: actDnc }
  ];
  const canAct = () => !!H && H.canEdit();
  function runAction(k){
    const a = ACTIONS.find(x => x.k === k); if (!a) return;
    if (!canAct()) return H.toast("Only team members can do that.");
    Promise.resolve(a.run()).catch(e => H.toast("That didn't work: " + (e?.message || e)));
  }

  // ---------- menus (+, ?, person): one small popover pattern ----------
  function wireMenu(btn, menu){
    if (!btn || !menu) return;
    const items = () => [...menu.querySelectorAll('[role="menuitem"]:not([aria-disabled="true"])')];
    const close = (focusBtn) => { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); if (focusBtn) btn.focus(); };
    const open = () => { document.querySelectorAll(".hmenu:not([hidden]), .npanel:not([hidden])").forEach(m => { if (m !== menu) { m.hidden = true; m.previousElementSibling?.setAttribute("aria-expanded", "false"); } });
      menu.hidden = false; btn.setAttribute("aria-expanded", "true"); items()[0]?.focus(); };
    btn.addEventListener("click", e => { e.stopPropagation(); menu.hidden ? open() : close(); });
    menu.addEventListener("keydown", e => {
      const it = items(), i = it.indexOf(document.activeElement);
      if (e.key === "Escape") { e.preventDefault(); close(true); }
      else if (e.key === "ArrowDown") { e.preventDefault(); it[(i + 1) % it.length]?.focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); it[(i - 1 + it.length) % it.length]?.focus(); }
      else if (e.key === "Tab") close();
    });
    menu.addEventListener("click", e => { if (e.target.closest('[role="menuitem"]')) close(); });
  }
  // One click-outside handler for every top-bar menu (added once; the bar is redrawn on each screen).
  if (!window.__bpfMenus) { window.__bpfMenus = true;
    document.addEventListener("click", e => document.querySelectorAll(".hm").forEach(m => {
      const menu = m.querySelector(".hmenu, .npanel"), btn = m.querySelector("button[aria-haspopup]");
      if (menu && !menu.hidden && !m.contains(e.target)) { menu.hidden = true; btn?.setAttribute("aria-expanded", "false"); } })); }

  // ---------- the top bar ----------
  // v8.36 Ask BPF (Kyle, Tue 15 Dec 2026: "find a way to make it work in the hub without the api"): the Ask window is a claude.ai
  // artifact that runs Claude on the person's own seat with their own BPF Hub connector (docs/ask-bpf-plan.md). Shown only while
  // the ask_bpf add-on is on and the person hasn't chosen the people-only view.
  const ASK_URL = "https://claude.ai/cowork/project/01a2845a-a856-7056-8e55-3fa625f7e41e";  // the Ask Stripe Claude Project itself (Kyle, Thu 17 Dec 2026: "identical in every way"); the old Ask window artifact is retired
  const askOk = () => { try { return !H.aiView("ask_bpf").hide; } catch { return false; } };
  function topbar(){
    const me = H.S.me || {}, kbd = isMac ? "⌘K" : "Ctrl K";
    const acts = canAct() ? ACTIONS.map(a => `<button type="button" role="menuitem" data-hact="${a.k}">${icon(a.icon)}${esc(a.label)}</button>`).join("")
      : `<span role="menuitem" aria-disabled="true">Viewers can't add things</span>`;
    return `<header class="bar gut"><div class="wrap hb">
      <button class="hbtn menu-btn" id="menuBtn" type="button" aria-label="Menu" title="Menu">${icon("menu")}</button>
      <a class="brand" href="#today" title="Home"><img class="logo" src="icon-64.png" alt="" aria-hidden="true"><b>BPF Hub</b></a>
      <div class="hsearch" role="search"><span class="mag" aria-hidden="true">${icon("search")}</span><input id="hsq" type="search" autocomplete="off" spellcheck="false" placeholder="Search or run an action…" aria-label="Search records and actions" role="combobox" aria-controls="hsres" aria-expanded="false" aria-autocomplete="list"><kbd>${kbd}</kbd><div class="hsres" id="hsres" role="listbox" hidden></div></div>
      <div class="hact">
        ${askOk() ? `<a class="hbtn hask" id="hAsk" href="${ASK_URL}" target="bpf-ask" rel="noopener" title="Ask Stripe: ask about the Hub, a customer, a list or the company. Opens the Ask Stripe project in Claude, as you.">${icon("spark")}<span>Ask</span></a>` : ""}
        <div class="hm"><button class="hbtn plus" id="hPlus" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="New" title="New: task, note, lead…">${icon("plus")}</button>
          <div class="hmenu" role="menu" aria-label="New" hidden>${acts}</div></div>
        <div class="hm" id="hBell"></div>
        <div class="hm"><button class="hbtn" id="hHelp" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="Help" title="Help">${icon("help")}</button>
          <div class="hmenu" role="menu" aria-label="Help" hidden>
            <a role="menuitem" href="#help">${icon("help")}Help and guides</a>
            <button type="button" role="menuitem" data-hsfocus>${icon("search")}Search and actions<span class="hk">${kbd}</span></button>
            <a role="menuitem" href="#help">${icon("keys")}Keyboard shortcuts in sheets</a></div></div>
        <div class="hm"><button class="hav" id="hMe" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="Your menu: ${esc(me.name || "")}" title="${esc(me.name || "")}">${esc(initials(me.name))}</button>
          <div class="hmenu" role="menu" aria-label="Your menu" hidden>
            <div class="hmhead"><b>${esc(me.name || "")}</b><span>${esc(me.app_role || "")}${me.email ? " · " + esc(me.email) : ""}</span></div>
            <div class="hmmeta"><span class="tag">CRM test</span><span title="Which version of the page this is">Version ${esc(H.APP_VERSION)}</span></div>
            <div class="hmsep"></div>
            <a role="menuitem" href="#mysettings">${icon("settings")}My settings</a>
            <a role="menuitem" href="#settings">${icon("settings")}Settings</a>
            <a role="menuitem" href="#help">${icon("help")}Help</a>
            <div class="hmsep"></div>
            <button type="button" role="menuitem" id="signout">${icon("out")}Sign out</button></div></div>
      </div></div></header>`;
  }
  function wireTopbar(){
    const bar = document.querySelector("header.bar"); if (!bar) return;
    bar.querySelectorAll(".hm").forEach(m => { const b = m.querySelector("button[aria-haspopup]"), menu = m.querySelector(".hmenu"); if (b && menu) wireMenu(b, menu); });
    bar.querySelectorAll("[data-hact]").forEach(b => b.addEventListener("click", () => runAction(b.dataset.hact)));
    bar.querySelector("[data-hsfocus]")?.addEventListener("click", () => setTimeout(() => { const i = document.getElementById("hsq"); i?.focus(); }, 0));
    document.getElementById("signout")?.addEventListener("click", async () => { await H.sb.auth.signOut(); });
    wireSearch();
  }

  // ---------- recent records (recent_records, migration 0384) ----------
  const REC = { at: 0, rows: [], last: "" };
  function recordSeen(kind, id){
    if (!H?.S.me || !id) return;
    const k = kind + "/" + id; if (REC.last === k) return; REC.last = k;
    H.sb.rpc("recent_record_seen", { p_kind: kind, p_id: id }).then(r => { if (!r.error) REC.at = 0; }, () => {});
  }
  async function recentLoad(){
    if (Date.now() - REC.at < 30e3) return REC.rows;
    const { data, error } = await H.sb.from("my_recent_records").select("kind,record,label,sub,seen_at").order("seen_at", { ascending: false }).limit(5);
    if (!error) { REC.rows = data || []; REC.at = Date.now(); }
    return REC.rows;
  }
  const REC_ICON = { Lead: "leads", Contact: "contacts", Product: "products", Order: "orders" };

  // ---------- search and actions (Cmd/Ctrl+K) ----------
  let pick = null;   // { resolve, label } while the box is asking "which lead?"
  function pickLead(label){
    return new Promise(res => {
      if (pick) pick.resolve(null);
      pick = { resolve: res, label };
      const inp = document.getElementById("hsq"); if (!inp) { pick = null; return res(null); }
      inp.closest(".hsearch").classList.add("picking"); inp.value = ""; inp.placeholder = label + " Type a name…";
      inp.focus(); inp.dispatchEvent(new Event("input"));
    });
  }
  function endPick(val){
    if (!pick) return; const p = pick; pick = null;
    const inp = document.getElementById("hsq");
    if (inp) { inp.closest(".hsearch").classList.remove("picking"); inp.placeholder = "Search or run an action…"; }
    p.resolve(val);
  }
  function wireSearch(){
    const inp = document.getElementById("hsq"), box = document.getElementById("hsres"); if (!inp) return;
    let timer = null, seq = 0, opts = [], cur = -1;
    const close = () => { box.hidden = true; inp.setAttribute("aria-expanded", "false"); cur = -1; };
    const mark = i => { opts.forEach((a, j) => a.classList.toggle("on", j === i)); cur = i; opts[i]?.scrollIntoView({ block: "nearest" }); if (opts[i]) inp.setAttribute("aria-activedescendant", opts[i].id); };
    const link = (href, ic, main, sub) => `<a href="${href}" role="option">${icon(ic)}<span>${main}</span>${sub ? `<span class="muted">${sub}</span>` : ""}</a>`;
    const part = (h, rows) => rows.length ? `<h4>${h}</h4>${rows.join("")}` : "";
    async function run(){
      const q = inp.value.trim(), ql = q.toLowerCase(), my = ++seq;
      let html = "";
      if (pick) {
        html = `<div class="hpick">${esc(pick.label)}</div>`;
        if (q.length >= 2) {
          const { data, error } = await H.sb.rpc("hub_search", { p_q: q }); if (my !== seq) return;
          html += error ? `<div class="none">Search didn't work: ${esc(error.message)}</div>`
            : part("Leads", (data?.leads || []).map(l => `<button type="button" role="option" data-pick="${esc(l.id)}" data-name="${esc(l.name || "")}">${icon("leads")}<span><b>${esc(l.name || "(no name)")}</b></span>${l.email ? `<span class="muted">${esc(l.email)}</span>` : ""}</button>`)) || `<div class="none">No lead matches “${esc(q)}”.</div>`;
        } else html += `<div class="none">Type at least two letters of the lead's name. Esc to stop.</div>`;
      } else {
        const acts = canAct() ? ACTIONS.filter(a => !ql || (a.label + " " + a.words).toLowerCase().includes(ql)) : [];
        const actRows = acts.map(a => `<button type="button" role="option" data-act="${a.k}">${icon(a.icon)}<span>${esc(a.label)}</span></button>`);
        if (!q) {
          const rec = await recentLoad().catch(() => []); if (my !== seq) return;
          html = part("Quick actions", actRows)
            + part("Recently opened", rec.map(r => link(`#${r.kind.toLowerCase()}/${r.record}`, REC_ICON[r.kind] || "dot", `<b>${esc(r.label || "(no name)")}</b>`, esc([r.kind, r.kind === "Lead" && r.sub && H.statusLabel ? H.statusLabel(r.sub) : r.sub].filter(Boolean).join(" · ")))))   // v8.09 (Fable P9): names, not codes
            + `<div class="hfoot"><span>↑ ↓ move</span><span>Enter opens</span><span>Type to search contacts, leads, products, orders and screens</span></div>`;
        } else {
          const scr = H.screens().filter(([, l]) => l.toLowerCase().includes(ql)).slice(0, 5);
          let found = "";
          if (q.length >= 2) {
            // v8.04 (Opus test, Slow: Cmd+K 3-5 s): actions and screens show at once; the records follow when the search answers
            box.innerHTML = part("Actions", actRows) + part("Go to", scr.map(([k, l]) => link(`#${k}`, "go", esc(l)))) + `<div class="none">Searching…</div>`; box.hidden = false; inp.setAttribute("aria-expanded", "true");
            const [{ data, error }] = await Promise.all([H.sb.rpc("hub_search", { p_q: q }), H.loadStatuses()]);
            if (my !== seq) return;
            const d = data || {};
            found = (error ? `<div class="none">Search didn't work: ${esc(error.message)}</div>` : "")
              + part("Contacts", (d.contacts || []).map(c => link(`#contact/${c.id}`, "contacts", `<b>${esc(c.name || c.email || "(no name)")}</b>`, [c.email, c.stage].filter(Boolean).map(esc).join(" · "))))
              + part("Leads", (d.leads || []).map(l => link(`#lead/${l.id}`, "leads", `<b>${esc(l.name || "(no name)")}</b>`, [l.status ? H.statusLabel(l.status) : "", l.tier, l.email].filter(Boolean).map(esc).join(" · "))))
              + part("Products", (d.products || []).map(p => link(`#product/${p.id}`, "products", esc(p.name), [p.label, p.created_at ? H.fmtDate(p.created_at) : ""].filter(Boolean).map(esc).join(" · "))))
              + part("Orders", (d.orders || []).map(o => link(`#order/${o.id}`, "orders", `<b>#${esc(o.order_id)}</b>`, [o.customer_name, (o.products || []).slice(0, 2).join(", "), o.ordered_at ? H.fmtDate(o.ordered_at) : ""].filter(Boolean).map(esc).join(" · "))));
          }
          html = part("Actions", actRows) + part("Go to", scr.map(([k, l]) => link(`#${k}`, "go", esc(l)))) + found;
          if (!html) html = q.length < 2 ? `<div class="none">Keep typing…</div>` : `<div class="none">Nothing matches “${esc(q)}”.</div>`;
        }
      }
      box.innerHTML = html; box.hidden = false; inp.setAttribute("aria-expanded", "true");
      opts = [...box.querySelectorAll('[role="option"]')];
      opts.forEach((a, i) => { a.id = "hso" + i; a.tabIndex = -1; a.addEventListener("mousedown", e => e.preventDefault()); a.addEventListener("click", e => choose(a, e)); });
      mark(opts.length ? 0 : -1);
    }
    function choose(a, e){
      if (a.dataset.pick) { e?.preventDefault(); const v = { id: a.dataset.pick, name: a.dataset.name }; inp.value = ""; close(); inp.blur(); endPick(v); return; }
      if (a.dataset.act) { e?.preventDefault(); inp.value = ""; close(); inp.blur(); runAction(a.dataset.act); return; }
      if (!e) location.hash = a.getAttribute("href");
      inp.value = ""; close(); inp.blur();
    }
    inp.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, inp.value.trim().length >= 2 ? 120 : 0); });
    inp.addEventListener("focus", () => run());
    inp.addEventListener("blur", () => setTimeout(() => { close(); if (pick && document.activeElement !== inp) endPick(null); }, 150));
    inp.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.preventDefault(); inp.value = ""; close(); inp.blur(); endPick(null); }
      else if (e.key === "ArrowDown" && opts.length) { e.preventDefault(); mark((cur + 1) % opts.length); }
      else if (e.key === "ArrowUp" && opts.length) { e.preventDefault(); mark((cur - 1 + opts.length) % opts.length); }
      else if (e.key === "Enter" && opts[cur]) { e.preventDefault(); choose(opts[cur]); }
    });
    if (!window.__bpfK) { window.__bpfK = true;
      addEventListener("keydown", e => { if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") { const i = document.getElementById("hsq"); if (i) { e.preventDefault(); i.focus(); i.select(); } } }); }
  }

  window.HubShell = { init(bridge){ H = bridge; }, icon, topbar, wireTopbar, recordSeen, runAction, actions: () => ACTIONS.map(a => ({ k: a.k, label: a.label })), pickLead };
})();

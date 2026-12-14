// BPF Hub record page (v7.93, Sat 12 Dec 2026; Kyle: "go ahead and do all the recommended changes", docs/pro-crm-study.html).
// One page per person (study item 7): #contact/<id> and #lead/<id> open the same layout, the one contacts already had:
//   - header: name, pills (lifecycle stage, lead status, Gatekeeper, program), email, the Human / AI switch, and the same
//     buttons on every record with sales work: Note, Task, Email, Log call
//   - a stage bar across the top (study item 1, Pipedrive's idea): the opportunity's stages with the days spent in each, click a
//     stage to move it (people who can edit; the Gatekeeper's Blocked is never moved into outreach); with no opportunity, the
//     lead's own status path (worked out by the Hub, so it shows but doesn't click) and Start an opportunity
//   - left: the facts (the author's, then the customer's); right: linked things in cards
//   - middle: a "Next step" box (the next open task with its due date and the next consult, a warning when nothing is planned,
//     one click to add a task), then the tabs:
//       Overview · Sales work · Notes · Emails · Research · Timeline · Purchases
//     Overview, Timeline and Purchases are the contact's (contactParts in index.html). Sales work, Notes, Emails and Research are
//     the old lead page's tabs (leadRecord in index.html, mode "rec"): Sales work = what the lead's Overview and "Opportunity &
//     tasks" held; Research = "Books & ranks" plus "Sources".
// Old links keep working: #lead/<id> opens on Sales work, and its old ?tab= values land on the tab that holds them now
// (overview and deal → Sales work, books and sources → Research, notes, emails). #contact/<id>?tab=activity|purchases as before.
// A lead with no contact, and a contact with no lead, both open (the missing half's tabs are left out, or say how to start).
// index.html hands over what this needs through HubRecord.init(bridge) (hubBridge()).
(function(){
  "use strict";
  let B = null;     // the bridge from index.html
  let cur = null;   // the page on screen: { lead, contact, kind, tab, leadId }
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---------- tabs ----------
  // Which tab a link's ?tab= means, for a lead link (kind "lead") or a contact link.
  function tabFor(t, kind, has){
    const alias = { summary: "overview", books: "research", sources: "research", deal: "sales", timeline: "activity" };
    let k = t ? (kind === "lead" && t === "overview" ? "sales" : alias[t] || t) : (kind === "lead" ? "sales" : "overview");
    if (!has.contact && ["overview", "activity", "purchases"].includes(k)) k = k === "activity" ? "notes" : "sales";
    if (!has.lead && ["notes", "emails", "research"].includes(k)) k = "sales";
    return ["overview", "sales", "notes", "emails", "research", "activity", "purchases"].includes(k) ? k : (has.contact && kind !== "lead" ? "overview" : "sales");
  }
  // The ?tab= written back to the address bar when a tab is picked (the default tab writes none).
  const tabParam = (t, kind) => kind === "lead" ? (t === "sales" ? "" : t === "overview" ? "summary" : t) : (t === "overview" ? "" : t);

  // ---------- small formatting ----------
  const dayNames = d => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(d).replace(",", "");
  const dateOnly = s => { const x = new Date(String(s).slice(0, 10) + "T12:00:00Z"); return isNaN(x) ? String(s) : dayNames(x); };   // "Thu 17 Dec"
  const daysSince = s => { if (!s) return null; const x = new Date(String(s).length <= 10 ? s + "T12:00:00" : s); return isNaN(x) ? null : Math.max(0, Math.floor((Date.now() - x) / 864e5)); };
  const dayWord = n => n === 1 ? "1 day" : n + " days";
  const icon = k => window.HubShell ? HubShell.icon(k) : "";
  const pill = (t, cls, tip) => `<span class="pill ${esc(cls || "")}" ${tip ? `title="${esc(tip)}"` : ""}>${esc(t)}</span>`;

  // ---------- the page ----------
  async function page(o){
    const main = document.getElementById("main"), at = location.hash, kind = o.lead ? "lead" : "contact";
    let d = null, L = null, CP = null;
    if (o.lead) {
      B.recDrop(o.lead);
      // v8.02: the contact's half starts at the same time as the lead's (it waited for the whole lead before: 5-7 s pages)
      const cpP = B.sb.from("leads").select("contact").eq("id", o.lead).maybeSingle()
        .then(r => r.data?.contact ? B.contactParts(r.data.contact).then(x => ({ id: r.data.contact, x })) : null).catch(() => null);
      [d] = await Promise.all([B.loadRecord(o.lead), B.loadStatuses(), B.teamNames()]);
      L = d.L;
      if (!L) { if (location.hash === at) main.innerHTML = `<div class="view"><div class="panel" role="alert" style="max-width:560px"><h2 style="margin:0 0 6px;font-size:22px">Not found</h2><p style="margin:0 0 12px">That lead isn't here. The link may be mistyped, or the lead was merged or removed.</p><a class="btn primary" href="#crm">Back to all leads</a></div></div>`; return; }
      if (L.contact) { const got = await cpP; CP = got && got.id === L.contact ? got.x : await B.contactParts(L.contact); if (!CP || CP.missing !== undefined || CP.redirect) CP = null; }
    } else {
      [CP] = await Promise.all([B.contactParts(o.contact), B.loadStatuses(), B.teamNames()]);
      if (location.hash !== at) return;
      if (CP.redirect) { location.hash = "#contact/" + CP.redirect; return; }
      if (CP.missing !== undefined) { main.innerHTML = `<div class="view"><p class="late">Couldn't find this contact${CP.missing ? ": " + esc(CP.missing) : ""}.</p></div>`; return; }
      // A contact's sales work is its lead (each lead belongs to one contact; merged leads stay listed in the Leads card).
      const live = CP.leads.find(x => !x.merged_into);
      if (live) { B.recDrop(live.id); d = await B.loadRecord(live.id); L = d.L; }
    }
    if (location.hash !== at) return;
    const S = B.S, has = { lead: !!L, contact: !!CP }, tab = tabFor(o.tab, kind, has);
    const wantAnchor = o.tab === "deal" ? "recDeal" : o.tab === "sources" ? "recSources" : null;
    cur = { lead: o.lead || null, contact: o.contact || null, kind, tab, leadId: L?.id || null };
    S.lead = L;   // the live-update watcher and Save use it
    const E = B.canEdit() && !!L && !L.merged_into;
    const deal = L ? B.recDeal(d) : null;
    // Human view (the Human / AI switch) leaves AI-filled values out of the headline facts, as the lead page did.
    const V = L ? (B.aiTier() === "human" ? Object.fromEntries(Object.entries(L).map(([k, v]) => [k, B.aiHidden(L, k) ? null : v])) : L) : null;
    const title = L?.name || CP?.title || "Record";

    // Header
    const crumbs = kind === "lead" ? B.crumbs([["Leads team"], ["Leads", "#crm"], [title]]) : B.crumbs([["Records"], ["Contacts", "#contacts"], [title]]);
    const pills = [CP ? B.ctPill(CP.stage) : "",
      L?.status ? pill(B.statusLabel(L.status), "rst " + HubPill.cls("status", L.status), "Lead status: " + B.statusDesc(L.status) + (L.status_changed_at ? ` (since ${B.fmtET(L.status_changed_at)})` : "")) : "",
      L ? pill("Gatekeeper: " + (L.gate || "—"), "g-" + (L.gate || ""), B.gateTip(L) || "Set by the Gatekeeper") : "",
      V?.tier ? pill(V.tier, HubPill.cls("program", V.tier), "Program (best fit)") : ""].join("");
    const mail = L ? (V.email ? `✉ ${esc(V.email)}${V.email_status ? ` (${esc(B.esLabel(V.email_status))})` : ""}` : "No email") : esc(CP.email) + (CP.emails > 1 ? ` · ${CP.emails} emails` : "");
    const acts = E ? `<div class="rhacts" role="group" aria-label="Add to this record">
        <button class="btn sm" type="button" data-ra="note">${icon("note")}Note</button><button class="btn sm" type="button" data-ra="task">${icon("taskadd")}Task</button>
        <button class="btn sm" type="button" data-ra="email">${icon("mail")}Email</button><button class="btn sm" type="button" data-ra="call">${icon("phone")}Log call</button></div>` : "";
    const head = `${crumbs}<div class="rhead"><div class="rhname"><h2>${esc(title)}</h2>${pills}${L ? `<span id="leadTier"></span>` : ""}</div>${acts}</div>
      <div class="rhsub muted">${mail}</div>
      ${L?.merged_into ? `<div class="panel" style="border-color:var(--bad)"><b>Merged into <a href="#lead/${esc(L.merged_into)}">${esc(d.into?.name || "another lead")}</a></b> ${L.merged_at ? `on ${esc(B.fmtET(L.merged_at))}` : ""}${L.merged_by ? ` by ${esc(S.team[L.merged_by] || "someone")}` : ""}. Everything that could move went there; this record stays for history and is Blocked from outreach.</div>` : ""}
      <div id="stale"></div>${L ? stageBar(L, d, deal, E) : ""}`;

    // Left: the author's facts, then the customer's
    const links = L ? [B.extLink(V.website, "Website"), B.extLink(V.amazon_author_page, "Amazon"), B.extLink(B.igLink(V.instagram), "Instagram"), B.extLink(V.facebook, "Facebook"), B.extLink(V.website_contact_page, "Contact page")].filter(Boolean).join(" · ") : "";
    const leadFacts = L ? B.propList([["Email", V.email ? esc(V.email) + (V.email_status ? `<br><span class="muted">${esc(B.esLabel(V.email_status))}</span>` : "") : "—"],
      ["Lead status", esc(B.statusLabel(L.status) || "—")], ["Program", esc(V.tier || "—")], ["Gatekeeper", esc(L.gate || "—")],
      ["Warmth", `<span title="${esc(B.WARM_TIP)}">${esc(B.warmText(d.warmth))}</span>`], ["Owner", esc(S.team[L.owner] || "nobody")], ["Source", esc(L.source || "—")],
      links ? ["Links", links] : null, V.best_series ? ["Best series", esc(V.best_series)] : null, V.book_count ? ["Books", esc(V.book_count)] : null,
      ["Last contact", L.last_contact_at ? esc(B.fmtDate(L.last_contact_at)) : "—"], ["Added", esc(B.fmtDate(L.created_at))]]) : "";
    const left = (L ? `${CP ? `<div class="rech rsec">Author</div>` : ""}${leadFacts}` : "") + (CP ? `${L ? `<div class="rech rsec" style="margin-top:14px">Customer</div>` : ""}${CP.left(L ? ["Lead status", "Owner"] : [])}` : "");

    // Right: linked things
    // v8.04 (Opus test B9): each list with Remove (a person's action, kept in lead_list_removals, migration 0397)
    const lists = L ? [...new Map((d.links || []).filter(x => x.lists?.name).map(x => [x.list || x.lists.name, { id: x.list, name: x.lists.name }])).values()] : [];
    const right = [
      L ? B.assocCard("Opportunity", null, deal ? `<div><b>${esc(B.shortStage(deal.stage, L))}</b>${B.shortStage(deal.stage, L) === deal.status ? "" : ` <span class="muted">· ${esc(deal.status)}</span>`}</div>
          <div class="muted">${[deal.program ? "Program: " + esc(deal.program) : "", deal.next_follow_up ? "Follow up " + esc(dateOnly(deal.next_follow_up)) : "", deal.owner ? "Owner: " + esc(S.team[deal.owner] || "") : ""].filter(Boolean).join(" · ")}</div>`
          : `<span class="muted">None yet.</span>`, `<a href="#" data-go="deal" class="muted" style="font-size:13px">Open</a>`) : "",
      L ? B.assocCard("Lists", lists.length, lists.map(x => `<div class="inline" style="gap:6px;justify-content:space-between"><span>${esc(x.name)}</span>${E && x.id ? `<button type="button" class="btn sm" data-listrm="${esc(x.id)}" title="Take ${esc(L.name)} off ${esc(x.name)}">Remove</button>` : ""}</div>`).join("")) : "",
      L && !CP ? B.assocCard("Contact", null, `<span class="muted">Not linked to a contact yet. The contacts sync links a lead to its contact by email.</span>`) : "",
      CP ? CP.right : ""].join("");

    // Middle: Next step, then the tabs
    const n = L ? { notes: (d.notes || []).length, emails: (d.touches || []).filter(t => t.status !== "Skipped").length + (d.replies || []).length, research: (d.bks || []).length } : {};
    const TABS = [has.contact && ["overview", "Overview"], ["sales", "Sales work"], has.lead && ["notes", "Notes", n.notes], has.lead && ["emails", "Emails", n.emails],
      has.lead && ["research", "Research", n.research], has.contact && ["activity", "Timeline"], has.contact && ["purchases", "Purchases", CP.purchases]].filter(Boolean);
    const others = CP ? CP.leads.filter(x => x.id !== L?.id) : [];
    const center = `${L ? nextStep(L, d, deal, E) : ""}
      <nav class="ttabs rtabs2" aria-label="Record">${TABS.map(([k, l, c]) => `<a href="#" data-rt="${k}" ${k === tab ? 'aria-current="page"' : ""}>${esc(l)}${c ? ` <small>${Number(c).toLocaleString()}</small>` : ""}</a>`).join("")}</nav>
      ${others.length && L ? `<p class="muted" style="font-size:13px;margin:6px 0 0">Sales work shown: ${esc(L.name)}. Also: ${others.map(x => `<a href="#lead/${x.id}">${esc(x.name || "a lead")}</a>${x.merged_into ? " (merged)" : ""}`).join(", ")}</p>` : ""}
      <div data-rc style="margin-top:10px"></div>`;

    main.innerHTML = B.recLayout(head, left, center, right);
    if (L) B.tierSwitch(document.getElementById("leadTier"), () => { if (!S.editing) refresh(); else B.toast("Save or undo your changes first; the view switches on the next load."); });
    CP?.bind(main);
    main.querySelectorAll("[data-listrm]").forEach(b => b.onclick = async () => { const x = lists.find(y => y.id === b.dataset.listrm); if (!x) return;
      const v = await B.askForm(`Take ${L.name} off ${x.name}?`, `<p class="muted" style="margin:0;font-size:14px">The lead stays in the Hub; only its place on this list goes. The Hub keeps a record of who removed it and when.</p>
        <div class="field"><label>Why (optional)</label><input name="why" maxlength="200"></div>`, "Remove from list");
      if (!v) return;
      const { data: r, error } = await B.sb.rpc("lead_list_remove", { p_lead: L.id, p_list: x.id, p_why: v.why || null });
      if (error) return B.toast("Couldn't remove it: " + error.message);
      B.toast(r?.removed ? `Taken off ${x.name}.` : "It wasn't on that list any more."); B.recDrop?.(L.id); refresh(); });
    wireStageBar(main, L, d, deal, E);
    wireNextStep(main, L, deal);
    const rc = main.querySelector("[data-rc]");
    async function show(t, anchor){
      t = tabFor(t, kind, has); cur.tab = t;
      main.querySelectorAll("[data-rt]").forEach(a => a.dataset.rt === t ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
      const p = tabParam(t, kind), base = "#" + kind + "/" + (o.lead || o.contact);
      if (location.hash.startsWith(base)) history.replaceState(null, "", base + (p ? "?tab=" + p : ""));
      if (["overview", "activity", "purchases"].includes(t)) return CP.show(t, rc, x => show(x));
      if (t === "sales" && !L) return salesEmpty(rc, CP);
      // A tab that fails says so in its own space; the rest of the record stays on screen.
      try { await B.leadRecord(rc, L.id, { mode: "rec", tab: t, goTab: x => show(x, x === "deal" ? "recDeal" : x === "sources" ? "recSources" : null), reload: refresh }); }
      catch (e) { console.error(e); if (rc.isConnected) rc.innerHTML = `<p class="late" role="alert">This tab didn't load: ${esc(e?.message || e)}</p>`; return false; }
      if (anchor) document.getElementById(anchor)?.scrollIntoView({ block: "start" });
      return true;
    }
    cur.show = show;
    main.querySelectorAll("[data-rt]").forEach(a => a.onclick = e => { e.preventDefault(); show(a.dataset.rt); });
    main.querySelectorAll("[data-go]").forEach(a => a.onclick = e => { e.preventDefault(); show(a.dataset.go, a.dataset.go === "deal" ? "recDeal" : null); });
    main.querySelectorAll("[data-ra]").forEach(b => b.onclick = () => headerAction(b.dataset.ra, L, deal));
    await show(tab, wantAnchor);
  }
  // Draw the record on screen again with fresh data (after a save), on the same tab.
  function refresh(){ if (!cur) return; return page({ lead: cur.lead, contact: cur.contact, tab: cur.kind === "lead" ? tabParam(cur.tab, "lead") || "sales" : cur.tab }); }
  const showing = leadId => !!cur && cur.leadId === leadId && /^#(lead|contact)\//.test(location.hash);

  // A contact sales never worked: say so, with one button to start (a lead linked to this contact, Quick add, checked by the Gatekeeper).
  function salesEmpty(host, CP){
    const E = B.canEdit();
    host.innerHTML = `<div class="card" style="padding:14px"><b>No sales work yet</b><p class="muted" style="margin:6px 0 10px;font-size:14px">The Leads team hasn't worked on ${esc(CP.title)}. Starting adds them as a lead (yours, source Quick add) linked to this contact; the Gatekeeper checks them straight away.</p>
      ${E ? `<button class="btn sm primary" type="button" data-startsales>Start sales work</button>` : ""}</div>`;
    host.querySelector("[data-startsales]")?.addEventListener("click", async e => {
      e.target.disabled = true;
      const { data, error } = await B.sb.from("leads").insert({ name: CP.title, email: CP.email || null, contact: CP.id, source: "Quick add", stage: "New", owner: B.S.me.id }).select("id,gate").single();
      if (error) { e.target.disabled = false; return B.toast(error.code === "23505" ? "A lead with that email already exists. Search for it with Cmd+K." : "Couldn't start: " + error.message); }
      B.toast(`Started. Gatekeeper: ${data.gate || "checking"}.`); refresh();
    });
  }

  // ---------- header buttons: Note, Task, Email, Log call ----------
  async function headerAction(k, L, deal){
    if (!L || !cur?.show) return;
    if (k === "task") return addTask(L, deal);
    if (k === "email") return cur.show("emails");
    await cur.show("notes");
    if (k === "note") { const ta = document.querySelector("[data-qn] textarea"); ta?.scrollIntoView({ block: "center" }); ta?.focus(); return; }
    const box = document.querySelector("details.composer");   // Log call: the "Log an email, DM, reply or consult" box, on Phone call
    if (box) { box.open = true; box.querySelector('[data-kind="phone"]')?.click(); box.scrollIntoView({ block: "center" }); box.querySelector("textarea")?.focus(); }
  }
  async function addTask(L, deal){
    const row = await B.askNewTask("New task for " + (L.name || "this lead"), L.id); if (!row) return;
    // v8.02: the Next step box shows the new task at once ("Saving…"); a failed save puts the box back and says why
    const box = document.querySelector(".rnext"), was = box?.innerHTML, wasCls = box?.className;
    if (box) { box.classList.remove("none"); box.setAttribute("aria-busy", "true");
      box.querySelector(".rnb")?.insertAdjacentHTML("afterbegin", `<div class="rsaving"><b>${esc(row.description)}</b> <span class="muted" style="font-size:13.5px">· Saving…</span></div>`); }
    const { error } = await B.sb.from("tasks").insert({ ...row, opportunity: deal && ["In progress", "Stalled"].includes(deal.status) ? deal.id : null });
    if (error) { if (box && box.isConnected) { box.innerHTML = was; box.className = wasCls; box.removeAttribute("aria-busy"); wireNextStep(box.parentElement, L, deal); }
      return B.toast("Couldn't add the task: " + error.message); }
    B.recDrop(L.id); B.toast("Task added"); refresh();
  }

  // ---------- the stage bar (study item 1) ----------
  const LEAD_PATH = ["new", "researching", "to_vet", "qualified", "emailed", "in_conversation"];
  // v7.95: closed stages and statuses take the shared pill tones (pills.js): Won green, Lost / Asked us to stop red, Paused grey
  function stageDays(d, deal){
    const rows = (d.stages || []).filter(h => !h.opportunity || h.opportunity === deal.id), out = {};
    rows.forEach(h => { const n = h.days_in_stage != null ? h.days_in_stage : !h.end_date ? daysSince(h.start_date || h.created_at) : null;
      if (n != null) out[h.stage] = (out[h.stage] || 0) + n; else if (!(h.stage in out)) out[h.stage] = null; });
    return out;
  }
  function stageBar(L, d, deal, E){
    const blocked = L.gate === "Blocked";
    if (deal) {
      const days = stageDays(d, deal), open = B.DEAL_OPEN, ci = open.indexOf(deal.stage), closed = ci < 0;
      const seg = (s, i) => { const on = s === deal.stage, done = closed ? s in days : i < ci, n = days[s];
        const tip = `${B.shortStage(s, L)}: ${B.stageTest(s, L)}${n != null ? `\n${dayWord(n)} in this stage` : ""}${E && !on ? (blocked ? "\nBlocked by the Gatekeeper: can't be moved into outreach." : "\nClick to move the opportunity here.") : ""}`;
        return `<li class="${on ? "on" : done ? "done" : ""}${blocked && !on ? " locked" : ""}">${E && !on ? `<button type="button" data-stage="${esc(s)}" title="${esc(tip)}">` : `<span title="${esc(tip)}" ${on ? 'aria-current="step"' : ""}>`}
          <b>${esc(B.shortStage(s, L))}</b>${n != null && (on || done) ? `<small>${esc(dayWord(n))}</small>` : ""}${E && !on ? "</button>" : "</span>"}</li>`; };
      const end = closed ? `<span class="rsend t-${HubPill.tone("stage", deal.stage) || "muted"}" title="${esc(B.stageTest(deal.stage, L))}">${esc(B.shortStage(deal.stage, L))}${days[deal.stage] != null ? ` · ${esc(dayWord(days[deal.stage]))}` : ""}</span>`
        : E ? `<button class="btn sm rswon" type="button" data-stage="Offer accepted (won)" title="Record the sale: program and amount">Won</button><button class="btn sm rslost" type="button" data-stage="Offer declined (lost)" title="Asks for the reason">Lost</button>` : "";
      return `<div class="rstage" aria-label="Opportunity stage"><span class="rslab">Opportunity</span><ol>${open.map(seg).join("")}</ol><div class="rsends">${end}</div></div>`;
    }
    // No opportunity yet: the lead's status path. It is worked out by the Hub (research, vetting, emails, replies), so it isn't clicked.
    const st = L.status, ci = LEAD_PATH.indexOf(st), since = daysSince(L.status_changed_at);
    const seg = (c, i) => `<li class="${c === st ? "on" : ci > i ? "done" : ""}"><span title="${esc(B.statusLabel(c) + ": " + B.statusDesc(c))}" ${c === st ? 'aria-current="step"' : ""}><b>${esc(B.statusLabel(c))}</b>${c === st && since != null ? `<small>${esc(dayWord(since))}</small>` : ""}</span></li>`;
    const endSt = ci < 0 && st ? `<span class="rsend t-${HubPill.tone("status", st) || "muted"}" title="${esc(B.statusDesc(st))}">${esc(B.statusLabel(st))}${since != null ? ` · ${esc(dayWord(since))}` : ""}</span>` : "";
    const can = E && !["disqualified", "do_not_contact", "merged"].includes(st);
    const start = can ? (blocked ? `<span class="muted" style="font-size:13px" title="${esc(B.gateTip(L))}">Blocked: no outreach</span>` : `<button class="btn sm" type="button" data-startdeal title="Start an opportunity at Emailed, no reply">Start an opportunity</button>`) : "";
    return `<div class="rstage" aria-label="Lead status"><span class="rslab" title="The lead's status moves by itself as research, qualifying, emails and replies happen">Lead</span><ol>${LEAD_PATH.map(seg).join("")}</ol><div class="rsends">${endSt}${start}</div></div>`;
  }
  function wireStageBar(main, L, d, deal, E){
    if (!L || !E) return;
    main.querySelectorAll(".rstage [data-stage]").forEach(b => b.onclick = async () => {
      const stage = b.dataset.stage;
      if (!deal || stage === deal.stage) return;
      if (B.DEAL_OPEN.includes(stage) && B.gateBlocksOutreach(L)) return;
      main.querySelectorAll(".rstage button").forEach(x => x.disabled = true);
      const o = { ...deal, author: L.name };
      const ok = await B.moveDeal(o, stage);
      main.querySelectorAll(".rstage button").forEach(x => x.disabled = false);
      if (!ok) return;
      B.recDrop(L.id); B.toast(`Moved to ${B.shortStage(o.stage)}.${o.stoppedNote || ""}`); refresh();
    });
    main.querySelector(".rstage [data-startdeal]")?.addEventListener("click", async e => {
      if (B.gateBlocksOutreach(L)) return;
      e.target.disabled = true;
      if (await B.startDealFor(L)) { B.recDrop(L.id); B.toast("Opportunity started"); refresh(); } else e.target.disabled = false;
    });
  }

  // ---------- the Next step box (study item 1) ----------
  // What happens next for a lead, worked out from its rows (one place; the record page and the Pipeline board's cards both use
  // it, study items 1 and 2): the next open task (soonest due first), the next consult still to come (a booked call or a Calendly
  // booking), and whether to warn that nothing is planned (an open opportunity or a lead in the outreach path, not merged, not
  // Blocked by the Gatekeeper). src = { tasks: task_board rows, calls: calls rows, cal: calendly_invitees rows with calendly_events }.
  function nextStepOf(L, src, deal){
    const open = (src.tasks || []).filter(B.taskOpen).sort((a, b) => String(B.taskDueKey(a)).localeCompare(String(B.taskDueKey(b))));
    const t = open[0] || null, now = Date.now();
    const calls = (src.calls || []).filter(c => c.starts_at && new Date(c.starts_at) > now && (!c.status || c.status === "Scheduled" || c.status === "Rescheduled")).map(c => ({ at: c.starts_at, what: c.call_type || "Consult" }));
    const cal = (src.cal || []).filter(i => i.calendly_events?.start_at && new Date(i.calendly_events.start_at) > now && i.status !== "canceled" && i.calendly_events.status !== "canceled" && !i.rescheduled && !i.call)
      .map(i => ({ at: i.calendly_events.start_at, what: i.calendly_events.name || "Calendly meeting" }));
    const consult = [...calls, ...cal].sort((a, b) => new Date(a.at) - new Date(b.at))[0] || null;
    const active = (deal && ["In progress", "Stalled"].includes(deal.status)) || ["qualified", "emailed", "in_conversation"].includes(L?.status);
    // v8.02: the opportunity's own follow-up date counts as a plan (a Pipeline card said "No next step" beside "Follow up Tue 24
    // Nov"); when it has passed, it shows as overdue instead of "No next step".
    const etToday = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const fuOpen = deal && deal.next_follow_up && (!deal.stage || (B.DEAL_OPEN || []).includes(deal.stage)) && (!deal.status || ["In progress", "Stalled"].includes(deal.status));
    const followUp = !t && fuOpen ? { date: deal.next_follow_up, late: String(deal.next_follow_up).slice(0, 10) < etToday, when: dateOnly(deal.next_follow_up) } : null;
    const warn = !t && !consult && !followUp && !!active && !L?.merged_into && L?.gate !== "Blocked";
    let due = "", late = false, dueShort = "";
    if (t) { const key = B.taskDueKey(t); late = t.status === "Overdue" || (key !== "9999" && new Date(key) < now);
      due = t.due_at ? B.fmtET(t.due_at) : t.due_date ? dateOnly(t.due_date) : "no due date";
      dueShort = t.due_at ? dateOnly(B.etDate ? B.etDate(t.due_at) : t.due_at) : t.due_date ? dateOnly(t.due_date) : ""; }
    return { task: t, more: Math.max(0, open.length - 1), consult, warn, late, due, dueShort, followUp };
  }
  // The opportunity's follow-up date as the next step (no open task): "Follow up · Overdue · Tue 24 Nov".
  const followHtml = f => `<div><b>Follow up</b> <span class="${f.late ? "rlate" : "muted"}" style="font-size:13.5px">· ${f.late ? "Overdue · " : ""}${esc(f.when)}</span></div><div class="muted" style="font-size:13.5px">The opportunity's follow-up date. Add a task to say what to do.</div>`;
  function nextStep(L, d, deal, E){
    const S = B.S, ns = nextStepOf(L, d, deal), t = ns.task, consult = ns.consult, warn = ns.warn, late = ns.late, due = ns.due;
    return `<section class="rnext${warn ? " none" : ""}" aria-label="Next step"><div class="rnh">Next step</div><div class="rnb">
      ${t ? `<div><b>${esc(t.description)}</b></div><div class="muted" style="font-size:13.5px"><span class="${late ? "rlate" : ""}">${late ? "Overdue · " : "Due "}${esc(due)}</span> · ${esc(t.assigned_to ? S.team[t.assigned_to] || "someone" : "team queue")}${ns.more ? ` · <a href="#" data-go="deal">${ns.more} more open</a>` : ""}</div>`
        : ns.followUp ? followHtml(ns.followUp)
        : `<div>${warn ? "<b>No next step.</b> Nothing is planned for this lead, so it could go quiet. Add a task." : `<span class="muted">Nothing planned.</span>`}</div>`}
      ${consult ? `<div style="font-size:13.5px;margin-top:4px">Next consult: <b>${esc(B.fmtET(consult.at))}</b> <span class="muted">· ${esc(consult.what)}</span></div>` : ""}</div>
      ${E ? `<button class="btn sm${t ? "" : " primary"}" type="button" data-addnext>${t ? "+ Task" : "Add a next step"}</button>` : ""}</section>`;
  }
  function wireNextStep(main, L, deal){ main.querySelector("[data-addnext]")?.addEventListener("click", () => addTask(L, deal)); }

  window.HubRecord = { init(b){ B = b; }, page, refresh, showing, nextStepOf, followHtml };
})();

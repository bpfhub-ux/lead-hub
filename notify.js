// BPF Hub notification inbox (v7.92, Sat 12 Dec 2026; docs/pro-crm-study.html item 6). The bell in the top bar: news about
// you, apart from Tasks (work you planned). Two piles, as Linear and Attio keep them:
//   For me  someone @mentioned you; a person gave you a task; a reply came in on your lead; Claude has a suggestion on your lead
//           waiting for your OK
//   Other   a list imported for you; research you asked for finished; a background job failed (Admins)
// Database triggers write every notification (migration 0385); this file only reads my_notifications and marks them read.
// The count on the bell is what's unread and not yet dealt with (a closed task, an answered reply, a settled suggestion
// count as dealt with). It updates live (Supabase Realtime) and every 2 minutes as a fallback.
// Claude's suggestions follow the AI switch: hidden in the Human view or when "Outcome and Slack suggestions" is off.
(function(){
  "use strict";
  let H = null;
  const N = { at: 0, rows: [], pile: "For me", chan: null, chanFor: null, timer: null, loading: null };
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icon = n => window.HubShell ? HubShell.icon(n) : "";
  const ago = t => { const m = Math.max(0, Math.round((Date.now() - new Date(t).getTime()) / 60e3));
    return m < 1 ? "now" : m < 60 ? m + "m" : m < 1440 ? Math.round(m / 60) + "h" : m < 10080 ? Math.round(m / 1440) + "d" : H.fmtDate(t); };
  const initials = n => String(n || "?").trim().split(/\s+/).slice(0, 2).map(w => w[0] || "").join("").toUpperCase() || "?";
  const aiHidden = () => { try { return !!H.aiView("consult_outcomes").hide; } catch { return false; } };
  const shown = rows => rows.filter(r => r.kind !== "AI suggestion" || !aiHidden());
  const isNew = r => !r.read_at && !r.done;

  // What one notification says, its icon and where it goes.
  const AI_KIND = { "Consult outcome": "a consult's outcome", "Consult detail": "a consult detail", Deal: "a change to the deal", Note: "a note", Sale: "a sale" };
  function view(r){
    const who = r.actor_name ? `<b>${esc(r.actor_name)}</b>` : "", lead = r.lead_name ? `<b>${esc(r.lead_name)}</b>` : "a lead";
    switch (r.kind) {
      case "Mention": return { ic: ["p", initials(r.actor_name)], text: `${who || "Someone"} mentioned you in a note on ${lead}`, sub: r.note_text, href: r.lead ? `#lead/${r.lead}?tab=notes` : "#tasks" };
      case "Task": return { ic: ["p", initials(r.actor_name)], text: `${who || "Someone"} gave you a task${r.lead_name ? ` on ${lead}` : ""}`, sub: r.task_text, href: "#tasks" };
      case "Reply": return { ic: ["", icon("reply")], text: `${lead} replied`, sub: [r.reply_subject, r.reply_category].filter(Boolean).join(" · "), href: "#conversations" };
      case "AI suggestion": return { ic: ["ai", icon("spark")], text: `Claude suggests ${AI_KIND[r.ai_kind] || "something"} for ${lead}: it needs your OK`,
        sub: r.ai_kind === "Consult outcome" ? [r.ai_happened, r.ai_result].filter(Boolean).join(" · ") : "", href: r.ai_kind === "Consult outcome" ? "#consults?v=needs&sug=1" : `#lead/${r.lead}` };
      case "List": return { ic: ["", icon("list")], text: `${who || "A background job"} imported the list <b>${esc(r.list_name || "")}</b> for you`, sub: "", href: r.list ? `#crm?list=${r.list}` : "#lists" };
      case "Research": return { ic: ["", icon("prospect")], text: `Research finished on <b>${esc(r.batch_name || "your list")}</b>`, sub: "The authors you asked for are ready to qualify", href: r.research_batch ? `#vetting/${r.research_batch}` : "#vetting" };   // v8.09 (Fable C19): that list, not All lists
      case "Job": return { ic: ["bad", icon("alert")], text: `<b>${esc(r.job_name || "A background job")}</b> needs a look`, sub: r.job_reason, href: "#macs" };
      default: return { ic: ["", icon("bell")], text: esc(r.kind), sub: "", href: "#today" };
    }
  }

  async function load(force){
    if (!H?.S.me) return [];
    if (!force && Date.now() - N.at < 60e3) return N.rows;
    if (N.loading) return N.loading;
    N.loading = H.sb.from("my_notifications").select("*").order("created_at", { ascending: false }).limit(80)
      .then(({ data, error }) => { if (!error) { N.rows = data || []; N.at = Date.now(); } return N.rows; }, () => N.rows)
      .finally(() => { N.loading = null; });
    return N.loading;
  }
  function paintCount(){
    const dot = document.querySelector("#hBellBtn .dot"), btn = document.getElementById("hBellBtn"); if (!dot || !btn) return;
    const n = shown(N.rows).filter(isNew).length;
    dot.textContent = n > 99 ? "99+" : String(n); dot.hidden = !n;
    // v8.27 (Workbench II batch 4): the bell says "Alerts · n" beside it (the red count stays on narrow screens, where the words hide)
    const lb = btn.querySelector(".hal"); if (lb) lb.textContent = n ? `Alerts · ${n > 99 ? "99+" : n}` : "Alerts";
    btn.classList.toggle("has", !!n);
    btn.setAttribute("aria-label", n ? `Alerts, ${n} new` : "Alerts");
    btn.title = n ? `Alerts: ${n} new` : "Alerts";
  }
  function paintPanel(){
    const p = document.getElementById("nPanel"); if (!p || p.hidden) return;
    const rows = shown(N.rows), mine = rows.filter(r => r.pile === N.pile);
    const cnt = pile => rows.filter(r => r.pile === pile && isNew(r)).length;
    p.querySelectorAll("[data-npile]").forEach(b => { const k = b.dataset.npile, c = cnt(k);
      b.setAttribute("aria-selected", String(k === N.pile)); b.querySelector(".nb").textContent = c || ""; b.querySelector(".nb").hidden = !c; });
    const list = p.querySelector(".nlist");
    list.innerHTML = mine.length ? mine.map(r => { const v = view(r);
      return `<a class="nrow${isNew(r) ? " unread" : ""}${r.done ? " done" : ""}" href="${esc(v.href)}" data-nid="${r.id}">
        <span class="nic ${v.ic[0]}" aria-hidden="true">${v.ic[1]}</span>
        <span class="nt">${v.text}${v.sub ? `<span class="nsub">${esc(v.sub)}</span>` : ""}${r.done && r.pile === "For me" ? `<span class="nstate">Dealt with</span>` : ""}</span>
        <span class="nwhen" title="${esc(H.fmtDate(r.created_at))}">${esc(ago(r.created_at))}</span></a>`; }).join("")
      : `<div class="nempty">${N.pile === "For me" ? "Nothing new for you. Mentions, tasks people give you, replies on your leads and Claude's suggestions for your OK land here." : "Nothing here. Lists imported for you, finished research and failed jobs land here."}</div>`;
    list.querySelectorAll("[data-nid]").forEach(a => a.addEventListener("click", () => {
      const r = N.rows.find(x => x.id === a.dataset.nid); close(false);
      if (r && !r.read_at) { r.read_at = new Date().toISOString(); paintCount(); H.sb.rpc("notifications_mark", { p_ids: [r.id], p_read: true }).then(() => {}, () => {}); }
    }));
    p.querySelector("[data-nall]").disabled = !mine.some(r => !r.read_at);
  }
  function close(focus){
    const p = document.getElementById("nPanel"), b = document.getElementById("hBellBtn"); if (!p) return;
    p.hidden = true; b?.setAttribute("aria-expanded", "false"); if (focus) b?.focus();
  }
  async function open(){
    const p = document.getElementById("nPanel"), b = document.getElementById("hBellBtn"); if (!p) return;
    document.querySelectorAll(".hmenu:not([hidden])").forEach(m => { m.hidden = true; m.previousElementSibling?.setAttribute("aria-expanded", "false"); });
    p.hidden = false; b.setAttribute("aria-expanded", "true");
    p.querySelector(".nlist").innerHTML = N.rows.length ? p.querySelector(".nlist").innerHTML : `<div class="nempty">Loading…</div>`;
    paintPanel();
    await load(true); paintCount(); paintPanel();
    p.querySelector('[aria-selected="true"]')?.focus();
  }

  // Draw the bell into the top bar (#hBell, from shell.js), every time the bar is drawn.
  function mount(bridge){
    H = bridge;
    const host = document.getElementById("hBell"); if (!host || !H.S.me) return;
    host.innerHTML = `<button class="hbtn hbell" id="hBellBtn" type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="nPanel" aria-label="Alerts" title="Alerts">${icon("bell")}<span class="hal">Alerts</span><span class="dot" hidden></span></button>
      <div class="npanel" id="nPanel" role="dialog" aria-label="Alerts" hidden>
        <header><h3>Alerts</h3><button type="button" class="hbtn" data-nall title="Mark all in this tab read" aria-label="Mark all in this tab read">${icon("checkall")}</button></header>
        <div class="ntabs" role="tablist"><button type="button" role="tab" data-npile="For me" aria-selected="true">For me <span class="nb" hidden></span></button><button type="button" role="tab" data-npile="Other" aria-selected="false">Other <span class="nb" hidden></span></button></div>
        <div class="nlist"></div>
        <div class="nfoot"><a href="#tasks">Your tasks are on Tasks</a><a href="#mysettings" title="Switch kinds of notification on or off">Settings</a></div></div>`;
    const btn = host.querySelector("#hBellBtn"), p = host.querySelector("#nPanel");
    btn.addEventListener("click", e => { e.stopPropagation(); p.hidden ? open() : close(); });
    p.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.preventDefault(); close(true); return; }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { const it = [...p.querySelectorAll(".nrow")], i = it.indexOf(document.activeElement);
        if (it.length) { e.preventDefault(); it[e.key === "ArrowDown" ? Math.min(i + 1, it.length - 1) : Math.max(i - 1, 0)].focus(); } }
    });
    p.querySelectorAll("[data-npile]").forEach(b => b.addEventListener("click", () => { N.pile = b.dataset.npile; paintPanel(); }));
    p.querySelector("[data-nall]").addEventListener("click", async () => {
      const { error } = await H.sb.rpc("notifications_mark_all", { p_pile: N.pile });
      if (error) return H.toast("Couldn't mark them read: " + error.message);
      const now = new Date().toISOString(); N.rows.forEach(r => { if (r.pile === N.pile && !r.read_at) r.read_at = now; });
      paintCount(); paintPanel();
    });
    paintCount();
    load().then(paintCount);
    // Live: a new notification for me updates the bell at once (row-level security decides who hears it).
    const me = H.S.me.id;
    if (N.chanFor !== me) {
      N.chan?.unsubscribe(); N.chanFor = me;
      N.chan = H.sb.channel("notify-" + me).on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `team_member=eq.${me}` },
        () => load(true).then(() => { paintCount(); paintPanel(); })).subscribe();
    }
    if (!N.timer) N.timer = setInterval(() => { if (!document.hidden && H?.S.me) load(true).then(() => { paintCount(); paintPanel(); }); }, 120e3);
  }

  window.HubNotify = { mount, refresh: () => load(true).then(() => { paintCount(); paintPanel(); }) };
})();

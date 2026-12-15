// BPF Hub Home additions (v7.99, Sat 12 Dec 2026; docs/pro-crm-study.html item 10, Area 2): what the pros put on Home beside
// meetings and tasks: a few of the person's own numbers for the week, and the records they opened lately.
//   HubHome.init(bridge)            the bridge from index.html (hubBridge())
//   HubHome.weekHtml()              the "My week" strip's frame; HubHome.fillWeek(host, at) fills it from my_week() (migration 0389)
//   HubHome.recentHtml()            the "Recently opened" card's frame; HubHome.fillRecent(host, at) fills it (my_recent_records, 0384)
//   HubHome.kindsHtml(tasks, everyone)  To do counted by kind (HubSpot's sales workspace card), each count a link to Tasks
// Counts only: no amounts for anyone. Each number is a link to the screen with the rows behind it.
(function(){
  "use strict";
  let B = null;
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const n = v => Number(v || 0);
  const pl = (k, w, many) => `${k} ${k === 1 ? w : (many || w + "s")}`;

  // v8.27 (Workbench II batch 4, handoff p01): one strip of six numbers; the week's dates sit under the page title ([data-hwr] there)
  function weekHtml(){ return `<section class="panel hw" id="myWeek" aria-label="My week: your own numbers for this week"><div class="hwt" data-hwt><p class="muted" style="margin:0">Loading…</p></div></section>`; }

  // One tile: label, the big number (a link), a small line, and "n of target" with a meter when the person has a weekly target.
  // tgt: [count, target, what] when the meter measures something other than the big number (e.g. Qualified under Leads moved on)
  function tile(label, big, href, sub, tgt, title){
    const [mv, tv, what] = Array.isArray(tgt) ? tgt : [big, tgt, ""];
    const meter = tv == null ? "" : `<span class="meter" aria-hidden="true"><i style="width:${tv ? Math.min(100, mv / tv * 100).toFixed(1) : 100}%"></i></span><small class="muted">${mv} of ${tv}${what ? " " + esc(what) : ""} target</small>`;
    return `<a class="hwc" href="${href}" ${title ? `title="${esc(title)}"` : ""}><span class="hwl">${esc(label)}</span><b class="hwb">${big}</b>${sub ? `<small class="muted">${sub}</small>` : ""}${meter}</a>`;
  }

  async function fillWeek(host, at){
    const el = host.querySelector("[data-hwt]"); if (!el) return;
    const { data: w, error } = await B.sb.rpc("my_week");
    if (at && location.hash !== at) return;
    if (error || !w) { el.innerHTML = `<p class="late" style="margin:0">Couldn't load your week${error ? ": " + esc(error.message) : ""}.</p>`; return; }
    const T = w.targets || {}, me = B.S.me?.id || "", mon = w.week_start;
    const range = host.querySelector("[data-hwr]"); if (range && mon) range.textContent = `${B.fmtDate(mon)} – ${B.fmtDate(w.week_end)} · My week`;
    const t = k => (T[k] == null ? null : Number(T[k]));
    const sent = new URLSearchParams({ f: "sent", from: mon || "", who: me });
    el.innerHTML = [
      // v8.27: labels per the redesign; "Due this week" (not "Due today"): my_week counts open tasks due from today to Sunday
      tile("Due this week", n(w.tasks_due), "#tasks?v=mine", n(w.tasks_overdue) ? `<span class="late">${n(w.tasks_overdue)} overdue</span>` : "none overdue", null, "Your open tasks due from today to Sunday, and any overdue"),
      tile("Completed", n(w.tasks_done), "#tasks?v=done", "tasks this week", null, "Tasks you completed this week"),
      tile("Consults", n(w.consults), "#consults?v=up", `${n(w.consults_booked)} booked · ${n(w.consults_held)} held`, t("consults_booked") != null ? [n(w.consults_booked), t("consults_booked"), "booked"] : t("consults_held") != null ? [n(w.consults_held), t("consults_held"), "held"] : null, "Consults you take this week (canceled and practice calls left out)"),
      tile("Replies", n(w.replies_waiting), "#conversations", n(w.replies_waiting) ? "waiting on your leads" : "all answered", null, "Real replies not yet answered on leads or conversations you own"),
      tile("Leads moved", n(w.leads_moved), `#reports/weekly?owner=me&range=this_week`, `${n(w.qualified)} qualified`, t("qualified") != null ? [n(w.qualified), t("qualified"), "Qualified"] : null, "Leads whose status you changed this week"),
      tile("Emails sent", n(w.emails_sent), "#emails?" + sent, "by you this week", t("emails_sent"), "Emails you sent this week"),
      ...(n(w.won) || t("won") != null ? [tile("Won", n(w.won), "#pipeline", "opportunities you own", t("won"), "Opportunities you own won this week (counted, never valued)")] : [])
    ].join("");
  }

  function recentHtml(){ return `<section class="panel hr" id="recentOpened"><header><h3>Recently opened</h3></header><div data-hrl><p class="muted" style="margin:0">Loading…</p></div></section>`; }
  const KIND_HREF = { Lead: id => "#lead/" + id, Contact: id => "#contact/" + id, Product: id => "#product/" + id, Order: id => "#order/" + id };
  const KIND_ICON = { Lead: "leads", Contact: "contacts", Product: "products", Order: "orders" };
  async function fillRecent(host, at){
    const el = host.querySelector("[data-hrl]"); if (!el) return;
    const { data, error } = await B.sb.from("my_recent_records").select("kind,record,label,sub,seen_at").order("seen_at", { ascending: false }).limit(5);
    if (at && location.hash !== at) return;
    if (error) { el.innerHTML = `<p class="late" style="margin:0">Couldn't load: ${esc(error.message)}</p>`; return; }
    const rows = data || [];
    el.innerHTML = rows.length ? `<ul class="hrl">${rows.map(r => `<li><a href="${(KIND_HREF[r.kind] || KIND_HREF.Lead)(r.record)}"><span class="ic" aria-hidden="true">${window.HubShell?.icon ? HubShell.icon(KIND_ICON[r.kind] || "leads") : ""}</span><span class="hrn"><b>${esc(r.label || "(no name)")}</b><small class="muted">${esc(r.kind)}${r.sub ? " · " + esc(B.statusLabel && r.kind === "Lead" ? B.statusLabel(r.sub) : r.sub) : ""}</small></span><small class="muted hrw">${esc(ago(r.seen_at))}</small></a></li>`).join("")}</ul>`
      : `<p class="muted" style="margin:0">Records you open (leads, contacts, products, orders) show here.</p>`;
  }
  function ago(t){ const m = Math.round((Date.now() - new Date(t)) / 6e4); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"; }

  // To do by kind: the due tasks counted by their type, each a link to Tasks filtered to it (a green tick when a kind is clear).
  const KIND_NAME = { "Answer reply": "Reply", "Consult prep": "Prep", "Consult outcome": "Outcome", "Next step": "Next step", "Follow up": "Follow up" };
  function kindsHtml(tasks, everyone){
    if (!tasks || !tasks.length) return "";
    const by = {}; tasks.forEach(t => { const k = t.type || "Other"; by[k] = (by[k] || 0) + 1; });
    const main = ["Answer reply", "Follow up", "Consult prep", "Consult outcome"], keys = [...new Set([...main.filter(k => by[k] || main.includes(k)), ...Object.keys(by)])];
    return `<div class="hk" aria-label="To do by kind">${keys.map(k => `<a href="#tasks?v=${everyone ? "today" : "mine"}&type=${encodeURIComponent(k)}" class="${by[k] ? "" : "clear"}" title="${esc(k)}">${by[k] ? "" : "✓ "}${esc(KIND_NAME[k] || k)} <b>${by[k] || 0}</b></a>`).join("")}</div>`;
  }

  window.HubHome = { init(b){ B = b; }, weekHtml, fillWeek, recentHtml, fillRecent, kindsHtml };
})();

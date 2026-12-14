// BPF Hub facts pane (v7.96, Sat 12 Dec 2026; docs/pro-crm-study.html item 8, Intercom's third pane): the person's key facts
// beside a conversation, so nobody opens another page to answer. Used by Outreach › Conversations.
//   HubFacts.init(bridge)        the bridge from index.html (hubBridge())
//   await HubFacts.load(leadId)  -> data (the lead, its opportunity, open tasks, calls, Calendly bookings, the contact's orders)
//   HubFacts.html(data)          -> the pane's HTML
//   HubFacts.wire(host, data, reload)  the pane's buttons (+ Task)
// What it shows: name (a link to the full record), lead status, Gatekeeper (with its reason when not Clear), program; the Next
// step (HubRecord.nextStepOf, the same as the record page and the Pipeline cards: next open task, next consult, a warning when
// nothing is planned); stage, owner, email, last consult, open tasks, best series, books, source, links; the contact's recent
// orders by name, date and status. Money (lifetime value) shows only to Admins; nobody else is sent an amount.
// The Human / AI switch applies: in the Human view, values AI filled in are left out, as on the record page.
(function(){
  "use strict";
  let B = null;
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ok = r => (r && !r.error ? r.data : null);

  async function load(leadId){
    const sb = B.sb, admin = B.S.me?.app_role === "Admin";
    const [l, op, tk, cl, ci] = await Promise.all([
      sb.from("leads").select("*").eq("id", leadId).maybeSingle(),
      sb.from("opportunities").select("id,lead,stage,status,program,next_follow_up,owner,created_at").eq("lead", leadId).order("created_at", { ascending: false }),
      sb.from("task_board").select("id,lead,description,status,due_date,due_at,assigned_to").eq("lead", leadId).in("status", ["Open", "Overdue"]),
      sb.from("calls").select("id,lead,starts_at,status,call_type,result").eq("lead", leadId).order("starts_at", { ascending: false }),
      sb.from("calendly_invitees").select("id,lead,status,rescheduled,call,calendly_events!inner(name,status,start_at)").eq("lead", leadId)]);
    const L = ok(l);
    if (!L) return { missing: true, error: l?.error?.message || "" };
    let orders = [], money = null, contact = null;
    if (L.contact) {
      const [c, o, m] = await Promise.all([
        sb.from("contacts").select("id,name,stage").eq("id", L.contact).maybeSingle(),
        sb.from("order_facts").select("tc_order,order_id,ordered_at,products,status").eq("contact", L.contact).order("ordered_at", { ascending: false }).limit(5),
        admin ? sb.from("contact_money").select("ltv_cents").eq("contact", L.contact).maybeSingle() : Promise.resolve({ data: null })]);
      contact = ok(c); orders = ok(o) || []; money = admin ? ok(m) : null;
    }
    return { L, opps: ok(op) || [], tasks: ok(tk) || [], calls: ok(cl) || [], cal: ok(ci) || [], contact, orders, money, admin };
  }

  function html(d){
    if (!d) return `<p class="muted">Loading…</p>`;
    if (d.missing) return `<p class="muted">This person's lead isn't here${d.error ? ": " + esc(d.error) : ""}.</p>`;
    const S = B.S, L = d.L, deal = B.recDeal(d);
    const V = B.aiTier() === "human" ? Object.fromEntries(Object.entries(L).map(([k, v]) => [k, B.aiHidden(L, k) ? null : v])) : L;
    const ns = window.HubRecord?.nextStepOf ? HubRecord.nextStepOf(L, { tasks: d.tasks, calls: d.calls, cal: d.cal }, deal) : null;
    const held = d.calls.find(c => c.starts_at && new Date(c.starts_at) <= Date.now() && /^(Held|Completed)$/.test(c.status || ""));
    const gate = L.gate || "—", gtip = B.gateTip(L);
    const pills = [L.status ? HubPill.html(B.statusLabel(L.status), "status", L.status, "Lead status") : "",
      HubPill.html("Gatekeeper: " + gate, "gate", L.gate, gtip || "Set by the Gatekeeper"), V.tier ? HubPill.html(V.tier, "program", V.tier, "Program") : ""].join(" ");
    const links = [B.extLink(V.website, "Website"), B.extLink(V.amazon_author_page, "Amazon"), B.extLink(B.igLink(V.instagram), "Instagram"), B.extLink(V.facebook, "Facebook")].filter(Boolean).join(" · ");
    const row = (k, v) => v == null || v === "" ? "" : `<span>${esc(k)}</span><span>${v}</span>`;
    const next = ns ? `<section class="wpnext${ns.warn ? " none" : ""}" aria-label="Next step"><div class="wph">Next step</div>
        ${ns.task ? `<div><b>${esc(ns.task.description)}</b></div><div class="muted"><span class="${ns.late ? "rlate" : ""}">${ns.late ? "Overdue · " : "Due "}${esc(ns.due)}</span> · ${esc(ns.task.assigned_to ? S.team[ns.task.assigned_to] || "someone" : "team queue")}${ns.more ? ` · ${ns.more} more open` : ""}</div>`
          : ns.followUp && HubRecord.followHtml ? HubRecord.followHtml(ns.followUp)
          : `<div>${ns.warn ? "<b>No next step.</b> Nothing is planned, so this could go quiet." : `<span class="muted">Nothing planned.</span>`}</div>`}
        ${ns.consult ? `<div>Next consult: <b>${esc(B.fmtET(ns.consult.at))}</b> <span class="muted">· ${esc(ns.consult.what)}</span></div>` : ""}
        ${B.canEdit() && !L.merged_into ? `<button class="btn sm${ns.task ? "" : " primary"}" type="button" data-fxtask>${ns.task ? "+ Task" : "Add a next step"}</button>` : ""}</section>` : "";
    const ords = d.orders.length ? `<div class="wph" style="margin-top:12px">Recent orders</div>${d.orders.map(o => `<div class="wpord"><a href="#order/${esc(o.tc_order)}">#${esc(o.order_id)}</a> <span class="muted">· ${esc(B.fmtDate(o.ordered_at))}</span> ${o.status ? HubPill.html(o.status, "order", o.status) : ""}
        ${(o.products || []).length ? `<div class="muted">${(o.products || []).slice(0, 3).map(esc).join(", ")}${o.products.length > 3 ? ` +${o.products.length - 3}` : ""}</div>` : ""}</div>`).join("")}` : "";
    return `<div class="wpfh"><a class="wpname" href="#lead/${esc(L.id)}">${esc(L.name || "Lead")}</a></div>
      <div class="wppills">${pills}</div>
      ${gtip ? `<div class="wpgate g-${esc(L.gate)}">${esc(gtip).replace(/\n/g, "<br>")}</div>` : ""}
      ${L.merged_into ? `<div class="wpgate g-Blocked">Merged into <a href="#lead/${esc(L.merged_into)}">another lead</a>.</div>` : ""}
      ${next}
      <div class="orkv wpkv">
        ${row("Stage", deal ? `${esc(B.shortStage(deal.stage, L))} <span class="muted">· ${esc(deal.status)}</span>` : `<span class="muted">No opportunity</span>`)}
        ${row("Owner", esc(S.team[L.owner] || "nobody"))}
        ${row("Email", V.email ? esc(V.email) + (V.email_status ? ` <span class="muted">(${esc(B.esLabel(V.email_status))})</span>` : "") : "—")}
        ${row("Last consult", held ? `${esc(B.fmtDate(held.starts_at))} <span class="muted">· ${esc(held.call_type || "Consult")}${held.result ? " · " + esc(held.result) : ""}</span>` : "—")}
        ${row("Open tasks", String(d.tasks.length))}
        ${row("Best series", V.best_series ? esc(V.best_series) : "")}
        ${row("Books", V.book_count ? esc(V.book_count) : "")}
        ${row("Source", esc(L.source || ""))}
        ${row("Customer", d.contact ? `<a href="#contact/${esc(d.contact.id)}">${esc(d.contact.stage || "Contact")}</a>` : "")}
        ${d.admin && d.money ? row("Lifetime value", esc(B.usdTxt(d.money.ltv_cents))) : ""}
        ${row("Links", links)}
      </div>
      ${ords}
      <div style="margin-top:12px"><a class="btn sm" href="#lead/${esc(L.id)}">Open the full record</a></div>`;
  }

  function wire(host, d, reload){
    host.querySelector("[data-fxtask]")?.addEventListener("click", async () => {
      const L = d.L, deal = B.recDeal(d);
      const row = await B.askNewTask("New task for " + (L.name || "this lead"), L.id); if (!row) return;
      const { error } = await B.sb.from("tasks").insert({ ...row, opportunity: deal && ["In progress", "Stalled"].includes(deal.status) ? deal.id : null });
      if (error) return B.toast("Couldn't add the task: " + error.message);
      B.recDrop?.(L.id); B.toast("Task added"); reload?.();
    });
  }

  window.HubFacts = { init(b){ B = b; }, load, html, wire };
})();

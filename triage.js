// BPF Hub Qualify triage queue (v7.97, Sat 12 Dec 2026; docs/pro-crm-study.html item 8 and Area 7, the Linear / Intercom
// triage pattern). Prospecting › Qualify opens on this queue; the spreadsheet stays one click away as "Table".
//   HubTriage.init(bridge)   the bridge from index.html (hubBridge())
//   HubTriage.view(listId)   draw the queue (#vetting, #vetting/<list id>; ?view=queue)
// Three panes: the queue on the left (every researched author waiting for a yes or no, in the Table's work-queue order:
// consults coming up first, then what needs a person, closest to done first, then what Claude is working on, greyed; the count
// is the backlog), the author in the middle (flags, the Gatekeeper, Claude's Clear / Look closer, the program, the decision,
// what research found with where each fact came from), the evidence on the right (ranks with who read them and when, the
// screenshot, series candidates and books, author details, pen names, trad evidence).
// The rules of the Qualify step (.claude/skills/qualify-leads/SKILL.md) hold here as in the Table:
//   - No ranks, no program: with no paid Kindle rank on file, Claude's catalog guess is not offered as the program and Approve
//     stays off until real ranks come in (Upload screenshots, read by the screenshot job, or Add ranks typed by a person) or a
//     person picks the program. Claude no longer opens Amazon itself (removed v7.98, migration 0388; Kyle, Sat 12 Dec 2026).
//   - A person decides; nothing is approved by itself. A program that differs from Claude's needs a reason (askReason).
//   - The Gatekeeper (qualify_row_gate) is checked for each author; Blocked asks before approving (it stays out of outreach),
//     and if the check can't run, Approve stays off.
//   - Rows Claude is working on (reading screenshots, checking Amazon, in line) can't be decided until it finishes.
// Keys (keys.js; never while typing): A Approve · P then 1-3, or 1-3, Change program · X Disqualify · S Skip (to the end of the
// queue, undecided) · → or J Next · ← or K Previous · R Add ranks.
(function(){
  "use strict";
  let B = null;
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const FACTS = ["publishing_type", "publisher", "best_series", "book_count", "series_count", "email", "website", "website_contact_page", "facebook", "instagram", "amazon_author_page", "pen_names", "newsletter_signup", "socials_searched", "rank_notes"];
  const Q_WORKING = ["Reading screenshots", "Claude is checking", "In line for Amazon"];
  const NS_TIP = { "Needs ranks": "No real Amazon ranks yet: Upload screenshots of their All Books and book pages (Claude reads the screenshots), or do the whole list at once in a Screenshot round, or Add ranks yourself.",
    "In line for Amazon": "Was waiting for Claude's Amazon check, which was removed: upload screenshots or add ranks.", "Claude is checking": "Was in Claude's Amazon check, which was removed: upload screenshots or add ranks.",
    "Needs a program": "Ranks are on file. Pick the program, then Approve.", "Check, then approve": "A program is set (Claude's suggestion or a person's pick). Check it, then Approve or Disqualify.",
    "Maybe trad: check": "Research found a traditional publisher. Disqualify (Traditional), or change Trad or indie to Indie or Hybrid and it moves on to ranks.",
    "Not sure who this is": "Research couldn't tell who this is. Look yourself, or Disqualify.", "Amazon check paused": "Amazon showed a robot check, so Claude stopped. Kyle resumes it.",
    "Reading screenshots": "Claude is reading the uploaded screenshots.", "No Amazon page found": "Claude found no Amazon author page. Add ranks by hand, or Disqualify.",
    "Screenshot failed": "A screenshot couldn't be read. Read screenshots again, upload a clearer one, or Add ranks." };
  const seqOn = () => { try { return localStorage.getItem("bpf-qualify-startseq") !== "0"; } catch { return true; } };
  const seqSet = v => { try { localStorage.setItem("bpf-qualify-startseq", v ? "1" : "0"); } catch {} };
  const n0 = v => v == null ? "" : Number(v).toLocaleString();

  // ---------- the queue's data (the same rows and order as the Table) ----------
  async function loadQueue(listId){
    const sb = B.sb;
    // v8.02: the lists and the waiting rows load side by side (blind-test lists are dropped here, not in the query)
    const [{ data: batches, error }, waiting] = await Promise.all([sb.from("research_batches").select("id,name,purpose").or("purpose.is.null,purpose.neq.Blind test"),
      B.fetchAll(() => sb.from("research_rows").select("*").neq("research_status", "Not researched").is("lead", null).eq("decision", "Waiting").order("row_number"))]);
    if (error) throw error;
    const bn = Object.fromEntries((batches || []).map(x => [x.id, x]));
    const all = waiting.filter(r => bn[r.batch]);
    const lists = {}; all.forEach(r => lists[r.batch] = (lists[r.batch] || 0) + 1);
    const rows = all.filter(r => !listId || r.batch === listId), ids = rows.map(r => r.id);
    const NS = {}, CL = {}, RK = {}, NL = {}, QC = {}, SL = {};
    if (ids.length) {
      const ls = [...new Set(rows.map(r => r.src_lead).filter(Boolean))];
      const [ns, cl, nl, bks, qcs, sl] = await Promise.all([
        B.fetchAllIn(ids, p => sb.from("qualify_status").select("*").in("research_row", p)),
        B.aiOn("qualify_clear") ? B.fetchAllIn(ids, p => sb.from("qualify_clear").select("research_row,clear_status,flags,deciding_rank,deciding_title,rank_confidence,near_cut,margin,gate_why,screenshot_path").in("research_row", p)) : [],
        B.fetchAllIn(ids, p => sb.from("newsletter_signups").select("research_row,status,signup_url,note").in("research_row", p)),
        // v8.04 (Opus test, Slow): each book's ranks come with it (one round trip fewer)
        B.fetchAllIn(ids, p => sb.from("books").select("id,research_row,title,kindle_price,book_ranks(book,kindle_rank,top_category,top_category_rank,seen_on,seen_by,source,source_url)").in("research_row", p)),
        ls.length ? B.fetchAllIn(ls, p => sb.from("calls").select("lead,starts_at,status").in("lead", p).gte("starts_at", new Date().toISOString())) : [],
        // v8.46 (migration 0512, add-on second_look): what the second Claude found
        B.aiOn("second_look") ? B.fetchAllIn(ids, p => sb.from("second_looks").select("research_row,status,same_person,summary,done_at,second_look_findings(kind,field,value,source_url,why,outcome)").in("research_row", p)) : []]);
      sl.forEach(x => SL[x.research_row] = x);
      ns.forEach(x => NS[x.research_row] = x); cl.forEach(x => CL[x.research_row] = x); nl.forEach(x => NL[x.research_row] = x);
      const rks = bks.flatMap(b => b.book_ranks || []).sort((a, b) => String(b.seen_on || "").localeCompare(String(a.seen_on || "")));
      const bk = Object.fromEntries(bks.map(x => [x.id, x])), seen = new Set();
      rks.forEach(k => { if (seen.has(k.book)) return; seen.add(k.book); const b = bk[k.book]; if (!b) return;
        (RK[b.research_row] = RK[b.research_row] || []).push({ title: b.title, rank: k.kindle_rank, on: k.seen_on, by: k.seen_by, cat: k.top_category, catRank: k.top_category_rank, url: k.source_url,
          shot: /^Screenshot uploaded by/.test(k.source || ""), chrome: /^Read from Amazon in .*Chrome by Claude/.test(k.source || ""), free: b.kindle_price != null && Number(b.kindle_price) === 0 }); });
      Object.values(RK).forEach(l => l.sort((a, b) => a.rank - b.rank));
      qcs.filter(c => !/^Canceled/.test(c.status || ""))
        .forEach(c => { if (!QC[c.lead] || c.starts_at < QC[c.lead]) QC[c.lead] = c.starts_at; });
    }
    return { bn, lists, total: all.length, rows, NS, CL, RK, NL, QC, SL };
  }

  async function view(listId){
    const sb = B.sb, S = B.S, main = document.getElementById("main"), at = location.hash;
    const [, Q] = await Promise.all([Promise.all([B.teamNames(), B.loadBadMail()]), loadQueue(listId)]);   // v8.04: side by side
    if (location.hash !== at) return;
    const { bn, NS, CL, RK, NL, QC, SL } = Q, E = B.canEdit();
    const ns = r => (NS[r.id] || {}).next_step || "";
    const clView = () => B.aiView("qualify_clear"), clOf = r => clView().hide ? null : CL[r.id] || null;
    const bestRank = r => (RK[r.id] || []).find(x => !x.free) || null;
    const consult = r => r.src_lead ? QC[r.src_lead] || null : null;
    const stage = r => { const st = ns(r);
      if (st === "Check, then approve") return clOf(r)?.clear_status === "Look closer" ? 1 : 2;
      if (st === "Needs a program") return 3;
      if (["Needs ranks", "Screenshot failed", "No Amazon page found", "Amazon check paused"].includes(st)) return 4;
      if (["Maybe trad: check", "Not sure who this is"].includes(st)) return 5;
      if (Q_WORKING.includes(st)) return 9;
      return 6; };
    const order = r => { const c = consult(r), added = Date.parse((NS[r.id] || {}).added_to_qualify || r.updated_at || "") || 0;
      return c && stage(r) !== 9 ? Date.parse(c) : 1e15 + stage(r) * 1e13 + added; };
    const rows = Q.rows.slice().sort((a, b) => order(a) - order(b));
    const skipped = new Set();
    const queue = () => [...rows.filter(r => !skipped.has(r.id)), ...rows.filter(r => skipped.has(r.id))];
    let curId = rows.some(r => r.id === S.v1Id) ? S.v1Id : rows[0]?.id || null, det = null, gate = {};
    const working = r => Q_WORKING.includes(ns(r));
    // The program on the row: a person's pick, or Claude's only when real paid ranks are on file ("no ranks, no program").
    const programOf = r => r.program_confirmed || (bestRank(r) && r.research_status !== "Rank needed" ? (r.f || {}).tier_suggested || "" : "");
    const progWhy = r => r.program_confirmed ? "your team's pick" : programOf(r) ? "Claude's suggestion from the ranks" : (r.f || {}).tier_suggested ? "none yet: no real Amazon ranks on file, so Claude's catalog guess isn't used" : "not picked yet";
    const clearRows = () => rows.filter(r => clOf(r)?.clear_status === "Clear" && !r.lead && r.decision === "Waiting");
    const viewSeg = () => `<span class="wpseg" role="group" aria-label="Show as"><a href="#vetting${listId ? "/" + esc(listId) : ""}?view=queue" aria-current="page">Queue</a><a href="#vetting${listId ? "/" + esc(listId) : ""}?view=table" data-qview="table">Table</a><a href="#vetting${listId ? "/" + esc(listId) : ""}?view=round" title="Screenshot a whole list's authors in one go: one numbered list of Amazon links, one drop area">Screenshot round</a></span>`;
    const head = () => `<div class="inline" style="gap:10px;flex-wrap:wrap;align-items:center"><h2 style="margin:0">Qualify</h2>${viewSeg()}
        <select id="tqPick" aria-label="List" style="padding:4px 8px;border:1px solid var(--line);border-radius:8px;background:var(--bg)"><option value="">All lists (${Q.total})</option>${Object.keys(Q.lists).map(k => `<option value="${esc(k)}" ${k === listId ? "selected" : ""}>${esc(bn[k].name)} (${Q.lists[k]})</option>`).join("")}</select>
        ${E && clearRows().length ? `<button class="btn sm" type="button" id="tqClear">Approve all Clear (${clearRows().length})</button>` : ""}
        <span style="flex:1"></span>${E ? `<label class="sh-tog" title="Approving starts the author's program sequence: email 1 waits in Emails › To review"><input type="checkbox" id="tqSeq" ${seqOn() ? "checked" : ""}> Start their sequence on Approve</label>` : ""}</div>
      <div class="wpkeys" aria-label="Keyboard shortcuts">Keys: ${E ? `<span><kbd>A</kbd> Approve</span><span><kbd>P</kbd> or <kbd>1</kbd>–<kbd>3</kbd> Change program</span><span><kbd>X</kbd> Disqualify</span>` : ""}<span><kbd>S</kbd> Skip</span><span><kbd>→</kbd> <kbd>J</kbd> Next</span><span><kbd>←</kbd> <kbd>K</kbd> Previous</span>${E ? `<span><kbd>R</kbd> Add ranks</span>` : ""}</div>`;

    if (!rows.length) {
      main.innerHTML = `<div class="view" style="gap:10px">${head()}<div class="panel">Nothing waiting to be qualified${listId && bn[listId] ? " in " + esc(bn[listId].name) : ""}. Authors arrive here when Research finishes.</div></div>`;
      wireHead(); return;
    }

    // ---------- drawing ----------
    // v8.04 (Opus test B7): a row a person took on by hand wasn't researched; say so
    const resWord = r => r.by_hand_by && r.research_status === "Researched" ? "Filled in by hand (not researched)" : r.research_status;
    function item(r){
      const b = bestRank(r), c = consult(r), cl = clOf(r), p = programOf(r), st = ns(r);
      return `<button type="button" class="wpi${working(r) ? " dim" : ""}" data-tq="${esc(r.id)}" ${r.id === curId ? 'aria-current="true"' : ""}>
        <div class="t1"><b>${esc(r.name)}</b><span class="muted">${b ? "#" + n0(b.rank) : "no rank"}</span><span class="tqchev" aria-hidden="true">›</span></div>
        <div class="t2" title="${esc(NS_TIP[st] || "")}">${esc(st || resWord(r))}${skipped.has(r.id) ? " · skipped" : ""}</div>
        <div class="t3">${p ? HubPill.html(p, "program", p) : ""}${cl ? `<span class="pill ${cl.clear_status === "Clear" ? "t-good" : "t-warn"}">${esc(cl.clear_status)}</span>` : ""}${c ? `<span class="pill t-info" title="Consult ${esc(B.fmtTime(c))}">Consult ${esc(B.fmtDate(B.etDate(c)).replace(/ \d{4}$/, ""))}</span>` : ""}</div></button>`;
    }
    // v8.04 (Opus test B7): what the imported file (or the lead record) already says, for a fact research hasn't filled
    const RAW_KEYS = { email: [/^e-?mail$/i, /e-?mail/i], website: [/^web ?site$|^site$/i, /web/i], best_series: [/^best series$/i, /series/i], pen_names: [/pen ?name|pseudonym/i],
      amazon_author_page: [/amazon/i], facebook: [/facebook|^fb$/i], instagram: [/insta/i], website_contact_page: [/contact/i], book_count: [/^books?$|book ?count|number of books/i] };
    function fileFact(r, k){
      const res = RAW_KEYS[k], raw = r.raw || {}; if (!res) return null;
      for (const re of res) { const h = Object.keys(raw).find(x => re.test(x) && !(k !== "website_contact_page" && /contact/i.test(x)) && !(k === "email" && /other|alt|second/i.test(x)));
        const v = h != null ? String(raw[h] ?? "").trim() : ""; if (v && !/^(n\/?a|none|not found|-+)$/i.test(v)) return { v, col: h }; }
      return null;
    }
    function factRow(r, def){
      const [k, label, type] = def, m = (r.ai || {})[k], v0 = m && B.aiView("lead_research").hide ? null : (r.f || {})[k];
      let ff = v0 == null || v0 === "" ? fileFact(r, k) : null;
      if (ff && type === "email" && B.fieldCheck("email", ff.v).err) ff = null;   // v8.09 (F10): the import left a bad email off; so does Qualify
      const v = ff ? ff.v : v0;
      // v8.09 (F10): only a real web link is shown as a link ("htp:/broken url" and javascript: links are plain text)
      const shown = v == null || v === "" ? `<span class="muted">—</span>` : ((type === "url" || /^https?:\/\//.test(String(v))) && !B.fieldCheck("url", v).err) ? `<a href="${B.escU(v)}" target="_blank" rel="noopener noreferrer" style="word-break:break-all">${esc(String(v).replace(/^https?:\/\/(www\.)?/, "").slice(0, 80))}</a>` : esc(Array.isArray(v) ? v.join(", ") : v);
      const bad = k === "email" ? B.badMailTip(v) : k === "amazon_author_page" && B.isAmazonSearch(v) ? "Only an Amazon search, not their author page." : "";
      const ai = m && B.aiView("lead_research").cls;
      return `<tr><td>${esc(label)}</td><td data-tqf="${esc(k)}" style="${bad ? "box-shadow:inset 0 0 0 2px var(--bad);border-radius:4px;" : ai ? "box-shadow:inset 0 0 0 2px var(--ai-line);border-radius:4px;" : ""}">${shown}${bad ? `<br><small style="color:var(--bad)">${esc(bad)}</small>` : ""}${ff ? `<br><small class="muted">From the imported file ("${esc(ff.col)}"), not checked yet</small>` : ""}${m ? `<br><small class="muted">From ${esc(m.by || "Claude")}${m.at ? ", " + esc(m.at) : ""}: ${esc(m.how || "no source given")}</small>` : ""}</td>
        <td style="width:64px">${E && type !== "check" ? `<button type="button" class="btn sm" data-tqedit="${esc(k)}">Edit</button>` : ""}</td></tr>`;
    }
    // v8.45 (migration 0499): the best series with its runner-up under it. "Use this instead" swaps the two (swap back to undo);
    // Check + why when the pick is less certain. The add-on best_series_runner_up off, or the Human view: the best series alone.
    const ruView = () => B.aiView("best_series_runner_up"), altOf = r => ruView().hide ? "" : (r.f || {}).best_series_alt || "";
    function bestSeriesRow(r){
      const f = r.f || {}, m = (r.ai || {}).best_series, best = m && B.aiView("lead_research").hide ? "" : f.best_series || "", alt = best ? altOf(r) : "";
      const chk = best && !ruView().hide && f.best_series_confidence === "Check", ch = det?.choice;
      const by = best && !m && ch && ch.to_name === best ? `Chosen by ${S.team[ch.chosen_by] || "a teammate"}, ${B.fmtDate(B.etDate(ch.chosen_at))}` : "";
      const ring = ruView().cls ? ' style="box-shadow:inset 0 0 0 2px var(--ai-line)"' : "";
      return `<div><dt>Best series</dt><dd>${best ? `<b>${esc(best)}</b>` : `<span class="muted">Not picked yet</span>`}${chk ? ` <span class="pill t-warn"${ring}>Check</span><br><small class="muted">${esc(f.best_series_confidence_why || "The ranks don't settle it")}</small>` : ""}${by ? `<br><small class="muted">${esc(by)}</small>` : ""}
          ${alt ? `<div class="tqor">Or: ${esc(alt)}${E ? ` <button type="button" class="btn sm" data-tqswap ${working(r) ? "disabled" : ""} aria-label="${esc(`Use ${alt} as the best series instead of ${best}`)}">Use this instead</button>` : ""}</div>` : ""}</dd><dd></dd></div>`;
    }
    function summary(r){
      const f = r.f || {}, st = ns(r), cl = clOf(r), g = gate[r.id], p = programOf(r), q = queue(), i = q.findIndex(x => x.id === r.id);
      const flags = [
        working(r) ? [`Claude is working on this author (${st}). Decide once it finishes.`, ""] : null,
        !bestRank(r) && !r.program_confirmed ? ["No real Amazon ranks on file, so there is no program yet. Upload screenshots of their Amazon pages or Add ranks; or pick the program yourself.", ""] : null,
        r.research_status === "Can't tell who this is" ? ["Claude couldn't tell who this is.", "bad"] : null,
        r.research_status === "Not a fit (trad)" ? ["Claude thinks this author is traditionally published. Check, then Disqualify (Traditional) or change Trad or indie.", ""] : null,
        g?.err ? [`The Gatekeeper check didn't run: ${g.err}. Don't approve until it does.`, "bad"] : null,
        g && !g.err && g.gate && g.gate !== "Clear" ? [`Gatekeeper: ${g.gate}${g.why ? " · " + g.why : ""}${g.gate === "Blocked" ? ". Approving adds them as Qualified, but the Gatekeeper keeps them out of every email and sequence." : ""}`, g.gate === "Blocked" ? "bad" : ""] : null,
        r.src_lead ? ["Already a lead in the CRM: approving updates that lead.", ""] : null,
        consult(r) ? [`Consult coming up: ${B.fmtTime(consult(r))}.`, ""] : null].filter(Boolean);
      const canApprove = approveBlock(r) === "";
      // v8.29 (Workbench II batch 5): the split view's author card: the review reason and next action, the full Amazon link, the
      // best rank with its source, Claude's Clear / Look closer, the program and the decision, together. One solid button: Approve
      // when it can be approved, otherwise the step that's next (Upload screenshots or Add ranks).
      const b = bestRank(r), am = f.amazon_author_page, srcAi = !!b && (b.shot || b.chrome), reason = st || resWord(r);
      const needRanks = !b && ["Needs ranks", "Screenshot failed", "No Amazon page found", "Amazon check paused", "In line for Amazon", "Claude is checking"].includes(st);
      const shotsOn = B.aiOn("qualify_screenshots"), rankBtns = E ? `${shotsOn ? `<button type="button" class="btn sm${needRanks && !canApprove ? " primary" : ""}" data-tqr="upload" title="Drop, paste or choose screenshots of their All Books and book pages; Claude reads them">Upload screenshots</button>` : ""}<button type="button" class="btn sm${needRanks && !canApprove && !shotsOn ? " primary" : ""}" data-tqr="add">Add ranks <kbd>R</kbd></button>` : "";
      return `<div class="tqhd"><h3>${esc(r.name)}</h3><span class="muted" style="font-size:13px">${i + 1} of ${q.length}</span>${b ? `<span class="pill t-info" title="Where the best rank came from">${srcAi ? "AI source" : "Human source"}</span>` : ""}</div>
        <div class="muted" style="font-size:13.5px">${esc(bn[r.batch]?.name || "")} · row ${esc(r.row_number)}${r.genre ? " · " + esc(r.genre) : ""} · ${esc(resWord(r))}${st ? ` · <b title="${esc(NS_TIP[st] || "")}">${esc(st)}</b>` : ""}</div>
        <div class="tqwhy"><b>${esc(reason)}</b>${NS_TIP[st] ? ` · ${esc(NS_TIP[st])}` : ""}</div>
        ${flags.map(([t, c]) => `<div class="wpflag ${c}">${esc(t)}</div>`).join("")}
        <dl class="tqf">
          <div><dt>Amazon author page</dt><dd>${am ? `<a class="tqurl" href="${B.escU(am)}" target="_blank" rel="noopener noreferrer">${esc(am)}</a>${B.isAmazonSearch(am) ? `<br><small style="color:var(--bad)">Only an Amazon search, not their author page.</small>` : ""}` : `<span class="muted">None on file</span>`}</dd><dd class="tqa">${am ? `<a class="btn sm" href="${B.escU(am)}" target="_blank" rel="noopener noreferrer">${B.isAmazonSearch(am) ? "Amazon search ↗" : "Open ↗"}</a>` : ""}</dd></div>
          <div><dt>Best rank</dt><dd>${b ? `<b>#${n0(b.rank)}</b> ${esc(b.title)}<br><small class="muted">Source: ${esc(b.by || "")}${b.shot ? "'s screenshot, read by Claude" : b.chrome ? "'s Chrome, read by Claude" : ""}${b.on ? " · " + esc(B.fmtDate(b.on)) : ""}</small>` : `<span class="muted">No paid Kindle rank on file</span>`}</dd><dd class="tqa">${rankBtns}</dd></div>
          ${bestSeriesRow(r)}
          <div><dt>Clear / Look closer</dt><dd>${cl ? `<span class="pill ${cl.clear_status === "Clear" ? "t-good" : "t-warn"}"${clView().cls ? ' style="box-shadow:inset 0 0 0 2px var(--ai-line)"' : ""}>${esc(cl.clear_status)}</span>${(cl.flags || []).length ? " " + cl.flags.map(esc).join(" · ") : ""}${cl.deciding_rank ? `<br><small class="muted">Deciding rank #${n0(cl.deciding_rank)}${cl.deciding_title ? " · " + esc(cl.deciding_title) : ""} · read ${esc(cl.rank_confidence || "")}${cl.near_cut ? ` · within ${esc(cl.margin)}% of the #${n0(cl.near_cut)} cut-off` : ""}</small>` : ""}` : `<span class="muted">${clView().hide ? "Hidden in the Human view" : "No Claude check yet"}</span>`}</dd><dd></dd></div>
          <div><dt>Program</dt><dd><div class="wpprog" role="group" aria-label="Program" data-tqprogs>${B.PROGRAMS.map((x, k) => `<button type="button" class="btn sm" data-tqprog="${esc(x)}" ${E ? "" : "disabled"} aria-pressed="${x === p}">${esc(x)} <kbd>${k + 1}</kbd></button>`).join("")}</div>
            <small class="muted">${esc(progWhy(r))}</small>
            ${f.tier_reason && programOf(r) ? `<p class="muted" style="margin:6px 0 0;font-size:13.5px"><b>Claude's reason:</b> ${esc(f.tier_reason)}${f.tier_alt ? ` (second choice ${esc(f.tier_alt)})` : ""}</p>` : ""}</dd><dd></dd></div>
        </dl>
        ${E ? `<div class="wpdecide" role="group" aria-label="Decide">
          <button type="button" class="btn${canApprove ? " primary" : ""}" data-tqa="approve" ${canApprove ? "" : "disabled"} title="${esc(approveBlock(r) || "Approve: into the CRM as Qualified with this program. The next author shows once the save is confirmed; if it fails, this author stays and the error shows.")}">Approve &amp; next <kbd>A</kbd></button>
          <button type="button" class="btn" data-tqa="program" title="Change the program">Change program <kbd>P</kbd></button>
          <button type="button" class="btn" data-tqa="out" title="Disqualify, with a reason">Disqualify <kbd>X</kbd></button>
          <button type="button" class="btn" data-tqa="skip" title="Leave them waiting and go on">Skip <kbd>S</kbd></button>
          <span style="flex:1"></span>
          <button type="button" class="btn sm" data-tqa="prev" ${i <= 0 ? "disabled" : ""}>← Previous</button><button type="button" class="btn sm" data-tqa="next" ${i >= q.length - 1 ? "disabled" : ""}>Next →</button></div>
          ${!canApprove ? `<div class="muted" style="font-size:13px">${esc(approveBlock(r))}</div>` : ""}
          ` : `<div class="inline" style="gap:6px"><button type="button" class="btn sm" data-tqa="prev" ${i <= 0 ? "disabled" : ""}>← Previous</button><button type="button" class="btn sm" data-tqa="next" ${i >= q.length - 1 ? "disabled" : ""}>Next →</button></div>`}`;
    }
    // v8.46 Second look: the summary, what to check, then what it filled in or confirmed. Hidden when the add-on is off or in Human view.
    function secondLook(r){
      const k = SL[r.id], V = B.aiView("second_look");
      if (!k || V.hide) return "";
      if (k.status !== "Done") return k.status === "Failed" ? `<p class="muted" style="margin:0;font-size:13.5px">Second look: it couldn't finish. Check the links yourself.</p>` : `<p class="muted" style="margin:0;font-size:13.5px">Second look: Claude is still checking this author with Google.</p>`;
      const F = k.second_look_findings || [], of = o => F.filter(x => x.outcome === o), name = x => ({ email: "Email", website: "Website", facebook: "Facebook", instagram: "Instagram" }[x.field] || x.kind);
      const src = x => /^https?:/.test(x.source_url || "") ? ` <a href="${B.escU(x.source_url)}" target="_blank" rel="noopener">where ↗</a>` : "";
      const line = x => `<li><b>${esc(name(x))}</b>${x.value ? `: ${esc(x.value)}` : ""}. ${esc(x.why || "")}${src(x)}</li>`;
      return `<section aria-label="Second look" class="${V.cls}" style="padding:8px 10px;border-radius:8px"><div class="wph">Second look · another Claude checked this author</div>
        <p style="margin:4px 0;font-size:14px">${k.same_person === "No" ? "<b>May be the wrong person.</b> " : k.same_person === "Not sure" ? "<b>Not sure these pages are this author's.</b> " : ""}${esc(k.summary || "")}</p>
        ${of("Flagged").length ? `<div style="font-size:13.5px"><b>Check:</b><ul style="margin:2px 0 6px 18px">${of("Flagged").map(line).join("")}</ul></div>` : ""}
        ${of("Filled").length ? `<div style="font-size:13.5px"><b>Filled in:</b><ul style="margin:2px 0 6px 18px">${of("Filled").map(line).join("")}</ul></div>` : ""}
        ${of("Confirmed").length ? `<div class="muted" style="font-size:13px">Confirmed: ${esc([...new Set(of("Confirmed").map(name))].join(", "))}</div>` : ""}</section>`;
    }
    function middle(r){
      return `${(det?.sbs || []).length ? `<div class="muted" style="font-size:13px">${det.sbs.map(x => `Sent back ${esc(B.fmtTime(x.sent_at))}${x.sent_by ? " by " + esc(S.team[x.sent_by] || "") : ""}: ${esc(x.what_to_fix)}${x.resolved_at ? ` (Claude re-checked ${esc(B.fmtTime(x.resolved_at))})` : ""}`).join("<br>")}</div>` : ""}
        ${r.note ? `<p style="margin:0;font-size:14px"><b>Claude's note:</b> ${esc(r.note)}</p>` : ""}
        ${E ? `<details><summary class="muted" style="font-size:13.5px;cursor:pointer">Qualify note, Send back</summary>
            <textarea id="tqNote" rows="2" placeholder="Qualify note (optional; for Send back, say what Claude should check again)" style="width:100%;min-height:0;margin-top:6px">${esc(r.vetting_note || "")}</textarea>
            <div class="inline" style="gap:6px;margin-top:6px"><button type="button" class="btn sm" data-tqa="note">Save the note</button><button type="button" class="btn sm" data-tqa="back">Send back to Claude</button></div></details>` : ""}
        ${secondLook(r)}
        <section aria-label="What research found"><div class="wph">What research found · each with where it came from</div>
          <table class="wpfacts">${FACTS.map(k => B.R_FIELDS.find(x => x[0] === k)).filter(Boolean).map(d => factRow(r, d)).join("")}
            ${NL[r.id] ? `<tr><td>Newsletter</td><td>${esc(NL[r.id].status)}${NL[r.id].signup_url ? ` · <a href="${B.escU(NL[r.id].signup_url)}" target="_blank" rel="noopener">sign-up page ↗</a>` : ""}${NL[r.id].note ? `<br><small class="muted">${esc(NL[r.id].note)}</small>` : ""}</td><td></td></tr>` : ""}</table>
          <label class="inline" style="gap:6px;margin-top:6px;font-size:14px"><input type="checkbox" id="tqEmail" ${r.email_checked ? "checked" : ""} ${E ? "" : "disabled"}> I checked the email is really theirs</label></section>`;
    }
    function right(r){
      if (!det) return `<p class="muted">Loading…</p>`;
      const rk = RK[r.id] || [], am = (r.f || {}).amazon_author_page, st = ns(r), shot = clOf(r)?.screenshot_path || det.shot;
      return `<div class="wph">Kindle ranks</div>
        ${rk.length ? rk.map(x => `<div class="wpord ${(x.shot && B.aiView("qualify_screenshots").cls) || (x.chrome && B.aiView().cls) ? "ai" : ""}"><b>#${n0(x.rank)}</b> ${esc(x.title)}${x.free ? ` <span class="muted">(free, not counted)</span>` : ""}
            <div class="muted" style="font-size:12.5px">${esc(B.fmtDate(x.on))} · ${esc(x.by || "")}${x.shot ? "'s screenshot, read by Claude" : x.chrome ? "'s Chrome, read by Claude" : ""}${x.cat ? ` · #${n0(x.catRank)} in ${esc(x.cat)}` : ""}${x.url ? ` · <a href="${B.escU(x.url)}" target="_blank" rel="noopener">page</a>` : ""}</div></div>`).join("")
          : `<p class="muted" style="margin:0">No ranks on file yet.</p>`}
        <div class="inline" style="gap:6px;flex-wrap:wrap">${am ? `<a class="btn sm" href="${B.escU(am)}" target="_blank" rel="noopener">${B.isAmazonSearch(am) ? "Amazon search ↗" : "All Books on Amazon ↗"}</a>` : ""}${shot ? `<button type="button" class="btn sm" data-tqshot="${esc(shot)}">Screenshot ↗</button>` : ""}</div>
        ${E && B.aiOn("qualify_screenshots") && (NS[r.id] || {}).screenshots_failed > 0 ? `<div class="inline" style="gap:6px;flex-wrap:wrap"><button type="button" class="btn sm" data-tqr="again">Read screenshots again</button></div>` : ""}
        ${E ? `<div class="muted" style="font-size:12.5px">Upload screenshots and Add ranks are on the author card, by Best rank.</div>` : ""}
        ${(NS[r.id] || {}).screenshots_failed ? `<div class="wpflag bad">Screenshot not read: ${esc((NS[r.id] || {}).screenshot_errors || "")}</div>` : ""}
        <div class="wph" style="margin-top:10px">Series candidates and books</div>${B.booksList(det.ser, det.bks)}
        ${(det.tev || []).length ? `<div class="wph" style="margin-top:10px">Who publishes the books</div>${B.tradListHtml(det.tev)}` : ""}
        ${(det.pens || []).length ? `<div class="wph" style="margin-top:10px">Pen names</div><div>${det.pens.map(p => `${esc(p.pen_name)}${p.source_url ? ` (<a href="${B.escU(p.source_url)}" target="_blank" rel="noopener noreferrer">source</a>)` : p.how ? ` (${esc(p.how)})` : ""}`).join(", ")}</div>` : ""}
        <div class="wph" style="margin-top:10px">Author details</div>${B.detailList(det.adets || [])}`;
    }
    // Why Approve is off for this author ("" = it can be approved).
    function approveBlock(r){
      if (!E) return "Only the team can approve.";
      if (working(r)) return "Claude is still working on this author.";
      const g = gate[r.id];
      if (!g) return "Checking the Gatekeeper…";
      if (g.err) return "The Gatekeeper check didn't run, so Approve is off.";
      if (!programOf(r)) return bestRank(r) || r.program_confirmed ? "Pick a program first." : "No real Amazon ranks yet: add ranks or a screenshot, or pick the program yourself.";
      return "";
    }
    function draw(){
      const r = rows.find(x => x.id === curId) || queue()[0]; curId = r?.id || null; S.v1Id = curId;
      if (S.qSeen?.id !== curId) S.qSeen = { id: curId, at: Date.now() };
      main.innerHTML = `<div class="view" style="gap:10px">${head()}
        <div class="wp3 tq3"><section class="wpl" aria-label="Qualify queue"><div class="wplh"><span>Review queue</span><span class="tqn">${rows.length} waiting${skipped.size ? ` · ${skipped.size} skipped` : ""}</span></div>${queue().map(item).join("")}</section>
          <div class="tqd"><section class="tqsum" aria-label="Author card">${r ? summary(r) : ""}</section>
          <section class="wpm" aria-label="Author">${r ? middle(r) : ""}</section>
          <aside class="wpr" aria-label="Ranks and evidence">${r ? right(r) : ""}</aside></div></div></div>`;
      wireHead(); if (r) wire(r);
      // the swap redraws the card: a keyboard user stays on the button
      if (Date.now() - swapAt < 4000 && document.activeElement === document.body) main.querySelector("[data-tqswap]")?.focus({ preventScroll: true });
    }
    function wireHead(){
      document.getElementById("tqPick")?.addEventListener("change", e => location.hash = "#vetting" + (e.target.value ? "/" + e.target.value : "") + "?view=queue");
      document.getElementById("tqSeq")?.addEventListener("change", e => seqSet(e.target.checked));
      main.querySelector('[data-qview="table"]')?.addEventListener("click", () => { try { localStorage.setItem("bpf-qualify-view", "table"); } catch {} });
      document.getElementById("tqClear")?.addEventListener("click", async e => { e.target.disabled = true;   // a person's one click; never automatic
        const err = await decide(clearRows(), "Approved", null, "Approve all Clear"); if (err) { B.toast(err); e.target.disabled = false; } });
    }
    async function loadDet(r){
      det = null;
      const [[ser, bks], ad, pn, sbk, tev, shots, ch, g] = await Promise.all([B.loadBooks({ research_row: r.id }),
        sb.from("author_details").select("*").eq("research_row", r.id).order("seq"),
        sb.from("pen_names").select("pen_name,found_by,how,source_url").eq("research_row", r.id),
        sb.from("research_send_backs").select("what_to_fix,sent_at,sent_by,resolved_at").eq("research_row", r.id).order("sent_at", { ascending: false }),
        r.research_status === "Not a fit (trad)" ? sb.from("trad_evidence").select("*").eq("research_row", r.id) : Promise.resolve({ data: [] }),
        sb.from("rank_screenshots").select("storage_path,uploaded_at").eq("research_row", r.id).neq("status", "Failed").order("uploaded_at", { ascending: false }).limit(1),
        sb.from("best_series_choices").select("to_name,chosen_by,chosen_at").eq("research_row", r.id).order("chosen_at", { ascending: false }).limit(1),
        gate[r.id] ? Promise.resolve(null) : sb.rpc("qualify_row_gate", { p_row: r.id })]);
      if (g) gate[r.id] = g.error ? { err: g.error.message } : (Array.isArray(g.data) ? g.data[0] : g.data) || { gate: "Clear" };
      return { ser, bks, adets: ad.data || [], pens: pn.data || [], sbs: sbk.data || [], tev: tev.data || [], shot: shots.data?.[0]?.storage_path || null, choice: ch.data?.[0] || null };
    }
    async function go(id){
      if (!id) return; curId = id; det = null; draw();
      const r = rows.find(x => x.id === id); if (!r) return;
      const d = await loadDet(r).catch(e => ({ err: e?.message || String(e), ser: [], bks: [], adets: [] }));
      if (curId !== id || !main.isConnected || location.hash !== at) return;
      det = d; draw();
      main.querySelector(`.wpi[data-tq="${String(id).replace(/["\\]/g, "")}"]`)?.scrollIntoView({ block: "nearest" });
    }
    const step = k => { const q = queue(), i = q.findIndex(x => x.id === curId), j = i + k; if (j >= 0 && j < q.length) go(q[j].id); };
    // A decided author leaves the queue; the next one shows (the one after it, or before it at the end).
    const leave = ids => { const q = queue(), i = q.findIndex(x => x.id === curId);
      for (let k = rows.length - 1; k >= 0; k--) if (ids.includes(rows[k].id)) rows.splice(k, 1);
      ids.forEach(id => skipped.delete(id));   // v8.04 (Opus test P3): a decided author no longer counts as skipped
      B.navBadges?.();
      const left = queue(); if (!left.length) return view(listId);
      const nx = left[Math.min(Math.max(i, 0), left.length - 1)]; go(nx.id); };
    // Approve / Disqualify through vet_research_rows (as the Table does): the database logs each decision; a changed program
    // needs a reason; Approve can start the sequence; a short Undo.
    async function decide(sel, d, reason, how){
      const ids = sel.map(r => r.id); if (!ids.length) return "Nothing to change.";
      const items = {}, seen = S.qSeen;
      if (seen && ids.includes(seen.id)) items[seen.id] = { seconds: Math.round((Date.now() - seen.at) / 1000) };
      const call = () => sb.rpc("vet_research_rows", { p_ids: ids, p_decision: d, p_reason: reason, p_meta: { how, items } });
      let { data, error } = await call();
      if (error && d === "Approved" && /^Pick why/.test(error.message)) {
        const ch = sel.filter(r => r.program_confirmed && (r.f || {}).tier_suggested && r.program_confirmed !== r.f.tier_suggested);
        const why = await B.askReason(ch.length === 1 ? ch[0] : null, ch.length === 1 ? ch[0].program_confirmed : null);
        if (!why) return "Not approved.";
        ch.forEach(r => items[r.id] = { ...(items[r.id] || {}), reason: why.reason, reason_text: why.text });
        ({ data, error } = await call());
      }
      if (error) return `Couldn't save that decision: ${error.message}`;
      const { data: fresh } = await sb.from("research_rows").select("id,lead").in("id", ids);
      let msg = d === "Approved" ? (ids.length === 1 ? `Approved ${sel[0].name}: in the CRM as Qualified (${programOf(sel[0]) || "program set"}).` : `Qualified ${ids.length}: in the CRM as Qualified.`)
        : `Disqualified ${ids.length === 1 ? sel[0].name : ids.length} (${reason}). In All leads as Disqualified, so they won't be researched again.`;
      let seq = null;
      if (d === "Approved" && seqOn() && B.canEdit()) {
        const leadIds = [...new Set((fresh || []).map(f => f.lead).filter(Boolean))];
        if (leadIds.length) { const g = await B.startSequences(leadIds.slice(0, 25), null);   // v8.04: asks who sends when nobody does
          msg += " " + g.msg;
          if (!g.error) { seq = g; if (leadIds.length > 25) msg += ` Start the other ${leadIds.length - 25} from Emails.`; } }
      }
      const logged = data?.logged || [];
      if (logged.length) B.toastUndo(msg, async () => {
        if (seq?.batches?.length) { const { data: ts } = await sb.from("touches").select("id").in("batch", seq.batches).in("status", ["Draft requested", "Drafted", "Draft failed"]);
          if (ts?.length) await sb.rpc("email_skip", { p_touches: ts.map(t => t.id), p_why: "Approval undone" }); }
        const { error: ue } = await sb.rpc("qualify_decision_undo", { p_ids: logged });
        if (ue) return B.toast("Couldn't undo: " + ue.message); B.toast("Undone: back in Qualify."); view(listId); }, 12000);
      else B.toast(msg);
      leave(ids);
      return "";
    }
    // v8.04 (Opus test B10): a slower, older read never overwrites a newer save (it showed "Saved", then went back to "—")
    const refreshRow = async r => { const { data: fr } = await sb.from("research_rows").select("*").eq("id", r.id).maybeSingle(); if (fr && (fr.version ?? 0) >= (r.version ?? 0)) Object.assign(r, fr);
      if (B.aiOn("qualify_clear")) { const { data: c } = await sb.from("qualify_clear").select("research_row,clear_status,flags,deciding_rank,deciding_title,rank_confidence,near_cut,margin,gate_why,screenshot_path").eq("research_row", r.id).maybeSingle(); if (c) CL[r.id] = c; else delete CL[r.id]; }
      const { data: n } = await sb.from("qualify_status").select("*").eq("research_row", r.id).maybeSingle(); if (n) NS[r.id] = n; };
    const reloadRanks = async r => { const q2 = await loadQueue(listId).catch(() => null); if (q2) { Object.assign(RK, q2.RK); Object.assign(NS, q2.NS); Object.assign(CL, q2.CL); } await refreshRow(r); go(r.id); };
    let swapAt = 0;
    async function swapSeries(r){
      const f = r.f || {}, was = f.best_series; if (S.tqBusy || !altOf(r)) return; S.tqBusy = true;
      const btn = main.querySelector("[data-tqswap]"); if (btn) { btn.disabled = true; btn.textContent = "Saving…"; }
      try {
        const { data, error } = await sb.rpc("qualify_swap_best_series", { p_row: r.id, p_from: was });
        await refreshRow(r);
        B.toast(error ? "Couldn't change it: " + error.message : `Best series: ${data?.best_series || (r.f || {}).best_series}. To undo, click Use this instead again.`);
      } catch (e) { B.toast("Couldn't change it: " + (e?.message || e)); }
      finally { S.tqBusy = false; swapAt = Date.now(); if (curId === r.id) await go(r.id); }
    }
    async function setProgram(r, P){
      const cl = (r.f || {}).tier_suggested;
      const why = cl && P !== cl ? await B.askReason(r, P) : null; if (cl && P !== cl && !why) return;
      const { error } = await sb.rpc("qualify_set_program", { p_rows: [r.id], p_program: P, p_reason: why?.reason || null, p_reason_text: why?.text || null });
      if (error) return B.toast("Couldn't save: " + error.message);
      await refreshRow(r); B.toast("Program: " + P); draw();
    }
    // v8.04 (Opus test B10): saves go one after another, so two quick edits can't trip over each other's version
    let saveChain = Promise.resolve();
    const save = (r, up) => (saveChain = saveChain.then(() => saveNow(r, typeof up === "function" ? up() : up), () => saveNow(r, typeof up === "function" ? up() : up)));
    const saveNow = async (r, up) => {
      const { data, error } = await sb.from("research_rows").update(up).eq("id", r.id).eq("version", r.version).select("*");
      if (error) { B.toast("Couldn't save: " + error.message); return false; }
      if (!data?.length) { await refreshRow(r); B.toast("This author changed just now (Claude may still be working on it). Showing the new version; make your change again."); draw(); return false; }
      Object.assign(r, data[0]); return true; };
    function wire(r){
      main.querySelectorAll(".wpi[data-tq]").forEach(b => b.onclick = () => go(b.dataset.tq));
      const A = k => main.querySelector(`[data-tqa="${k}"]`);
      A("prev")?.addEventListener("click", () => step(-1)); A("next")?.addEventListener("click", () => step(1));
      A("skip")?.addEventListener("click", () => { const q = queue(), i = q.findIndex(x => x.id === r.id); skipped.add(r.id);
        const nx = queue().find((x, k) => k >= i && x.id !== r.id && !skipped.has(x.id)) || queue().find(x => x.id !== r.id) || r; B.toast(`Skipped ${r.name}: still waiting, at the end of the queue.`); go(nx.id); });
      A("approve")?.addEventListener("click", async e => { const ab = e.currentTarget; if (approveBlock(r)) return B.toast(approveBlock(r));
        // v8.09 (Fable test C23, C8): the Hub's own box, not the browser's; a Check from Do not contact asks too
        const g = gate[r.id];
        if (g?.gate === "Blocked" && !(await B.hubConfirm(`The Gatekeeper has ${r.name} as Blocked`, "Approve anyway", "Cancel", `${g.why ? esc(g.why) + ". " : ""}They go into the CRM as Qualified but are never emailed or put in a sequence.`))) return;
        if (g?.gate === "Check" && /do not contact/i.test(g.why || "") && !(await B.hubConfirm(`${r.name} matches the Do not contact list`, "Approve anyway", "Cancel", `${esc(g.why)}. The Gatekeeper says Check, so a person decides. No email goes out until the match is cleared on the lead.`))) return;
        if (S.tqBusy) return; S.tqBusy = true; ab.disabled = true; ab.textContent = "Approving…";   // v8.09 (Slow): the click shows at once
        if (seqOn()) B.toast("Approving, then starting the sequence…");
        try { const err = await decide([r], "Approved", null, "Triage Approve"); if (err) { B.toast(err); draw(); } } finally { S.tqBusy = false; } });
      A("out")?.addEventListener("click", async () => { const why = await B.pickNotFit(r.name); if (!why || S.tqBusy) return; S.tqBusy = true;
        try { const err = await decide([r], "Not a fit", why, "Triage Disqualify"); if (err) B.toast(err); } finally { S.tqBusy = false; } });
      A("program")?.addEventListener("click", () => { const g = main.querySelector("[data-tqprogs]"); g?.scrollIntoView({ block: "center" }); g?.querySelector("button")?.focus(); B.toast("Pick the program: click it, or press 1, 2 or 3."); });
      main.querySelector("[data-tqswap]")?.addEventListener("click", () => swapSeries(r));
      main.querySelectorAll("[data-tqprog]").forEach(b => b.onclick = () => setProgram(r, b.dataset.tqprog));
      A("note")?.addEventListener("click", async () => { const v = document.getElementById("tqNote").value.trim(); if (await save(r, { vetting_note: v || null })) B.toast("Note saved"); });
      A("back")?.addEventListener("click", async () => { const v = document.getElementById("tqNote").value.trim();
        if (!v) { B.toast("Write what Claude should check again in the note box first."); return document.getElementById("tqNote").focus(); }
        const { error } = await sb.rpc("send_back_research", { p_id: r.id, p_what: v });
        if (error) return B.toast("Couldn't send it back: " + error.message);
        B.toast(`Sent ${r.name} back to Claude. They come back here once re-checked.`); leave([r.id]); });
      document.getElementById("tqEmail")?.addEventListener("change", async e => { if (await save(r, { email_checked: e.target.checked })) B.toast(e.target.checked ? "Email marked checked" : "Email unmarked"); });
      main.querySelectorAll("[data-tqedit]").forEach(b => b.onclick = () => {
        const k = b.dataset.tqedit, td = main.querySelector(`[data-tqf="${k}"]`), cur = (r.f || {})[k] ?? fileFact(r, k)?.v;
        const def = B.R_FIELDS.find(x => x[0] === k), o = def?.[3]?.options;
        td.innerHTML = `<form class="inline" style="gap:6px">${o ? `<select name="v">${B.opts(o, cur ?? "", "—")}</select>` : `<input name="v" value="${esc(Array.isArray(cur) ? cur.join(", ") : cur ?? "")}" style="min-width:0;flex:1 1 160px">`}<button class="btn sm primary">Save</button><button type="button" class="btn sm" data-x>Cancel</button></form>`;
        const fm = td.querySelector("form"); fm.v.focus(); fm.querySelector("[data-x]").onclick = () => draw();
        fm.onsubmit = async e => { e.preventDefault(); const btn = fm.querySelector("button.primary");
          // v8.09 (Fable test F10): the same check as the lead page (email, web link, whole number 0 or more)
          const kind = { email: "email", url: "url", number: "int" }[def?.[2]], chk = kind ? B.fieldCheck(kind, fm.v.value, def?.[1]) : { v: fm.v.value.trim() };
          if (chk.err) { B.toast(chk.err + ". Not changed."); fm.v.focus(); return; }
          const v = chk.v == null ? "" : String(chk.v);
          if (btn) { btn.disabled = true; btn.textContent = "Saving…"; }   // v8.04: the click shows at once
          // built when its turn comes (after any save still going), from the row as it is then
          const up = () => { const nf = { ...(r.f || {}) }, nai = { ...(r.ai || {}) };
            if (v === "") delete nf[k]; else nf[k] = def?.[2] === "number" ? Number(v) : v;
            delete nai[k];   // typed by a person: no longer Claude's
            const u = { f: nf, ai: nai };
            // a person changing Trad or indie to Indie or Hybrid on a "Maybe trad" row moves it on to ranks (as the Table does)
            if (k === "publishing_type" && r.research_status === "Not a fit (trad)" && ["Indie", "Hybrid", "Small press"].includes(v)) u.research_status = "Researched";
            return u; };
          if (await save(r, up)) { await refreshRow(r); B.toast("Saved"); if (!main.querySelector("[data-tqf] form") || td.querySelector("form") === fm) draw(); else td.innerHTML = factRow(r, def).match(/<td data-tqf[^>]*>([\s\S]*?)<\/td>/)?.[1] || ""; }
          else if (btn) { btn.disabled = false; btn.textContent = "Save"; } };
      });
      main.querySelector("[data-tqshot]")?.addEventListener("click", async e => { const w = window.open("", "_blank");
        const { data, error } = await sb.storage.from("rank-screenshots").createSignedUrl(e.currentTarget.dataset.tqshot, 300);
        if (error || !data?.signedUrl) { w?.close(); return B.toast("Couldn't open the screenshot: " + (error?.message || "no link")); }
        if (w) w.location = data.signedUrl; else window.open(data.signedUrl, "_blank"); });
      const R = k => main.querySelector(`[data-tqr="${k}"]`);
      R("upload")?.addEventListener("click", () => B.uploadShots([r], () => reloadRanks(r)));
      R("again")?.addEventListener("click", async () => { const { data, error } = await sb.rpc("rank_screenshots_read_again", { p_rows: [r.id] });
        if (error) return B.toast("Couldn't put them back in line: " + error.message);
        B.toast(data?.screenshots ? `${data.screenshots} screenshot${data.screenshots === 1 ? "" : "s"} back in line to be read.` : "Nothing to read again."); await refreshRow(r); draw(); });
      // v8.12 (Fable P10): the rank form starts on the best series the imported file named when research hasn't set one
      R("add")?.addEventListener("click", () => { const fs = (r.f || {}).best_series || fileFact(r, "best_series")?.v;
        B.typeRanks(fs && !(r.f || {}).best_series ? { ...r, f: { ...(r.f || {}), best_series: fs } } : r, () => reloadRanks(r)); });
      // keys
      const pick = n => () => { if (!E) return false; const P = B.PROGRAMS[n]; if (!P) return false; setProgram(r, P); };
      HubKeys.bind(main.querySelector(".tq3"), {
        ArrowRight: () => step(1), j: () => step(1), ArrowDown: () => step(1), ArrowLeft: () => step(-1), k: () => step(-1), ArrowUp: () => step(-1),
        a: () => { const b = A("approve"); if (!b) return false; if (b.disabled) B.toast(approveBlock(r)); else b.click(); },
        p: () => { const b = A("program"); if (!b) return false; b.click(); }, 1: pick(0), 2: pick(1), 3: pick(2),
        x: () => { const b = A("out"); if (!b) return false; b.click(); }, s: () => { const b = A("skip"); if (!b) return false; b.click(); },
        r: () => { const b = R("add"); if (!b) return false; b.click(); } });
    }
    // Live: Claude's saves show up as they happen (ranks, programs, decisions made elsewhere).
    S.tqChan?.unsubscribe();
    S.tqChan = sb.channel("triage").on("postgres_changes", { event: "*", schema: "public", table: "research_rows" }, p => {
      if (!main.isConnected || !main.querySelector(".tq3")) return S.tqChan?.unsubscribe();
      const row = p.new || {}, i = rows.findIndex(x => x.id === row.id); if (i < 0) return;
      const r = rows[i]; if ((row.version ?? 0) >= (r.version ?? 0)) Object.assign(r, row);
      if (r.lead || r.decision !== "Waiting") { rows.splice(i, 1); skipped.delete(r.id); if (r.id === curId) { const nx = queue()[Math.min(i, queue().length - 1)]; return nx ? go(nx.id) : view(listId); } }
      // never redraw under someone typing, or while a fact's editor is open (v8.04, Opus test B10: it closed a Trad-or-indie picker)
      if (HubKeys.typing(document.activeElement) || document.getElementById("dlg") || main.querySelector("[data-tqf] form")) return;
      if (r.id === curId) refreshRow(r).then(() => go(r.id)); else draw();
    }).subscribe();
    await go(curId);
  }

  window.HubTriage = { init(b){ B = b; }, view };
})();

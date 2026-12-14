// BPF Hub Screenshot round (v8.00, Sat 12 Dec 2026; migration 0393). Kyle: "why is qualify one at a time. why cant we do batch
// screenshot uploading, going one at a time using the amazon author links you provide".
//   HubRound.init(bridge)   the bridge from index.html (hubBridge())
//   HubRound.view(listId)   draw the round (#vetting/<list id>?view=round; #vetting?view=round asks for a list)
// Prospecting › Qualify › Screenshot round, beside Queue and Table:
//   1. a numbered list of the list's authors who still need ranks (screenshot_round_open keeps the numbers; newcomers go at the
//      end), each with the Amazon All Books link the Hub already stores (never fetched; a person opens it in a new tab), a tick
//      once a screenshot is filed under them, and "Open next link" to go through them one by one;
//   2. ONE drop area (drag, click to choose, or paste with Cmd+V; many files at once) for every screenshot of the round. Each is
//      put in Storage at <round>/<image>/<n>-<name> and recorded unsorted (round_shot_add: who, when);
//   3. with the add-on qualify_screenshots on, the screenshot reader sorts them (cloud or Mac; the database matches the name and
//      titles Claude copied to one waiting author) and reads the ranks; what it can't place clearly lands in "Who is this?",
//      where a person picks the author or discards it (round_shot_pick / round_shot_discard). With the add-on off, a person picks
//      every image's author and types the ranks with Add ranks; nothing is read.
//   4. the ranks then show in the Queue as usual: nothing is approved by itself.
// v8.02 (exploratory test, Mon 14 Dec 2026; migration 0395): picking a list only previews who the round would list (numbered, with
// their links); the round starts on "Start round". The list picker counts authors with no ranks yet (and, apart, those who
// already have ranks, which a person can include). Close this round asks with the Hub's own dialog.
(function(){
  "use strict";
  let B = null;
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const OK = ["image/png", "image/jpeg"], MAX = 10 * 1024 * 1024;
  const lastKey = rid => "bpf-round-next-" + rid;
  const getLast = rid => { try { return Number(localStorage.getItem(lastKey(rid)) || 0) || 0; } catch { return 0; } };
  const setLast = (rid, n) => { try { localStorage.setItem(lastKey(rid), String(n)); } catch {} };
  let timer = null;

  function seg(listId){
    const l = listId ? "/" + esc(listId) : "";
    return `<span class="wpseg" role="group" aria-label="Show as"><a href="#vetting${l}?view=queue">Queue</a><a href="#vetting${l}?view=table">Table</a><a href="#vetting${l}?view=round" aria-current="page">Screenshot round</a></span>`;
  }

  // No list chosen: pick one (only lists with authors a round would show). v8.02: the count is the round's own rule
  // (screenshot_round_candidates, migration 0395): "need screenshots" = no ranks on file yet; "already have ranks" can be added.
  // Before, it counted every author waiting for a decision, so a list "with 8 waiting" could open a round of 0.
  async function pickList(main){
    const sb = B.sb, at = location.hash;
    const { data: batches, error } = await sb.from("research_batches").select("id,name,purpose").or("purpose.is.null,purpose.neq.Blind test");
    if (error) throw error;
    const ids = (batches || []).map(b => b.id), n = {};
    if (ids.length) (await B.fetchAllIn(ids, p => sb.from("research_rows").select("batch").in("batch", p).neq("research_status", "Not researched").is("lead", null).eq("decision", "Waiting")))
      .forEach(r => n[r.batch] = (n[r.batch] || 0) + 1);
    const cand = {};
    await Promise.all((batches || []).filter(b => n[b.id]).map(async b => { const { data } = await sb.rpc("screenshot_round_candidates", { p_list: b.id });
      const l = Array.isArray(data) ? data : []; cand[b.id] = { need: l.filter(x => !x.has_ranks).length, ranked: l.filter(x => x.has_ranks).length }; }));
    if (location.hash !== at) return;
    const lists = (batches || []).filter(b => cand[b.id] && (cand[b.id].need || cand[b.id].ranked));
    const label = b => { const c = cand[b.id]; return `${b.name} (${c.need} need${c.need === 1 ? "s" : ""} screenshots${c.ranked ? ` · ${c.ranked} already ha${c.ranked === 1 ? "s" : "ve"} ranks` : ""})`; };
    main.innerHTML = `<div class="view" style="gap:10px"><div class="inline" style="gap:10px;flex-wrap:wrap;align-items:center"><h2 style="margin:0;font-size:22px">Qualify</h2>${seg("")}</div>
      <div class="panel rnd-intro"><h3 style="margin:0 0 6px">Screenshot round</h3><p style="margin:0 0 10px">Take screenshots of a whole list's authors in one go: open each author's Amazon link from a numbered list, then drop all the screenshots in one place. ${B.aiOn("qualify_screenshots") ? "Claude sorts them to the right authors and reads the ranks; anything it can't place clearly, you pick." : "Claude's sorting is off, so you pick each screenshot's author."}</p>
      ${lists.length ? `<label>Which list? <select id="rndList" style="padding:5px 8px;border:1px solid var(--line);border-radius:8px;background:var(--bg)"><option value="">Pick a list</option>${lists.map(b => `<option value="${esc(b.id)}">${esc(label(b))}</option>`).join("")}</select></label>
        <p class="muted" style="margin:8px 0 0;font-size:13.5px">Picking a list only shows its authors. Nothing starts until you press Start round.</p>` : `<p class="muted" style="margin:0">No list has authors waiting in Qualify.</p>`}</div></div>`;
    document.getElementById("rndList")?.addEventListener("change", e => { if (e.target.value) location.hash = "#vetting/" + e.target.value + "?view=round"; });
  }

  // A list with no open round: show who the round would list (numbered, with their All Books links) and start it only on
  // "Start round" (v8.02; before, just picking the list started a round).
  async function preview(main, listId, at){
    const sb = B.sb, E = B.canEdit();
    const [c, list] = await Promise.all([sb.rpc("screenshot_round_candidates", { p_list: listId }), sb.from("research_batches").select("id,name").eq("id", listId).maybeSingle()]);
    if (c.error) throw c.error;
    const cands = Array.isArray(c.data) ? c.data : [], ids = cands.map(x => x.research_row);
    const rows = ids.length ? await B.fetchAllIn(ids, p => sb.from("research_rows").select("id,name,f").in("id", p)) : [];
    if (location.hash !== at) return;
    const R = Object.fromEntries(rows.map(r => [r.id, r]));
    const need = cands.filter(x => !x.has_ranks && R[x.research_row]), ranked = cands.filter(x => x.has_ranks && R[x.research_row]);
    let withRanked = !need.length && ranked.length > 0;
    const linkOf = r => { const am = (r.f || {}).amazon_author_page; return am ? B.allBooks(String(am)) : ""; };
    const draw = () => {
      const shown = withRanked ? cands.filter(x => R[x.research_row]) : need;
      main.innerHTML = `<div class="view" style="gap:10px"><div class="inline" style="gap:10px;flex-wrap:wrap;align-items:center"><h2 style="margin:0;font-size:22px">Qualify</h2>${seg(listId)}
          <span class="muted">${esc(list.data?.name || "")} · no round started yet</span></div>
        <div class="panel rnd-intro" style="display:flex;flex-direction:column;gap:10px">
          <div><h3 style="margin:0 0 4px">Who this round would list</h3>
            <p class="muted" style="margin:0;font-size:13.5px">${need.length} author${need.length === 1 ? "" : "s"} with no ranks yet${ranked.length ? ` · ${ranked.length} already ha${ranked.length === 1 ? "s" : "ve"} ranks on file (ready to decide in the <a href="#vetting/${esc(listId)}?view=queue">Queue</a>)` : ""}. Authors marked Maybe trad or Not sure who, or with a program already approved, aren't listed.</p></div>
          ${ranked.length ? `<label class="chk" style="font-size:14px"><input type="checkbox" id="rndWithRanked" ${withRanked ? "checked" : ""}> Also list the ${ranked.length} who already ha${ranked.length === 1 ? "s" : "ve"} ranks (to take fresh screenshots)</label>` : ""}
          ${shown.length ? `<ol class="rnd-list">${shown.map((x, i) => { const r = R[x.research_row], link = linkOf(r);
            return `<li><span class="rnd-n">${i + 1}</span><span class="rnd-tick"></span><span class="rnd-who"><b>${esc(r.name)}</b>${x.has_ranks ? ` <span class="rnd-st muted">has ranks</span>` : ""}</span>
              ${link ? `<a class="btn sm" href="${B.escU(link)}" target="_blank" rel="noopener noreferrer">${B.isAmazonSearch(link) ? "Amazon search ↗" : "All Books ↗"}</a>` : `<span class="muted rnd-nolink">No Amazon link on file</span>`}</li>`; }).join("")}</ol>`
            : `<p class="muted" style="margin:0">No author on this list needs a screenshot.</p>`}
          ${E ? `<div class="inline" style="gap:8px;align-items:center"><button type="button" class="btn primary" id="rndStart" ${shown.length ? "" : "disabled"}>Start round${shown.length ? ` (${shown.length})` : ""}</button>
            <span class="muted" style="font-size:13.5px">Starting opens the drop area for this list's screenshots. You can close the round at any time.</span></div>`
            : `<p class="muted" style="margin:0">Someone who can edit starts the round.</p>`}</div></div>`;
      document.getElementById("rndWithRanked")?.addEventListener("change", e => { withRanked = e.target.checked; draw(); });
      document.getElementById("rndStart")?.addEventListener("click", async e => { e.target.disabled = true;
        const { error } = await sb.rpc("screenshot_round_open", { p_list: listId, p_with_ranked: withRanked });
        if (error) { e.target.disabled = false; return B.toast("Couldn't start the round: " + error.message); }
        if (location.hash === at) view(listId); });
    };
    draw();
  }

  async function load(rid, listId){
    const sb = B.sb;
    const [ra, shots, list] = await Promise.all([
      sb.from("screenshot_round_authors").select("research_row,position").eq("round", rid).order("position"),
      sb.from("round_screenshots").select("id,storage_path,file_name,uploaded_by,uploaded_at,status,name_seen,research_row,sorted_how,sorted_by,sorted_at,evidence,why_unsorted").eq("round", rid).order("uploaded_at"),
      sb.from("research_batches").select("id,name").eq("id", listId).maybeSingle()]);
    if (ra.error) throw ra.error; if (shots.error) throw shots.error;
    const ids = (ra.data || []).map(x => x.research_row), shotIds = (shots.data || []).map(s => s.id);
    const [rows, ns, ranked] = await Promise.all([
      ids.length ? B.fetchAllIn(ids, p => sb.from("research_rows").select("id,name,f,row_number,lead,decision").in("id", p)) : [],
      ids.length ? B.fetchAllIn(ids, p => sb.from("qualify_status").select("research_row,next_step,ranks_on_file,screenshots_waiting,screenshots_failed,screenshot_errors").in("research_row", p)) : [],
      shotIds.length ? B.fetchAllIn(shotIds, p => sb.from("rank_screenshots").select("round_shot,status,error").in("round_shot", p)) : []]);
    const R = Object.fromEntries(rows.map(r => [r.id, r])), NS = Object.fromEntries(ns.map(x => [x.research_row, x])), RK = Object.fromEntries(ranked.map(x => [x.round_shot, x]));
    return { list: list.data, authors: (ra.data || []).map(x => ({ ...x, r: R[x.research_row] })).filter(x => x.r), shots: shots.data || [], NS, RK };
  }

  async function view(listId){
    const sb = B.sb, S = B.S, main = document.getElementById("main"), at = location.hash, E = B.canEdit();
    clearInterval(timer);
    if (!listId) return pickList(main);
    await B.teamNames();
    // v8.02: only an open round is shown; with none, a preview (Start round starts it). Reopening adds newcomers (screenshot_round_open).
    const { data: openR, error: oe } = await sb.from("screenshot_rounds").select("id").eq("batch", listId).is("closed_at", null).maybeSingle();
    if (oe) throw oe;
    if (location.hash !== at) return;
    let rid = openR?.id || null;
    if (!rid) return preview(main, listId, at);
    if (E) { const { data, error } = await sb.rpc("screenshot_round_open", { p_list: listId }); if (error) throw error; rid = data || rid; }
    if (location.hash !== at) return;
    let D = await load(rid, listId);
    if (location.hash !== at) return;
    const ai = B.aiOn("qualify_screenshots"), thumbs = {};
    const files = [];   // picked, not yet uploaded: { file, url }
    let busy = false;

    const filedFor = id => D.shots.filter(s => s.status === "Sorted" && s.research_row === id);
    const allBooksOf = r => { const am = (r.f || {}).amazon_author_page; return am ? B.allBooks(String(am)) : ""; };
    const stateOf = a => { const n = D.NS[a.research_row]; if (!a.r || a.r.lead || a.r.decision !== "Waiting") return "Decided";
      return n ? n.next_step : ""; };
    const name = id => (D.authors.find(a => a.research_row === id)?.r?.name) || "an author";
    const who = s => s.sorted_how === "Person" ? (S.team[s.sorted_by] || "a person") : "Claude";
    const nextIdx = () => { const last = getLast(rid);
      return D.authors.findIndex((a, i) => i + 1 > last && !filedFor(a.research_row).length && allBooksOf(a.r)); };

    function authorsHtml(){
      const done = D.authors.filter(a => filedFor(a.research_row).length).length, last = getLast(rid), nx = nextIdx();
      return `<div class="wplh">${D.authors.length} author${D.authors.length === 1 ? "" : "s"} · ${done} with a screenshot</div>
        <div class="rnd-next"><button type="button" class="btn primary sm" id="rndNext" ${nx < 0 ? "disabled" : ""} title="Opens the next author's Amazon All Books page in a new tab">Open next link ↗${nx >= 0 ? ` (#${nx + 1})` : ""}</button>
          ${last ? `<button type="button" class="btn sm" id="rndRestart" title="Start the Open next link helper from #1 again">From #1</button>` : ""}</div>
        <ol class="rnd-list">${D.authors.map((a, i) => { const f = filedFor(a.research_row), link = allBooksOf(a.r), st = stateOf(a);
          return `<li class="${f.length ? "got" : ""}${i + 1 <= last && !f.length ? " opened" : ""}" data-rpos="${i + 1}">
            <span class="rnd-n">${i + 1}</span><span class="rnd-tick" aria-label="${f.length ? "Screenshot in" : "No screenshot yet"}">${f.length ? "✓" : ""}</span>
            <span class="rnd-who"><b>${esc(a.r.name)}</b>${f.length ? ` <span class="muted">(${f.length} screenshot${f.length === 1 ? "" : "s"})</span>` : ""}
              <span class="rnd-st muted">${esc(st)}</span></span>
            ${link ? `<a class="btn sm" href="${B.escU(link)}" target="_blank" rel="noopener noreferrer" data-ropen="${i + 1}">${B.isAmazonSearch(link) ? "Amazon search ↗" : "All Books ↗"}</a>` : `<span class="muted rnd-nolink" title="Research found no Amazon author page. Search Amazon yourself, or Add ranks on the Queue.">No Amazon link on file</span>`}</li>`; }).join("")}</ol>`;
    }
    function shotLine(s){
      const k = D.RK[s.id];
      const reading = k ? (k.status === "Read" ? "ranks read" : k.status === "Failed" ? "couldn't be read: " + (k.error || "") : "Claude is reading it") : ai ? "" : "not read (add the ranks yourself)";
      return `<li><span class="rnd-file">${esc(s.file_name || "screenshot")}</span> → <b>${esc(name(s.research_row))}</b>
        <span class="muted"> · ${s.sorted_how === "Claude" ? `sorted by Claude: ${esc(s.evidence || "")}` : `picked by ${esc(who(s))}`}${reading ? " · " + esc(reading) : ""}</span></li>`;
    }
    function whoHtml(){
      const list = D.shots.filter(s => s.status === "Who is this?");
      if (!list.length) return "";
      return `<section class="rnd-box" aria-label="Who is this?"><div class="wph">Who is this? · ${list.length} for a person</div>
        ${list.map(s => `<div class="rnd-who-row" data-wshot="${esc(s.id)}">
          <button type="button" class="rnd-thumb" data-wview="${esc(s.storage_path)}" title="Open the screenshot">${thumbs[s.id] ? `<img src="${esc(thumbs[s.id])}" alt="">` : "🖼"}</button>
          <div class="rnd-who-body"><div><b>${esc(s.file_name || "screenshot")}</b> <span class="muted">· ${S.team[s.uploaded_by] ? esc(S.team[s.uploaded_by]) + " · " : ""}${esc(B.fmtTime(s.uploaded_at))}</span></div>
            <div class="muted" style="font-size:13px">${esc(s.why_unsorted || "")}${s.name_seen ? ` · Name on the page: “${esc(s.name_seen)}”` : ""}</div>
            ${E ? `<div class="inline" style="gap:6px;flex-wrap:wrap;margin-top:4px"><select data-wpick aria-label="Whose screenshot is this?"><option value="">Whose is it?</option>${D.authors.filter(a => stateOf(a) !== "Decided").map((a, i) => `<option value="${esc(a.research_row)}">${D.authors.indexOf(a) + 1}. ${esc(a.r.name)}</option>`).join("")}</select>
              <button type="button" class="btn sm primary" data-wgo>File it</button><button type="button" class="btn sm" data-wdrop>Discard</button></div>` : ""}</div></div>`).join("")}</section>`;
    }
    function rightHtml(){
      const waiting = D.shots.filter(s => s.status === "To sort" || s.status === "Sorting").length;
      const sorted = D.shots.filter(s => s.status === "Sorted"), unsent = ai ? sorted.filter(s => !D.RK[s.id]).length : 0;
      const open = D.shots.filter(s => ["To sort", "Sorting", "Who is this?"].includes(s.status)).length;
      return `${E ? `<section class="rnd-box" aria-label="Drop the screenshots"><div class="wph">Drop all the round's screenshots here</div>
          <div class="shot-drop rnd-drop" id="rndDrop" tabindex="0" role="button" aria-label="Screenshots for this round: drop, paste or click to choose">
            <span>Drop, paste (Cmd+V) or click to choose PNG or JPG screenshots. Many at once is fine, in any order.</span><input type="file" accept="image/png,image/jpeg" multiple hidden></div>
          <div id="rndFiles" class="rnd-files"></div>
          <div class="inline" style="gap:8px;align-items:center"><button type="button" class="btn primary" id="rndUp" disabled>Upload</button><span class="muted" id="rndSt" style="font-size:13.5px"></span></div>
          <p class="muted" style="margin:0;font-size:13px">${ai ? "Claude works out whose page each screenshot shows (by the name and book titles on it), files it under that author and reads the ranks. Anything it can't place clearly comes back here under Who is this?." : "Claude's sorting is off (Settings › AI add-ons): after uploading, pick whose each screenshot is, then type the ranks with Add ranks on the Queue."}</p></section>` : ""}
        ${waiting ? `<div class="wpflag" role="status">${waiting} screenshot${waiting === 1 ? "" : "s"} waiting for Claude to sort${ai ? " (usually within a few minutes)" : ""}.${!ai && E ? " Claude's sorting is off: pick them below." : ""}</div>` : ""}
        ${whoHtml()}
        ${unsent && E ? `<div class="wpflag">${unsent} screenshot${unsent === 1 ? " was" : "s were"} filed by hand while Claude's reading was off. <button type="button" class="btn sm" id="rndSend">Have Claude read ${unsent === 1 ? "it" : "them"}</button></div>` : ""}
        ${sorted.length ? `<section class="rnd-box" aria-label="Filed"><div class="wph">Filed · ${sorted.length}</div><ul class="rnd-sorted">${sorted.map(shotLine).join("")}</ul></section>` : ""}
        ${E ? `<div class="inline" style="gap:8px"><button type="button" class="btn sm" id="rndClose" ${open ? `disabled title="Pick or discard every screenshot first"` : ""}>Close this round</button>
          <a class="btn sm" href="#vetting/${esc(listId)}?view=queue">Decide in the Queue →</a></div>` : ""}`;
    }
    function draw(){
      if (!main.isConnected || location.hash !== at) return;
      const keep = document.activeElement?.id;
      main.innerHTML = `<div class="view" style="gap:10px"><div class="inline" style="gap:10px;flex-wrap:wrap;align-items:center"><h2 style="margin:0;font-size:22px">Qualify</h2>${seg(listId)}
          <span class="muted">${esc(D.list?.name || "")} · round started ${esc(B.fmtTime(D.started || ""))}</span></div>
        <div class="rnd2"><section class="wpl rnd-left" aria-label="Authors in this round">${authorsHtml()}</section>
          <section class="wpm rnd-right" aria-label="Screenshots">${rightHtml()}</section></div></div>`;
      wire(); drawFiles();
      if (keep) document.getElementById(keep)?.focus();
    }
    function drawFiles(){
      const box = document.getElementById("rndFiles"), up = document.getElementById("rndUp"); if (!box) return;
      box.innerHTML = files.map((f, i) => `<span class="chip" style="display:inline-flex;gap:6px;align-items:center"><img src="${esc(f.url)}" alt="" style="height:34px;border-radius:3px">${esc(f.file.name)}<button type="button" class="btn sm" data-rm="${i}" aria-label="Remove ${esc(f.file.name)}" style="padding:0 6px">×</button></span>`).join("");
      box.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { URL.revokeObjectURL(files[+b.dataset.rm].url); files.splice(+b.dataset.rm, 1); drawFiles(); });
      if (up) up.disabled = !files.length || busy;
      const st = document.getElementById("rndSt"); if (st && !busy) st.textContent = files.length ? `${files.length} ready to upload` : "";
    }
    const add = list => { const bad = [];
      [...list].forEach(f => { if (!OK.includes(f.type)) bad.push(`${f.name}: not a PNG or JPG`); else if (f.size > MAX) bad.push(`${f.name}: over 10 MB`);
        else files.push({ file: f, url: URL.createObjectURL(f) }); });
      if (bad.length) B.toast(bad.join(". ")); drawFiles(); };
    async function upload(){
      if (busy || !files.length) return; busy = true; drawFiles();
      const st = document.getElementById("rndSt"), errs = []; let okN = 0;
      const todo = files.splice(0);
      for (const [i, f] of todo.entries()) {
        if (st) st.textContent = `Uploading ${i + 1} of ${todo.length}…`;
        const id = crypto.randomUUID(), safe = f.file.name.replace(/[^A-Za-z0-9._-]+/g, "-").slice(-80) || "screenshot";
        const path = `${rid}/${id}/${i + 1}-${safe}`;
        const up = await sb.storage.from("rank-screenshots").upload(path, f.file, { contentType: f.file.type, upsert: false });
        if (up?.error) { errs.push(`${f.file.name}: ${up.error.message}`); files.push(f); continue; }
        const { error } = await sb.rpc("round_shot_add", { p_round: rid, p_path: path, p_file_name: f.file.name, p_content_type: f.file.type, p_size: f.file.size });
        if (error) { errs.push(`${f.file.name}: ${error.message}`); files.push(f); continue; }
        URL.revokeObjectURL(f.url); okN++;
      }
      busy = false;
      B.toast([okN ? `Uploaded ${okN} screenshot${okN === 1 ? "" : "s"}. ${ai ? "Claude sorts them to their authors, then reads the ranks." : "Pick whose each one is under Who is this?."}` : "",
               errs.length ? `Not uploaded (still in the box, try again): ${errs.slice(0, 2).join("; ")}${errs.length > 2 ? ` (and ${errs.length - 2} more)` : ""}` : ""].filter(Boolean).join(" "));
      await refresh();
    }
    async function refresh(){
      if (busy) return;   // never redraw under an upload in progress
      const d = await load(rid, listId).catch(() => null);
      if (!d || location.hash !== at) return;
      d.started = D.started; D = d; await loadThumbs();
      if ((window.HubKeys && HubKeys.typing(document.activeElement)) || document.getElementById("dlg")) return;
      const sel = main.querySelector("[data-wpick]:focus"); if (sel) return;   // never redraw under someone picking
      draw(); tick();
    }
    async function loadThumbs(){
      const need = D.shots.filter(s => s.status === "Who is this?" && !thumbs[s.id]).slice(0, 20);
      await Promise.all(need.map(async s => { const { data } = await sb.storage.from("rank-screenshots").createSignedUrl(s.storage_path, 600);
        if (data?.signedUrl) thumbs[s.id] = data.signedUrl; }));
    }
    // Look again every 12 seconds while Claude has something of this round to sort or read.
    function tick(){
      clearInterval(timer);
      const busyNow = D.shots.some(s => s.status === "To sort" || s.status === "Sorting") || Object.values(D.RK).some(k => k.status === "Queued" || k.status === "Reading");
      if (!busyNow) return;
      timer = setInterval(() => { if (!main.isConnected || location.hash !== at) return clearInterval(timer); refresh(); }, 12000);
    }
    function wire(){
      const openAt = i => { const a = D.authors[i]; if (!a) return; const link = allBooksOf(a.r); if (!link) return;
        window.open(link, "_blank", "noopener,noreferrer"); setLast(rid, Math.max(getLast(rid), i + 1)); };
      document.getElementById("rndNext")?.addEventListener("click", () => { const i = nextIdx(); if (i < 0) return B.toast("No more links: every author has a screenshot or no Amazon link."); openAt(i); draw(); });
      document.getElementById("rndRestart")?.addEventListener("click", () => { setLast(rid, 0); draw(); });
      main.querySelectorAll("[data-ropen]").forEach(a => a.addEventListener("click", () => { setLast(rid, Math.max(getLast(rid), +a.dataset.ropen)); setTimeout(draw, 0); }));
      const z = document.getElementById("rndDrop");
      if (z) { const inp = z.querySelector("input");
        z.onclick = e => { if (e.target !== inp) inp.click(); };
        z.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); inp.click(); } };
        inp.onchange = () => { add(inp.files); inp.value = ""; };
        z.ondragover = e => { e.preventDefault(); z.classList.add("over"); };
        z.ondragleave = () => z.classList.remove("over");
        z.ondrop = e => { e.preventDefault(); z.classList.remove("over"); add(e.dataTransfer.files); }; }
      document.getElementById("rndUp")?.addEventListener("click", upload);
      main.querySelectorAll("[data-wview]").forEach(b => b.onclick = async () => { const w = window.open("", "_blank");
        const { data, error } = await sb.storage.from("rank-screenshots").createSignedUrl(b.dataset.wview, 300);
        if (error || !data?.signedUrl) { w?.close(); return B.toast("Couldn't open the screenshot: " + (error?.message || "no link")); }
        if (w) w.location = data.signedUrl; else window.open(data.signedUrl, "_blank"); });
      main.querySelectorAll("[data-wshot]").forEach(row => {
        const id = row.dataset.wshot;
        row.querySelector("[data-wgo]")?.addEventListener("click", async e => { const v = row.querySelector("[data-wpick]").value;
          if (!v) return B.toast("Pick whose screenshot it is first.");
          e.target.disabled = true; const { data, error } = await sb.rpc("round_shot_pick", { p_shot: id, p_row: v });
          if (error) { e.target.disabled = false; return B.toast("Couldn't file it: " + error.message); }
          B.toast(`Filed under ${data?.author || name(v)}.${data?.queued ? " Claude reads the ranks next." : ai ? "" : " Add the ranks yourself on the Queue."}`); refresh(); });
        row.querySelector("[data-wdrop]")?.addEventListener("click", async e => { e.target.disabled = true;
          const { error } = await sb.rpc("round_shot_discard", { p_shot: id, p_why: null });
          if (error) { e.target.disabled = false; return B.toast("Couldn't discard it: " + error.message); }
          B.toast("Discarded."); refresh(); });
      });
      document.getElementById("rndSend")?.addEventListener("click", async e => { e.target.disabled = true;
        const { data, error } = await sb.rpc("round_shots_send", { p_round: rid });
        if (error) { e.target.disabled = false; return B.toast("Couldn't send them: " + error.message); }
        B.toast(`${data || 0} screenshot${data === 1 ? "" : "s"} in line for Claude to read.`); refresh(); });
      document.getElementById("rndClose")?.addEventListener("click", async e => {
        const left = D.authors.filter(a => !filedFor(a.research_row).length && stateOf(a) !== "Decided").length;
        // v8.02: asks with the Hub's own dialog (never the browser's confirm box)
        const ok = await B.askForm("Close this round?", `<p style="margin:0">${left ? `${left} author${left === 1 ? " has" : "s have"} no screenshot yet. They stay in Qualify; a new round lists them again.` : "Every author on it has a screenshot."} The screenshots and ranks already filed stay.</p>`, "Close the round");
        if (!ok) return;
        e.target.disabled = true; const { error } = await sb.rpc("screenshot_round_close", { p_round: rid });
        if (error) { e.target.disabled = false; return B.toast("Couldn't close it: " + error.message); }
        setLast(rid, 0); B.toast("Round closed."); location.hash = "#vetting/" + listId + "?view=queue"; });
    }
    // Paste (Cmd+V) anywhere on the round drops the screenshots in.
    const paste = e => { if (!main.isConnected || location.hash !== at || !document.getElementById("rndDrop")) return document.removeEventListener("paste", paste);
      if (document.getElementById("dlg")) return; const fl = [...(e.clipboardData?.files || [])]; if (!fl.length) return; e.preventDefault(); add(fl); };
    document.removeEventListener("paste", S.rndPaste || (() => {})); S.rndPaste = paste; document.addEventListener("paste", paste);
    const { data: rd } = await sb.from("screenshot_rounds").select("started_at").eq("id", rid).maybeSingle();
    D.started = rd?.started_at || "";
    await loadThumbs();
    draw(); tick();
  }

  window.HubRound = { init(b){ B = b; }, view };
})();

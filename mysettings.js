// BPF Hub › Settings › My settings (v7.99, Sat 12 Dec 2026; docs/pro-crm-study.html item 10, Area 9: "My settings" apart from
// the company's). Each person's own choices, saved as they change:
//   - Notifications: one switch per kind of bell notification (notification_settings, one row per person and kind; no row = on).
//     Off = no new ones of that kind are made for you (the database skips them, migration 0392); on again = new ones only.
//   - Morning email of tasks due and overdue: on / off and the hour (member_settings). SAVED ONLY: nothing sends it; the Hub
//     never sends email by itself. Said on screen.
//   - Home: which version of Home (Admins: Leads team or Admin, team.home_team via set_my_home_team) and Mine / Everyone (this browser).
//   - Appearance (moved here from the Settings page): Light, Dark or Match my computer (this browser).
//   - You: name, email and role (an Admin changes these in Settings › Team); links to your saved replies and pinned views.
//   HubMySettings.init(bridge); await HubMySettings.view()
(function(){
  "use strict";
  let B = null;
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const KINDS = [   // [kind in the database, title, what it is, Admins only]
    ["Mention", "Mentions", "Someone @mentioned you in a note"],
    ["Task", "Tasks given to you", "Someone gave you a task (made for you or moved to you)"],
    ["Reply", "Replies", "A real reply came in on a lead or conversation you own"],
    ["AI suggestion", "Claude's suggestions", "Claude made a suggestion on a lead you own that waits for your OK"],
    ["List", "Lists", "Someone else (or a job) imported a list for you"],
    ["Research", "Research done", "Research you asked for finished"],
    ["Job", "Background jobs", "A background job failed or is late (Admins)", true]];
  const HOURS = [5, 6, 7, 8, 9, 10, 11];

  const row = (title, sub, control, id) => `<div class="ms-row"${id ? ` id="${id}"` : ""}><div class="ms-t"><b>${title}</b>${sub ? `<span class="muted">${sub}</span>` : ""}</div><div class="ms-c">${control}</div></div>`;
  const sw = (name, on, label) => `<label class="ms-sw"><input type="checkbox" role="switch" data-ms="${esc(name)}" ${on ? "checked" : ""} aria-label="${esc(label)}"><span aria-hidden="true"></span></label>`;

  async function view(){
    const main = document.getElementById("main"), at = location.hash, S = B.S, me = S.me || {}, admin = me.app_role === "Admin";
    const [ns, ms] = await Promise.all([
      B.sb.from("notification_settings").select("kind,enabled,updated_at"),
      B.sb.from("member_settings").select("morning_email,morning_email_hour,updated_at").maybeSingle()]);
    if (location.hash !== at) return;
    const off = new Set((ns.data || []).filter(x => !x.enabled).map(x => x.kind)), M = ms.data || { morning_email: false, morning_email_hour: 7 };
    const loadErr = ns.error || ms.error;
    let who = "mine"; try { who = localStorage.getItem("bpf-today-who") === "everyone" ? "everyone" : "mine"; } catch {}
    const homeAdm = S.homeTeam === "Admin";
    main.innerHTML = `<div class="view ms" style="gap:14px;max-width:820px">
      <div><h2 style="margin:0">My settings</h2><p class="muted" style="margin:4px 0 0">Yours only. Each change saves at once. The team's and the company's settings are on <a href="#settings">Team and company</a>.</p></div>
      ${loadErr ? `<section class="panel" role="alert" style="border:2px solid var(--bad)"><b style="color:var(--bad)">Your settings didn't load</b> (${esc(loadErr.message)}). What you see may not be what's saved.</section>` : ""}
      <section class="panel"><header><h3>Notifications</h3></header>
        <p class="muted ms-p">What reaches the bell at the top. Off means no new ones of that kind for you; switching it back on brings new ones only.</p>
        ${KINDS.filter(k => !k[3] || admin).map(([k, title, d]) => row(esc(title), esc(d), sw("n:" + k, !off.has(k), title))).join("")}</section>
      <section class="panel" id="msMorning"><header><h3>Morning email</h3></header>
        ${row("Email me my tasks each morning", "Tasks due today and overdue, every weekday", sw("morning", M.morning_email, "Morning email"))}
        ${row("Send it at", "Eastern time", `<select data-ms="hour" aria-label="Hour" ${M.morning_email ? "" : "disabled"}>${HOURS.map(h => `<option value="${h}" ${h === Number(M.morning_email_hour) ? "selected" : ""}>${h}:00 AM</option>`).join("")}</select>`)}
        <p class="ms-note"><b>Saved only for now.</b> The Hub doesn't send this email yet: it never sends email by itself. Your choice is kept, so it's ready if a morning email is switched on later.</p></section>
      <section class="panel"><header><h3>Home</h3></header>
        ${admin ? row("Which Home", "Admin adds money this month, possible matches, access requests and background jobs", `<span class="seg" role="group" aria-label="Which Home"><a href="#" data-ms-home="Leads" ${homeAdm ? "" : 'aria-current="true"'}>Leads team</a><a href="#" data-ms-home="Admin" ${homeAdm ? 'aria-current="true"' : ""}>Admin</a></span>`)
          : row("Which Home", "Home shows the Leads team's day", `<span class="muted">Leads team</span>`)}
        ${row("Whose work Home opens on", "This browser", `<span class="seg" role="group" aria-label="Whose work"><a href="#" data-ms-who="mine" ${who === "mine" ? 'aria-current="true"' : ""}>Mine</a><a href="#" data-ms-who="everyone" ${who === "everyone" ? 'aria-current="true"' : ""}>Everyone</a></span>`)}</section>
      <section class="panel"><header><h3>Appearance</h3></header>
        ${row("Light or dark", "This browser", `<div id="themePick" role="group" aria-label="Appearance" class="ms-theme">${B.THEMES.map(([k, l]) => `<button type="button" data-theme="${k}" aria-pressed="${B.themeNow() === k}" class="thb">${esc(l)}</button>`).join("")}</div>`)}</section>
      <section class="panel"><header><h3>You</h3></header>
        ${row("Name", "", esc(me.name || ""))}${row("Email", "", esc(me.email || ""))}${row("Role", admin ? "" : "An Admin changes names and roles in Settings › Team", esc(me.app_role || ""))}
        <p class="muted ms-p" style="margin-top:8px">Also yours: <a href="#savedreplies">saved replies</a> (yours or shared) · pinned views (pin a view on any sheet; they show under Pinned in the sidebar) · records you opened lately (on <a href="#today">Home</a> and in search).</p></section></div>`;

    const save = async (what, p) => { const { error } = await p; if (error) { B.toast("Not saved: " + error.message); view(); return false; } B.toast(what); return true; };
    // v8.09 (Fable test F13): a double-click sent two saves at once and the slower one won, so the saved value could be the
    // opposite of the switch. Saves now go one at a time, and the last one always saves what the switch shows.
    main.querySelectorAll('[data-ms^="n:"]').forEach(x => { let chain = Promise.resolve(), want = 0;
      x.onchange = () => { const kind = x.dataset.ms.slice(2), mine = ++want;
        chain = chain.then(async () => { if (mine !== want) return;   // a newer click will save
          const on = x.checked;
          await save(`${(KINDS.find(z => z[0] === kind) || [kind, kind])[1]}: ${on ? "on" : "off"}.`, B.sb.from("notification_settings").upsert({ team_member: me.id, kind, enabled: on }, { onConflict: "team_member,kind" })); }); }; });
    const morning = main.querySelector('[data-ms="morning"]'), hour = main.querySelector('[data-ms="hour"]');
    let mChain = Promise.resolve(), mWant = 0;   // v8.09 (F13): one save at a time; the last saves what the form shows
    const saveM = msg => { const mine = ++mWant; mChain = mChain.then(() => mine !== mWant ? null :
      save(msg, B.sb.from("member_settings").upsert({ team_member: me.id, morning_email: morning.checked, morning_email_hour: Number(hour.value) }, { onConflict: "team_member" }))); };
    morning.onchange = () => { hour.disabled = !morning.checked; saveM(morning.checked ? "Morning email saved as on (not sent yet: the Hub doesn't send it)." : "Morning email off."); };
    hour.onchange = () => saveM(`Saved: ${hour.value}:00 AM Eastern.`);
    main.querySelectorAll("[data-ms-home]").forEach(a => a.onclick = async e => { e.preventDefault(); const t = a.dataset.msHome; if (t === (S.homeTeam === "Admin" ? "Admin" : "Leads")) return;
      const { error } = await B.sb.rpc("set_my_home_team", { p_team: t }); if (error) return B.toast("Couldn't switch: " + error.message);
      S.homeTeam = t; B.toast(`Home is now the ${t === "Admin" ? "Admin" : "Leads team"} version.`); B.route(); });
    main.querySelectorAll("[data-ms-who]").forEach(a => a.onclick = e => { e.preventDefault(); try { localStorage.setItem("bpf-today-who", a.dataset.msWho); } catch {} B.toast(`Home opens on ${a.dataset.msWho === "mine" ? "Mine" : "Everyone"}.`); view(); });
    main.querySelectorAll("#themePick [data-theme]").forEach(b => b.onclick = () => B.setTheme(b.dataset.theme));
    window.hubSettingsFind?.(main, ".ms-row", "section.panel");   // v8.27 "Find a setting" (index.html settingsFind)
  }

  window.HubMySettings = { init(b){ B = b; }, view };
})();

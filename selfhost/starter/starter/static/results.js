// Results dashboard: reads /api/state every 2 seconds and redraws. No build step, no libraries.
"use strict";

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const pct = (x, d = 1) => (x == null ? "–" : `${(x * 100).toFixed(d)}%`);
const num = (x, d = 2) => (x == null ? "–" : Number(x).toFixed(d));
const int = (x) => (x == null ? "–" : Number(x).toLocaleString("en"));
const time = (iso) => (iso ? new Date(iso).toLocaleTimeString() : "–");
let seenHooks = null;
let lastOk = 0;

function render(s) {
  const exp = s.experiment;
  $("exp-name").textContent = exp ? exp.name : "No experiment yet";
  $("exp-sub").innerHTML = exp
    ? `Experiment ${exp.id} on flag <code>${esc(s.flag.name)}</code> · ${esc(s.evaluation)} evaluation · started ${time(exp.started_at)}`
    : "Waiting for the provisioning step to create it.";
  $("status").textContent = exp ? exp.status : "none";

  // Decision
  const d = s.decision;
  $("decision").textContent = d.headline.toUpperCase();
  $("decision-detail").textContent = d.detail;
  $("rule").textContent = `Registered rule: ${s.registration.rule}`;

  // Flag now
  const f = s.flag;
  $("flag-name").textContent = f.name;
  $("flag-enabled").textContent = f.enabled == null ? "" : f.enabled ? "enabled" : "disabled";
  const valueOf = (arm) => (arm === "control" ? f.control : f.variants[arm]);
  const split = f.split || {};
  const only = Object.entries(split).find(([, p]) => p >= 100);
  const shown = only ? valueOf(only[0]) : f.value;
  $("flag-value").textContent = shown == null ? "–" : `“${shown}”`;
  const shares = (sp) =>
    Object.entries(sp)
      .map(([a, p]) => `${esc(a)} ${Number(p).toFixed(0)}%`)
      .join(", ");
  const rows = [["control", f.control], ...Object.entries(f.variants)].map(
    ([k, v]) => `<dt>${esc(k)}</dt><dd>“${esc(v)}”</dd>`,
  );
  if (f.experiment_split) rows.push(`<dt>in the experiment</dt><dd>${shares(f.experiment_split)}</dd>`);
  if (Object.keys(split).length) rows.push(`<dt>${f.experiment_split ? "everyone else" : "everyone"}</dt><dd>${shares(split)}</dd>`);
  $("flag-variants").innerHTML = rows.join("");
  const sw = Object.entries(s.switches || {});
  $("switches").innerHTML = sw.length
    ? sw.map(([k, v]) => `<code>${esc(k)}</code> is ${v == null ? "unknown" : v ? "on" : "off"}`).join(" · ")
    : "";

  // Live tallies
  const live = s.live;
  const share = Math.min(1, live.total_exposed / live.planned);
  $("progress-bar").style.width = `${(share * 100).toFixed(1)}%`;
  $("progress-text").textContent =
    `${int(live.total_exposed)} of ${int(live.planned)} planned visitors exposed ` +
    `(${int(live.simulated)} simulated, ${int(live.browser)} from browsers)` +
    (live.sample_done_at ? ` · sample complete at ${time(live.sample_done_at)}` : "");
  const arms = s.arms;
  $("live-table").innerHTML =
    "<tr><th>arm</th><th>exposed</th><th>signed up</th><th>rate</th><th>s on page</th></tr>" +
    arms
      .map((a) => {
        const x = live.arms[a] || {};
        return `<tr><td>${esc(a)}</td><td>${int(x.exposed ?? 0)}</td><td>${int(x.signups ?? 0)}</td><td>${pct(x.signup_rate)}</td><td>${num(x.seconds_mean, 1)}</td></tr>`;
      })
      .join("");

  // Flagsmith results
  const fr = s.flagsmith;
  const exposures = Object.entries(fr.exposures || {})
    .map(([a, n]) => `${esc(a)} ${int(n)}`)
    .join(", ");
  $("as-of").innerHTML = fr.as_of
    ? `As of ${time(fr.as_of)} · exposures counted by Flagsmith: ${exposures || "–"}` +
      (fr.srm_p_value != null ? ` · SRM p = ${num(fr.srm_p_value, 3)}` : "")
    : "Flagsmith has not computed results yet. The app asks it to once the planned sample is in.";
  const variants = arms.filter((a) => a !== "control");
  const head =
    "<tr><th>metric</th>" +
    arms.map((a) => `<th>${esc(a)} n</th><th>${esc(a)} mean</th>`).join("") +
    variants.map((v) => `<th>lift (${esc(v)})</th><th>95% interval</th><th>chance to win</th>`).join("") +
    "</tr>";
  const body = fr.metrics
    .map((m) => {
      const cells = arms
        .map((a) => {
          const x = m.arms[a];
          const mean = x ? (m.metric === s.registration.primary_metric ? pct(x.mean, 2) : num(x.mean, 2)) : "–";
          return `<td>${int(x?.n)}</td><td>${mean}</td>`;
        })
        .join("");
      const inf = variants
        .map((v) => {
          const i = m.inference[v];
          if (!i) return "<td>–</td><td>–</td><td>collecting</td>";
          const primary = m.metric === s.registration.primary_metric;
          const t = s.registration.threshold;
          const cls = !primary ? "" : i.chance_to_win >= t ? "win" : i.chance_to_win <= 1 - t ? "lose" : "";
          return `<td>${pct(i.lift)}</td><td>[${pct(i.ci_low)}, ${pct(i.ci_high)}]</td><td class="${cls}">${num(i.chance_to_win, 3)}</td>`;
        })
        .join("");
      return `<tr><td>${esc(m.metric)}${m.metric === s.registration.primary_metric ? " (primary)" : ""}</td>${cells}${inf}</tr>`;
    })
    .join("");
  $("results-table").innerHTML = fr.metrics.length ? head + body : "";
  const primary = fr.metrics.find((m) => m.metric === s.registration.primary_metric);
  const ctw = primary?.inference?.[s.registration.variant]?.chance_to_win;
  $("ctw").innerHTML =
    ctw == null
      ? ""
      : `<div class="meter"><span>chance ${esc(s.registration.variant)} wins</span>` +
        `<div class="bar" role="img" aria-label="chance to win ${num(ctw, 3)}"><span style="width:${(ctw * 100).toFixed(1)}%"></span><i style="left:${(s.registration.threshold * 100).toFixed(1)}%" title="registered threshold ${s.registration.threshold}"></i></div>` +
        `<b>${num(ctw, 3)}</b></div>`;
  const lr = fr.last_refresh;
  $("refresh-note").textContent = lr
    ? `Last recompute request ${time(lr.at)} (${lr.reason}): ${Object.entries(lr.replies)
        .map(([k, v]) => `${k} ${v}`)
        .join(", ")}. Flagsmith accepts one every 5 minutes.`
    : "Flagsmith accepts one recompute request every 5 minutes.";

  // Webhooks
  const hooks = live.webhooks || [];
  const known = seenHooks;
  seenHooks = new Set(hooks.map((h) => h.received_at + h.feature));
  $("hooks").innerHTML = hooks.length
    ? hooks
        .slice(0, 12)
        .map((h) => {
          const fresh = known && !known.has(h.received_at + h.feature) ? ' class="fresh"' : "";
          // Flagsmith sends no previous state for some changes (a rollout, for one): then show the new state.
          const b = h.before;
          const a = h.after || {};
          const parts = [];
          if (b && b.enabled !== a.enabled) parts.push(`enabled ${b.enabled} → ${a.enabled}`);
          else if (!b && a.enabled != null) parts.push(`enabled ${a.enabled}`);
          if (b && b.value !== a.value) parts.push(`value “${esc(b.value)}” → “${esc(a.value)}”`);
          const split = (a.weights || []).filter((w) => w.pct > 0);
          if (split.length) parts.push(`split ${split.map((w) => `${esc(w.arm ?? w.option)} ${Number(w.pct).toFixed(0)}%`).join(", ")}`);
          const what = parts.length ? ` ${parts.join(", ")}` : "";
          return `<li${fresh}><b>${time(h.received_at)}</b> <code>${esc(h.feature)}</code> ${esc(h.event_type)} (${esc(h.scope)})${what}</li>`;
        })
        .join("")
    : "<li>No flag changes received yet.</li>";

  // Registration
  const r = s.registration;
  $("reg-check").textContent =
    r.matches == null
      ? "Flagsmith holds no registration hash for this experiment."
      : r.matches
        ? "registration.md matches the hash Flagsmith stored when the experiment was created."
        : "registration.md has changed since the experiment was created.";
  $("reg-check").className = r.matches === false ? "note lose" : "note";
  $("hypothesis").textContent = r.hypothesis;
  $("reg-hash").textContent = `sha256 ${r.sha256}`;

  const links = [`<a href="/">Sample app</a>`, `<a href="${esc(s.links.flagsmith)}">Flagsmith dashboard</a>`];
  if (s.links.experiment) links.push(`<a href="${esc(s.links.experiment)}">this experiment in Flagsmith</a>`);
  $("links").innerHTML = links.join(" · ") + " · Simulated visitors are not real users.";
  $("errors").textContent = (s.errors || []).join("\n");
}

async function tick() {
  try {
    const r = await fetch("/api/state", { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    render(await r.json());
    lastOk = Date.now();
  } catch (e) {
    $("errors").textContent = `Cannot read /api/state: ${e.message}`;
  }
  $("live").classList.toggle("stale", Date.now() - lastOk > 6000);
}

$("refresh").addEventListener("click", async () => {
  const b = $("refresh");
  b.disabled = true;
  try {
    await fetch("/api/refresh", { method: "POST" });
  } finally {
    setTimeout(() => (b.disabled = false), 3000);
    tick();
  }
});

tick();
setInterval(tick, 2000);

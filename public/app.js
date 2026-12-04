const $ = (s, r = document) => r.querySelector(s);
const getJSON = (k, d) => { try { return JSON.parse(localStorage[k]) ?? d; } catch { return d; } };
const setJSON = (k, v) => { localStorage[k] = JSON.stringify(v); };
const localIso = (d) => new Date(d - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
const toDate = (s) => new Date(String(s).replace(' ', 'T'));
const fmtDur = (m) => `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
const fmtDate = (s) => toDate(s).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const send = (method, url, body) => fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
const post = (body) => send('POST', '/api/sessions', body);
// Appel qui lève l'erreur du serveur en message lisible
async function api(url, body) {
  const r = await send('POST', url, body);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Erreur, réessaie');
  return data;
}

// shortcut: tranches converties en valeur représentative, à remplacer par un compteur si Surfrider veut du chiffre exact
const BUCKETS = [[0, 'Personne'], [3, '1–5'], [12, '6–20'], [30, '20+']];
const BOATS = [['boats_fishing', '🎣', 'Pêche'], ['boats_leisure', '🚤', 'Loisir'], ['boats_sail', '⛵', 'Voile']];
const BADGES = [
  ['🏄', 'Première vague', '1 session', (h) => h.length >= 1],
  ['🔟', 'Habitué·e', '10 sessions', (h) => h.length >= 10],
  ['❄️', "Sentinelle d'hiver", 'Une session en déc., janv. ou févr.', (h) => h.some((r) => [12, 1, 2].includes(+r.started_at.slice(5, 7)))],
  ['⏱️', 'Amphibie', "10 h dans l'eau", (h) => h.reduce((a, r) => a + r.minutes, 0) >= 600],
  ['🕵️', 'Œil de lynx', '5 pollutions signalées', (h) => h.filter((r) => r.pollution).length >= 5],
  ['🧭', 'Globe-surfeur', '3 spots différents', (h) => new Set(h.map((r) => r.spot_id)).size >= 3],
];
const earned = (h) => BADGES.filter((b) => b[3](h));

let spots = [], meta, conditions = {}, history = [];
let me = null; // compte connecté (null = visiteur : il voit tout mais n'enregistre rien)
const spotSel = $('#spot');

const tile = (k, on) =>
  `<button type="button" class="tile" data-k="${k}" aria-pressed="${on}"><span class="e">${emoji(k)}</span>${label(k)}</button>`;
function bindTiles(root, arr) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('.tile[data-k]');
    if (!b) return;
    const i = arr.indexOf(b.dataset.k);
    i < 0 ? arr.push(b.dataset.k) : arr.splice(i, 1);
    b.setAttribute('aria-pressed', i < 0);
  });
}

/* ---------- Spot & conditions ---------- */
// Distance en km (haversine)
function km(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
const NEAR_KM = 15; // au-delà, on n'est pas « sur » ce spot
let userPicked = false;

let toastT;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), 4500);
}

function renderSpots() {
  const v = spotSel.value || localStorage.spot;
  const lvl = Object.fromEntries(alerts.map((a) => [a.spot_id, a.level]));
  spotSel.innerHTML = spots.map((s) => `<option value="${s.id}">${lvl[s.id] === 'danger' ? '🚨 ' : lvl[s.id] ? '⚠️ ' : ''}${esc(s.name)}${s.city ? ' · ' + esc(s.city) : ''}</option>`).join('');
  if (spots.some((s) => s.id == v)) spotSel.value = v;
}

// manual : l'utilisateur l'a demandé, on explique les échecs et on propose de créer un spot
function locate(manual) {
  // Le navigateur refuse la géoloc hors HTTPS (sauf localhost) : sans ce message, rien ne se passe
  if (!window.isSecureContext || !navigator.geolocation) {
    if (manual) toast('📍 Localisation impossible : ouvre le site en https://');
    return;
  }
  const btn = $('#locate');
  btn.classList.add('busy');
  navigator.geolocation.getCurrentPosition((p) => {
    btn.classList.remove('busy');
    const here = { lat: p.coords.latitude, lon: p.coords.longitude };
    const s = spots.reduce((a, b) => (km(here, b) < km(here, a) ? b : a));
    const d = km(here, s);
    // La position arrive parfois après que l'utilisateur a choisi un spot : ne jamais écraser son choix
    if (!manual && userPicked) return;
    if (d <= NEAR_KM) {
      $('#spotnew').innerHTML = '';
      if (s.id != spotSel.value) { spotSel.value = s.id; onSpotChange(); }
      if (manual) toast(`📍 ${s.name}, à ${d < 1 ? Math.round(d * 1000) + ' m' : d.toFixed(1) + ' km'}`);
    } else if (manual) offerSpot(here, s, d);
  }, (err) => {
    btn.classList.remove('busy');
    if (manual) toast(err.code === 1 ? '📍 Localisation refusée : autorise-la dans les réglages du navigateur' : '📍 Position introuvable, réessaie');
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 120000 });
}

function offerSpot(here, s, d) {
  $('#spotnew').innerHTML = `<form class="spotnew">
    <p>📍 Aucun spot connu près de toi (le plus proche, ${esc(s.name)}, est à ${Math.round(d)} km). On ajoute celui-ci ?</p>
    <input name="n" placeholder="Nom du spot" required minlength="2" maxlength="100">
    <input name="c" placeholder="Ville" maxlength="100">
    <div class="row2"><button class="go">➕ Créer le spot ici</button><button class="go alt" type="button" data-act="cancel">Plus tard</button></div></form>`;
  const f = $('#spotnew form');
  f.n.focus();
  $('[data-act=cancel]', f).onclick = () => { $('#spotnew').innerHTML = ''; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await fetch('/api/spots', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: f.n.value, city: f.c.value, ...here }) });
      if (!r.ok) throw 0;
      const spot = await r.json();
      spots = await fetch('/api/spots').then((x) => x.json());
      renderSpots();
      spotSel.value = spot.id;
      $('#spotnew').innerHTML = '';
      onSpotChange();
      toast(`✅ Spot « ${spot.name} » ajouté`);
    } catch { toast('Création impossible, réessaie'); }
  };
}

/* ---------- Alertes ---------- */
let alerts = [];
const AVOID = "🚫 Mieux vaut éviter l'eau aujourd'hui";
const dangerHere = () => alerts.some((a) => a.spot_id == spotSel.value && a.level === 'danger');
const ago = (s) => {
  const h = Math.round((Date.now() - toDate(s)) / 3600e3);
  return h < 1 ? "il y a moins d'une heure" : h < 24 ? `il y a ${h} h` : `il y a ${Math.round(h / 24)} j`;
};
async function loadAlerts() {
  try { alerts = await fetch('/api/alerts').then((r) => r.json()); } catch { /* hors ligne */ }
  renderSpots();
  renderAlert();
}
function renderAlert() {
  const box = $('#alert');
  const a = alerts.find((x) => x.spot_id == spotSel.value);
  box.className = `alert ${a ? a.level : ''}`;
  if (!a) return (box.innerHTML = '');
  if (a.level === 'danger') $('#verdict').textContent = AVOID;
  const parts = Object.entries(a.pollution).map(([k, n]) => `${emoji(k)} ${label(k)}${n > 1 ? ' ×' + n : ''}`);
  if (a.health >= 2) parts.push(`🤒 ${a.health} surfeurs malades après leur session`);
  box.innerHTML = `<b>${a.level === 'danger' ? '🚨 Alerte sur ce spot' : '⚠️ Signalements récents'}</b>
    <span>${parts.join(' · ')}</span><small>Dernier signalement ${ago(a.last)}</small>`;
}
function onSpotChange() {
  loadConditions();
  renderAlert();
}
$('#report').addEventListener('click', () => {
  draft = { kinds: [] };
  steps = [!me && STEPS.account, STEPS.alert].filter(Boolean);
  idx = 0;
  flow.showModal();
  show();
});

function verdict(c) {
  const w = c.wave_height, v = c.wind_speed_10m;
  if (w == null) return '🌊 Pas de prévision de houle ici';
  if (w > 3) return '⚠️ Grosse houle, pour les expérimenté·es';
  if (v > 30) return '💨 Gros vent, ça va être haché';
  if (w < 0.4) return '😴 Flat, sors le longboard ou le paddle';
  if (v < 15 && w >= 0.8) return '🔥 Ça rentre, fonce !';
  return '🙂 Surfable';
}

async function loadConditions() {
  const s = spots.find((x) => x.id == spotSel.value);
  if (!s) return;
  localStorage.spot = s.id;
  $('#verdict').textContent = '…';
  const q = `latitude=${s.lat}&longitude=${s.lon}&timezone=auto`;
  try {
    const [m, w] = await Promise.all([
      fetch(`https://marine-api.open-meteo.com/v1/marine?${q}&current=wave_height,wave_period,sea_surface_temperature,sea_level_height_msl`).then((r) => r.json()),
      fetch(`https://api.open-meteo.com/v1/forecast?${q}&current=temperature_2m,wind_speed_10m,wind_direction_10m`).then((r) => r.json()),
    ]);
    const c = { ...m.current, ...w.current };
    conditions = { wave_height: c.wave_height, wind_speed: c.wind_speed_10m, water_temp: c.sea_surface_temperature };
    const chip = (v, t) => (v == null ? '' : `<span>${t}</span>`);
    $('#verdict').textContent = dangerHere() ? AVOID : verdict(c);
    $('#conditions').innerHTML =
      chip(c.wave_height, `🌊 ${c.wave_height} m · ${c.wave_period ?? '?'} s`) +
      chip(c.wind_speed_10m, `💨 ${Math.round(c.wind_speed_10m)} km/h <i class="arrow" style="transform:rotate(${c.wind_direction_10m + 180}deg)">↑</i>`) +
      chip(c.sea_surface_temperature, `🌡️ eau ${c.sea_surface_temperature}°`) +
      chip(c.temperature_2m, `☀️ air ${Math.round(c.temperature_2m)}°`) +
      chip(c.sea_level_height_msl, `🌀 marée ${c.sea_level_height_msl > 0 ? '+' : ''}${c.sea_level_height_msl} m`);
  } catch {
    conditions = {};
    $('#verdict').textContent = '📶 Conditions indisponibles';
    $('#conditions').innerHTML = '';
  }
}

/* ---------- Chrono ---------- */
function renderTimer() {
  const t = +localStorage.timerStart;
  const b = $('#timer');
  b.classList.toggle('on', !!t);
  if (!t) {
    b.innerHTML = `<span class="cta-main">À l'eau !</span><span class="cta-sub">Lance le chrono</span>`;
    return;
  }
  const s = Math.floor((Date.now() - t) / 1000);
  const p = (n) => String(n).padStart(2, '0');
  b.innerHTML = `<span class="cta-sub">${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}</span><span class="cta-main">Je sors</span>`;
}
$('#timer').addEventListener('click', () => {
  const t = +localStorage.timerStart;
  if (t) {
    const ms = Date.now() - t;
    // Les heures sont à la minute : sous 1 min, début = fin et le serveur refuserait. C'est un appui par erreur : on annule.
    if (ms < 60e3) {
      delete localStorage.timerStart;
      renderTimer();
      return toast("⏹ Chrono annulé (moins d'une minute)");
    }
    // Le chrono ne s'arrête qu'une fois la session enregistrée : fermer la story = « je retourne à l'eau ».
    // Chrono oublié (> 12 h) : on fait corriger les heures dès le début plutôt que d'échouer à la fin.
    startFlow({ started_at: localIso(new Date(t)), ended_at: localIso(new Date()), fixTimes: ms > MAX_MS });
  } else {
    localStorage.timerStart = Date.now();
    locate(true);
    renderTimer();
  }
});
$('#past').addEventListener('click', () => startFlow({ past: true }));
// Ne redessine que si le chrono tourne et que l'onglet est visible (pas de DOM recréé pour rien)
setInterval(() => localStorage.timerStart && !document.hidden && renderTimer(), 1000);
document.addEventListener('visibilitychange', () => !document.hidden && renderTimer());

/* ---------- La story de fin de session ---------- */
const flow = $('#flow');
const MAX_MS = 12 * 3600e3; // même limite que le serveur
let draft, steps, idx;

function newStep() {
  const el = document.createElement('div');
  el.className = 'step enter';
  $('#stepwrap').replaceChildren(el);
  return el;
}
function startFlow(init) {
  draft = { pollution: [], products: getJSON('lastProducts', []), notes: '', ...init };
  // Visiteur : le compte est demandé au moment d'enregistrer, pas avant (le chrono marche sans compte)
  steps = [!me && STEPS.account, (init.past || init.fixTimes) && STEPS.times, STEPS.water, STEPS.crowd, STEPS.products, STEPS.note].filter(Boolean);
  idx = 0;
  flow.showModal();
  show();
}
function show() {
  $('.bars', flow).innerHTML = steps.map((_, i) => `<i class="${i <= idx ? 'done' : ''}"></i>`).join('');
  $('[data-act=back]', flow).style.visibility = idx ? 'visible' : 'hidden';
  steps[idx](newStep());
}
const next = () => (++idx < steps.length ? show() : save());
flow.addEventListener('click', (e) => {
  const a = e.target.closest('.flowtop [data-act]')?.dataset.act;
  if (a === 'close') flow.close();
  if (a === 'back' && idx > 0) { idx--; show(); }
});

const STEPS = {
  account(el, mode = 'register') {
    const qs = Object.entries(meta.QUESTIONS).map(([k, q]) => `<option value="${k}">${esc(q)}</option>`).join('');
    const link = (m, t) => `<button type="button" class="link" data-mode="${m}">${t}</button>`;
    const forms = {
      register: `<h3>Crée ton compte 🤙</h3><p>Pour garder ton carnet et aider Surfrider. 30 secondes.</p>
        <input name="email" type="email" placeholder="Email" autocomplete="email" required maxlength="190">
        <input name="pseudo" placeholder="Pseudo" autocomplete="nickname" required minlength="2" maxlength="40">
        <input name="password" type="password" placeholder="Mot de passe (8 caractères min.)" autocomplete="new-password" required minlength="8" maxlength="128">
        <label>Question secrète, si tu oublies ton mot de passe<select name="question" required>${qs}</select></label>
        <input name="answer" placeholder="Ta réponse secrète" autocomplete="off" required minlength="2" maxlength="100">
        <p class="err" role="alert"></p><button class="go">Créer mon compte</button>
        <div class="links">${link('login', "J'ai déjà un compte")}</div>`,
      login: `<h3>Re-salut ! 🌊</h3><p>Connecte-toi pour enregistrer.</p>
        <input name="email" type="email" placeholder="Email" autocomplete="email" required maxlength="190">
        <input name="password" type="password" placeholder="Mot de passe" autocomplete="current-password" required maxlength="128">
        <p class="err" role="alert"></p><button class="go">Me connecter</button>
        <div class="links">${link('forgot', 'Mot de passe oublié ?')}${link('register', 'Créer un compte')}</div>`,
      forgot: `<h3>Mot de passe oublié 🔑</h3><p>Réponds à ta question secrète pour en choisir un nouveau.</p>
        <input name="email" type="email" placeholder="Email du compte" autocomplete="email" required maxlength="190">
        <div class="q2" hidden><p class="secret"></p>
          <input name="answer" placeholder="Ta réponse" autocomplete="off" maxlength="100">
          <input name="password" type="password" placeholder="Nouveau mot de passe (8 min.)" autocomplete="new-password" minlength="8" maxlength="128"></div>
        <p class="err" role="alert"></p><button class="go">Continuer</button>
        <div class="links">${link('login', 'Retour à la connexion')}</div>`,
    };
    el.innerHTML = `<form class="auth">${forms[mode]}</form>`;
    const f = $('form', el);
    f.querySelector('input').focus();
    el.addEventListener('click', (e) => {
      const m = e.target.closest('[data-mode]')?.dataset.mode;
      if (m) STEPS.account(newStep(), m);
    });
    f.onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('.go', f);
      $('.err', f).textContent = '';
      btn.disabled = true;
      try {
        const v = Object.fromEntries(new FormData(f));
        if (mode === 'forgot' && $('.q2', f).hidden) {
          const { question } = await api('/api/forgot', { email: v.email });
          $('.secret', f).textContent = `🔐 ${question}`;
          $('.q2', f).hidden = false;
          f.answer.required = f.password.required = true;
          f.answer.focus();
          btn.textContent = 'Changer mon mot de passe';
          return;
        }
        const { user } = await api({ register: '/api/register', login: '/api/login', forgot: '/api/reset' }[mode], v);
        setUser(user);
        if (mode === 'forgot') toast('🔑 Mot de passe changé, tu es connecté·e');
        next();
      } catch (x) {
        $('.err', f).textContent = x.message;
      } finally {
        btn.disabled = false;
      }
    };
  },
  welcome(el) {
    el.innerHTML = `<div class="done"><div class="big-emoji">🤙</div><h3>Salut ${esc(me.pseudo)} !</h3>
      <p>Ton carnet est prêt. Appuie sur <b>À l'eau !</b> en arrivant au spot.</p>
      <button class="go" type="button">C'est parti</button></div>`;
    $('.go', el).onclick = () => flow.close();
  },
  times(el) {
    const now = new Date();
    el.innerHTML = `<form><h3>${draft.fixTimes ? 'Chrono oublié&nbsp;? 😅<br>Corrige tes heures' : "Tu étais à l'eau quand&nbsp;? 🕐"}</h3>
      <label>Début<input type="datetime-local" name="s" value="${draft.started_at || localIso(new Date(now - 90 * 60e3))}" required></label>
      <label>Fin<input type="datetime-local" name="e" value="${draft.ended_at || localIso(now)}" required></label>
      <p class="err" role="alert"></p><button class="go">Suivant</button></form>`;
    $('form', el).onsubmit = (e) => {
      e.preventDefault();
      const f = e.target;
      if (f.e.value <= f.s.value) return ($('.err', el).textContent = 'La fin doit être au moins une minute après le début');
      if (new Date(f.e.value) - new Date(f.s.value) > MAX_MS) return ($('.err', el).textContent = 'Une session de plus de 12 h ? Vérifie les heures');
      draft.started_at = f.s.value;
      draft.ended_at = f.e.value;
      next();
    };
  },
  water(el) {
    el.innerHTML = `<h3>L'eau était comment&nbsp;?</h3><p>Touche tout ce que tu as remarqué.</p>
      <div class="tiles"><button type="button" class="tile ok" data-act="ras"><span class="e">✨</span>Nickel</button>
      ${meta.POLLUTION.map((k) => tile(k, draft.pollution.includes(k))).join('')}</div>
      <button class="go" type="button">Suivant</button>`;
    bindTiles(el, draft.pollution);
    $('[data-act=ras]', el).onclick = () => { draft.pollution.length = 0; next(); };
    $('.go', el).onclick = next;
  },
  crowd(el) {
    const seg = (k, t) => `<p class="q">${t}</p><div class="seg" data-k="${k}">${BUCKETS.map(([v, l]) =>
      `<button type="button" data-v="${v}" aria-pressed="${draft[k] === v}">${l}</button>`).join('')}</div>`;
    el.innerHTML = `<h3>Il y avait du monde&nbsp;? 👀</h3>
      ${seg('swimmers', '🏊 Baigneurs')}${seg('nautical', "🏄 Autres pratiquants à l'eau")}
      <p class="q">Des bateaux ? <small>Tape une fois par bateau vu</small></p>
      <div class="tiles">${BOATS.map(([k, e, l]) =>
        `<button type="button" class="tile boat" data-b="${k}"><span class="e">${e}</span>${l}<b>${draft[k] ?? 0}</b></button>`).join('')}</div>
      <button type="button" class="link" data-act="reset">↺ Bateaux à zéro</button>
      <button class="go" type="button">Suivant</button>`;
    el.addEventListener('click', (e) => {
      const s = e.target.closest('.seg button');
      if (s) {
        draft[s.parentNode.dataset.k] = +s.dataset.v;
        s.parentNode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b === s));
      }
      const b = e.target.closest('[data-b]');
      if (b) {
        draft[b.dataset.b] = (draft[b.dataset.b] || 0) + 1;
        $('b', b).textContent = draft[b.dataset.b];
        b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
      }
      if (e.target.closest('[data-act=reset]')) {
        BOATS.forEach(([k]) => delete draft[k]);
        el.querySelectorAll('[data-b] b').forEach((x) => (x.textContent = 0));
      }
    });
    $('.go', el).onclick = next;
  },
  products(el) {
    el.innerHTML = `<h3>Sur ta peau aujourd'hui&nbsp;? 🧴</h3>
      <p>${draft.products.length ? 'On a repris tes choix de la dernière fois.' : "Ce qui finit dans l'eau avec toi."}</p>
      <div class="tiles"><button type="button" class="tile ok" data-act="none"><span class="e">🙅</span>Rien</button>
      ${meta.PRODUCTS.map((k) => tile(k, draft.products.includes(k))).join('')}</div>
      <button class="go" type="button">Suivant</button>`;
    bindTiles(el, draft.products);
    $('[data-act=none]', el).onclick = () => { draft.products.length = 0; next(); };
    $('.go', el).onclick = next;
  },
  alert(el) {
    const s = spots.find((x) => x.id == spotSel.value);
    el.innerHTML = `<h3>🚨 Qu'est-ce que tu vois&nbsp;?</h3>
      <p>À <b>${esc(s.name)}</b>, maintenant. Les surfeurs du coin et Surfrider seront prévenus.</p>
      <div class="tiles">${meta.POLLUTION.map((k) => tile(k, false)).join('')}</div>
      <p class="err" role="alert"></p>
      <button class="go danger" type="button">Envoyer l'alerte</button>`;
    bindTiles(el, draft.kinds);
    $('.go', el).onclick = async () => {
      if (!draft.kinds.length) return ($('.err', el).textContent = 'Touche au moins une tuile');
      try {
        await api('/api/alerts', { spot_id: s.id, kinds: draft.kinds });
      } catch (x) {
        return ($('.err', el).textContent = x instanceof TypeError ? '📶 Envoi impossible, réessaie quand tu as du réseau' : x.message);
      }
      $('.bars', flow).querySelectorAll('i').forEach((i) => (i.className = 'done'));
      const d = newStep();
      d.innerHTML = `<div class="done"><div class="big-emoji">📣</div><h3>Alerte envoyée !</h3>
        <p>Les surfeurs qui regardent ${esc(s.name)} la verront pendant 48 h. Merci d'ouvrir l'œil 👀</p>
        <button class="go" type="button">Fermer</button></div>`;
      $('.go', d).onclick = () => flow.close();
      loadAlerts();
    };
  },
  note(el) {
    el.innerHTML = `<form><h3>Un dernier mot&nbsp;? ✍️</h3><p>Facultatif.</p>
      <textarea name="n" rows="4" maxlength="1000" placeholder="Une cuvette de toilette dans le line-up ?">${esc(draft.notes)}</textarea>
      <p class="err" role="alert"></p><button class="go">Envoyer 🌊</button></form>`;
    $('form', el).onsubmit = (e) => { e.preventDefault(); draft.notes = e.target.n.value; next(); };
  },
};

async function save() {
  const { past, ...rest } = draft;
  // Pour une session passée, les conditions actuelles ne sont pas celles de la session
  const body = { ...rest, ...(past ? {} : conditions), spot_id: spotSel.value };
  setJSON('lastProducts', draft.products);
  const before = earned(history);
  let queued = false;
  try {
    const r = await post(body);
    idx = steps.length - 1;
    if (r.status === 401) {
      // Connexion expirée pendant la story : on redemande le compte, puis on renvoie
      setUser(null);
      steps.splice(idx, 0, STEPS.account);
      return show();
    }
    if (!r.ok) {
      $('.err', flow).textContent = (await r.json().catch(() => ({}))).error || 'Erreur, réessaie';
      return;
    }
  } catch {
    // Pas de réseau sur la plage : on garde la session et on l'enverra plus tard
    setJSON(queueKey(), [...getJSON(queueKey(), []), body]);
    queued = true;
  }
  if (!past) delete localStorage.timerStart;
  renderTimer();
  await loadHistory();
  if (body.pollution.length) loadAlerts();
  done(body, queued, earned(history).filter((b) => !before.includes(b)));
}

function done(body, queued, fresh) {
  $('.bars', flow).querySelectorAll('i').forEach((i) => (i.className = 'done'));
  $('[data-act=back]', flow).style.visibility = 'hidden';
  const min = Math.round((new Date(body.ended_at) - new Date(body.started_at)) / 60e3);
  const spot = spots.find((s) => s.id == body.spot_id);
  const el = newStep();
  el.innerHTML = `<div class="done"><div class="big-emoji">🌊</div>
    <p class="dur">${fmtDur(min)}</p><p>dans l'eau à <b>${esc(spot?.name)}</b></p>
    <h3>Merci pour l'océan !</h3>
    <p>${queued ? '📶 Pas de réseau : session gardée sur ton téléphone, elle partira toute seule.' : "Tes données aident Surfrider à surveiller l'eau toute l'année."}</p>
    ${fresh.map((b) => `<div class="newbadge">${b[0]} Nouveau badge : <b>${b[1]}</b></div>`).join('')}
    <button class="go" type="button">Fermer</button></div>`;
  $('.go', el).onclick = () => flow.close();
  for (let i = 0; i < 14; i++) {
    const s = document.createElement('span');
    s.className = 'bubble';
    s.textContent = '🫧';
    s.style.left = `${Math.random() * 100}%`;
    s.style.animationDelay = `${Math.random()}s`;
    flow.append(s);
    setTimeout(() => s.remove(), 4500);
  }
}

/* ---------- Carnet ---------- */
// Une file par compte : sur un téléphone partagé, les sessions de l'un ne partent pas sur le compte de l'autre
const queueKey = () => `queue:${me?.id}`;
async function flushQueue() {
  if (!me) return;
  const rest = [];
  for (const b of getJSON(queueKey(), [])) {
    try {
      const s = (await post(b)).status;
      if (s >= 500 || s === 401) rest.push(b);
    } catch { rest.push(b); }
  }
  setJSON(queueKey(), rest);
}

function setUser(u) {
  me = u;
  if (!u) history = [];
  renderAccount();
  flushQueue().then(loadHistory);
}
function renderAccount() {
  $('#dash').hidden = !me; // tableau de bord : visible une fois connecté
  $('#account').innerHTML = me
    ? `👤 <b>${esc(me.pseudo)}</b>${me.isAdmin ? ' <a class="link" href="admin.html">🛠 Admin</a>' : ''}
       <button type="button" class="link" data-acc="logout">Déconnexion</button>`
    : '<button type="button" class="go small" data-acc="login">Se connecter</button>';
}
function openAccount() {
  draft = {};
  steps = [STEPS.account, STEPS.welcome];
  idx = 0;
  flow.showModal();
  show();
}
document.addEventListener('click', async (e) => {
  const a = e.target.closest('[data-acc]')?.dataset.acc;
  if (a === 'login') openAccount();
  if (a === 'logout') {
    await send('POST', '/api/logout');
    setUser(null);
    toast('À bientôt 🤙');
  }
});

async function loadHistory() {
  if (!me) { history = []; return renderCarnet(); }
  try {
    const r = await fetch('/api/sessions');
    if (r.status === 401) return setUser(null);
    history = await r.json();
  } catch { /* hors ligne : on garde l'affichage */ }
  renderCarnet();
}

function renderCarnet() {
  if (!me) {
    $('#totals').innerHTML = $('#badges').innerHTML = $('#followup').innerHTML = '';
    $('#history').innerHTML = `<li class="empty">📓 Ton carnet t'attend.<br>Crée un compte pour garder tes sessions,
      gagner des badges et aider Surfrider. Sans compte, tu peux tout consulter.
      <button type="button" class="go" data-acc="login">Créer mon compte</button></li>`;
    return;
  }
  const min = history.reduce((a, r) => a + r.minutes, 0);
  const month = history.filter((r) => r.started_at.slice(0, 7) === localIso(new Date()).slice(0, 7)).length;
  const pending = getJSON(queueKey(), []).length;
  $('#totals').innerHTML = `<div><b>${history.length}</b><small>sessions</small></div>
    <div><b>${fmtDur(min)}</b><small>dans l'eau</small></div>
    <div><b>${month}</b><small>ce mois-ci</small></div>`;
  const got = earned(history);
  $('#badges').innerHTML = BADGES.map((b) =>
    `<span class="badge ${got.includes(b) ? 'got' : ''}" title="${b[1]} : ${b[2]}"><i>${b[0]}</i>${b[1]}</span>`).join('');
  $('#history').innerHTML = (pending ? `<li class="sess pending">📶 ${pending} session(s) en attente de réseau</li>` : '') +
    (history.map((r) => `<li class="sess">
      <div class="when">${fmtDate(r.started_at)}</div>
      <div class="what"><b>${esc(r.spot)}</b><small>${esc(r.city)} · ${fmtDur(r.minutes)}</small></div>
      <div class="tags">${(r.pollution ? r.pollution.split(',') : []).map(emoji).join('')}
        ${r.health ? r.health.split(',').map(emoji).join('') : ''}
        <button class="mini" type="button" data-id="${r.id}" title="Signaler un symptôme">🩺</button></div>
    </li>`).join('') || `<li class="empty">Pas encore de session.<br>Appuie sur <b>À l'eau !</b> en arrivant au spot 🏄</li>`);
  renderFollowup();
}
$('#history').addEventListener('click', (e) => {
  const b = e.target.closest('[data-id]');
  if (b) renderFollowup(history.find((r) => r.id == b.dataset.id));
});

// Les symptômes arrivent après coup : on demande 3 h à 3 jours après la session, une seule fois
function renderFollowup(force) {
  const box = $('#followup');
  const asked = getJSON('asked', []);
  const age = (r) => Date.now() - toDate(r.ended_at);
  const s = force || history.find((r) => !r.health && !asked.includes(r.id) && age(r) > 3 * 3600e3 && age(r) < 72 * 3600e3);
  if (!s) return (box.innerHTML = '');
  const sel = s.health ? s.health.split(',') : [];
  box.innerHTML = `<div class="follow">
    <p>🩺 Ta session à <b>${esc(s.spot)}</b> (${fmtDate(s.started_at)}) : tout va bien depuis ?</p>
    <div class="row2"><button class="go alt" type="button" data-a="ok">👍 Nickel</button><button class="go" type="button" data-a="ko">🤒 Bof</button></div>
    <div class="more" ${force ? '' : 'hidden'}><div class="tiles">${meta.HEALTH.map((k) => tile(k, sel.includes(k))).join('')}</div>
    <button class="go" type="button" data-a="send">Envoyer</button></div></div>`;
  bindTiles(box.firstElementChild, sel);
  const markAsked = () => setJSON('asked', [...asked, s.id]);
  box.onclick = async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'ok') { markAsked(); box.innerHTML = '<div class="follow"><p>🤙 Top, bon surf !</p></div>'; setTimeout(renderFollowup, 1500); }
    if (a === 'ko') $('.more', box).hidden = false;
    if (a === 'send') {
      await send('PATCH', `/api/sessions/${s.id}/health`, { health: sel });
      markAsked();
      box.innerHTML = '<div class="follow"><p>Merci, prends soin de toi 💙 Ces infos comptent pour Surfrider.</p></div>';
      setTimeout(loadHistory, 2000);
    }
  };
  if (force) box.scrollIntoView({ behavior: 'smooth' });
}

/* ---------- Démarrage ---------- */
(async () => {
  renderTimer();
  let who;
  [spots, meta, who] = await Promise.all(['/api/spots', '/api/meta', '/api/me'].map((u) => fetch(u).then((r) => r.json())));
  me = who.user;
  renderAccount();
  renderSpots();
  spotSel.addEventListener('change', () => { userPicked = true; onSpotChange(); });
  $('#locate').addEventListener('click', () => locate(true));
  // Déjà autorisée : on se place tout seul sur le spot où l'on est (sans popup)
  navigator.permissions?.query({ name: 'geolocation' }).then((p) => p.state === 'granted' && locate(false)).catch(() => {});
  loadConditions();
  loadAlerts();
  setInterval(() => !document.hidden && loadAlerts(), 5 * 60e3);
  await flushQueue();
  loadHistory();
})();

const express = require('express');
const mysql = require('mysql2/promise');
const crypto = require('crypto');
const { promisify } = require('util');
const { once } = require('events');
const fiab = require('./fiabilite');
const chat = require('./chatbot');

const scrypt = promisify(crypto.scrypt);

/* ---------- Sécurité : secrets, comptes ---------- */
const QUESTIONS = {
  animal: 'Le nom de ton premier animal de compagnie ?',
  ville: 'La ville où tu as grandi ?',
  spot: 'Le premier spot où tu as surfé ?',
  ecole: 'Le nom de ton école primaire ?',
  ami: "Le prénom de ton meilleur ami d'enfance ?",
};

// Mots de passe et réponses secrètes : scrypt (lent exprès) + sel aléatoire, jamais stockés en clair
async function hashSecret(s) {
  const salt = crypto.randomBytes(16);
  const h = await scrypt(String(s), salt, 64);
  return `scrypt$${salt.toString('base64')}$${h.toString('base64')}`;
}
async function verifySecret(s, stored) {
  const [, salt, hash] = String(stored || '').split('$');
  if (!salt || !hash) return false;
  const h = await scrypt(String(s), Buffer.from(salt, 'base64'), 64);
  const ref = Buffer.from(hash, 'base64');
  return ref.length === h.length && crypto.timingSafeEqual(h, ref);
}
// Pour un email inconnu on vérifie quand même un hash : même temps de réponse, on ne devine pas qui a un compte
const DUMMY_HASH = hashSecret('dummy');
// Identifiant d URL : chiffres uniquement ("1 OR 1=1" ne vaut pas 1)
const toId = (s) => (/^[0-9]{1,10}$/.test(String(s)) ? Number(s) : 0);
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
// « Médor », « medor », « MÉDOR  » : même réponse
const normAnswer = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const normEmail = (s) => String(s || '').trim().toLowerCase();
const validPassword = (p) => typeof p === 'string' && p.length >= 8 && p.length <= 128;

function validateRegister(b) {
  const email = normEmail(b.email);
  const pseudo = String(b.pseudo || '').trim();
  const answer = normAnswer(b.answer);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 190) return { error: 'Email invalide' };
  if (pseudo.length < 2 || pseudo.length > 40) return { error: 'Pseudo : 2 à 40 caractères' };
  if (!validPassword(b.password)) return { error: 'Mot de passe : 8 caractères minimum' };
  if (!Object.hasOwn(QUESTIONS, b.question)) return { error: 'Choisis une question secrète' };
  if (answer.length < 2 || answer.length > 100) return { error: 'Réponse secrète trop courte' };
  return { email, pseudo, password: b.password, question: b.question, answer };
}

// shortcut: compteur en mémoire d'un seul processus ; passer par la base ou Redis si plusieurs instances
function limiter(max, windowMs) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    if (hits.size > 10000) for (const [k, h] of hits) if (h.reset < now) hits.delete(k);
    const h = hits.get(req.ip);
    if (!h || h.reset < now) hits.set(req.ip, { n: 1, reset: now + windowMs });
    else if (++h.n > max) return res.status(429).json({ error: 'Trop de tentatives, réessaie dans quelques minutes' });
    next();
  };
}

// Listes fermées : ce que l'API accepte (cf. fiche papier Surfrider)
const PRODUCTS = ['creme_solaire', 'parfum_deodorant', 'creme_hydratante', 'maquillage', 'essence', 'cigarette', 'engrais_pesticides', 'peintures', 'autre'];
const POLLUTION = ['dechets', 'mousse', 'odeur', 'eau_trouble', 'hydrocarbures', 'algues', 'rejet_egout'];
const HEALTH = ['otite', 'gastro', 'irritation_peau', 'conjonctivite', 'autre'];
const COUNTS = ['swimmers', 'nautical', 'boats_fishing', 'boats_leisure', 'boats_sail'];

const SPOTS = [
  ['La Côte des Basques', 'Biarritz', 43.4787, -1.5686],
  ['Grande Plage', 'Biarritz', 43.4847, -1.5586],
  ['La Gravière', 'Hossegor', 43.6667, -1.4436],
  ['Les Cavaliers', 'Anglet', 43.5196, -1.5277],
  ['Plage Centrale', 'Lacanau', 45.0006, -1.2033],
  ['La Torche', 'Plomeur', 47.8381, -4.3497],
  ['Les Estagnots', 'Seignosse', 43.7106, -1.4344],
];

function pickList(value, allowed) {
  const arr = Array.isArray(value) ? value : [];
  return arr.filter((v) => allowed.includes(v)).join(',');
}

const toSqlDate = (s) => String(s).replace('T', ' ').slice(0, 16);

// Renvoie { error } ou { row } prêt pour l'INSERT
function validateSession(b) {
  const waterman = String(b.waterman || '').trim().slice(0, 80);
  if (!waterman) return { error: 'Nom du waterman requis' };
  const spot_id = parseInt(b.spot_id, 10);
  if (!spot_id) return { error: 'Spot requis' };
  const start = new Date(b.started_at);
  const end = new Date(b.ended_at);
  if (isNaN(start) || isNaN(end)) return { error: 'Dates invalides' };
  if (end <= start) return { error: 'La fin doit être après le début' };
  if (end - start > 12 * 3600e3) return { error: 'Session de plus de 12h ?' };
  const row = {
    waterman, spot_id,
    started_at: toSqlDate(b.started_at),
    ended_at: toSqlDate(b.ended_at),
    products: pickList(b.products, PRODUCTS),
    pollution: pickList(b.pollution, POLLUTION),
    notes: String(b.notes || '').slice(0, 1000),
  };
  // null = « pas renseigné », à ne pas confondre avec 0 personne vue
  for (const k of COUNTS) row[k] = b[k] == null || b[k] === '' ? null : Math.max(0, Math.min(10000, parseInt(b[k], 10) || 0));
  for (const k of ['wave_height', 'wind_speed', 'water_temp']) {
    const n = parseFloat(b[k]);
    row[k] = Number.isFinite(n) ? n : null;
  }
  return { row };
}

// Pollutions qui déclenchent directement une alerte rouge
const SEVERE = ['hydrocarbures', 'rejet_egout'];

// signals : [{ spot_id, kind, at, source: 'pollution' | 'health' }] des dernières 48-72 h
function computeAlerts(signals) {
  const bySpot = {};
  for (const s of signals) {
    const a = (bySpot[s.spot_id] ??= { spot_id: s.spot_id, pollution: {}, health: 0, last: s.at });
    if (s.source === 'health') a.health++;
    else a.pollution[s.kind] = (a.pollution[s.kind] || 0) + 1;
    if (s.at > a.last) a.last = s.at;
  }
  // Un seul surfeur malade peut être un hasard : on alerte à partir de deux
  return Object.values(bySpot)
    .filter((a) => a.health >= 2 || Object.keys(a.pollution).length)
    .map((a) => ({ ...a, level: a.health >= 2 || SEVERE.some((k) => a.pollution[k]) ? 'danger' : 'warning' }))
    .sort((x, y) => (x.level === y.level ? (y.last > x.last ? 1 : -1) : x.level === 'danger' ? -1 : 1));
}

const csvEsc = (v) => (v == null ? '' : `"${String(v).replace(/"/g, '""')}"`);
const csvRow = (cols, r) => cols.map((c) => csvEsc(r[c])).join(';');
function toCsv(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  return [cols.join(';'), ...rows.map((r) => csvRow(cols, r))].join('\n');
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS spots (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL, city VARCHAR(100) NOT NULL,
    lat DOUBLE NOT NULL, lon DOUBLE NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    waterman VARCHAR(80) NOT NULL,
    spot_id INT NOT NULL,
    started_at DATETIME NOT NULL, ended_at DATETIME NOT NULL,
    swimmers INT NULL, nautical INT NULL,
    boats_fishing INT NULL, boats_leisure INT NULL, boats_sail INT NULL,
    products VARCHAR(255) DEFAULT '', pollution VARCHAR(255) DEFAULT '', health VARCHAR(255) DEFAULT '',
    wave_height FLOAT NULL, wind_speed FLOAT NULL, water_temp FLOAT NULL,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (spot_id) REFERENCES spots(id),
    INDEX (waterman))`,
  `CREATE TABLE IF NOT EXISTS alerts (
    id INT AUTO_INCREMENT PRIMARY KEY,
    spot_id INT NOT NULL,
    waterman VARCHAR(80),
    kind VARCHAR(40) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (spot_id) REFERENCES spots(id),
    INDEX (created_at))`,
  `CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(190) NOT NULL UNIQUE,
    pseudo VARCHAR(40) NOT NULL,
    pass_hash VARCHAR(255) NOT NULL,
    question VARCHAR(20) NOT NULL,
    answer_hash VARCHAR(255) NOT NULL,
    failed INT NOT NULL DEFAULT 0,
    locked_until DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`,
  // On ne stocke que l'empreinte du jeton : une fuite de la base ne permet pas d'usurper une connexion
  `CREATE TABLE IF NOT EXISTS auth_tokens (
    token_hash CHAR(64) PRIMARY KEY,
    user_id INT NOT NULL,
    expires_at DATETIME NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`,
];

async function initDb(db) {
  for (const q of SCHEMA) await db.query(q);
  // Rattache sessions et alertes à un compte (ALTER pour les bases déjà créées ; 1060 = colonne déjà là)
  for (const t of ['sessions', 'alerts']) {
    try { await db.query(`ALTER TABLE ${t} ADD COLUMN user_id INT NULL, ADD INDEX (user_id)`); } catch (e) { if (e.errno !== 1060) throw e; }
  }
  try { await db.query('ALTER TABLE users ADD COLUMN is_admin TINYINT(1) NOT NULL DEFAULT 0'); } catch (e) { if (e.errno !== 1060) throw e; }
  await seedAdmin(db);
  const [[{ n }]] = await db.query('SELECT COUNT(*) n FROM spots');
  if (!n) await db.query('INSERT INTO spots (name, city, lat, lon) VALUES ?', [SPOTS]);
}

// Compte admin créé au démarrage (haché comme les autres, jamais en clair en base).
// Changer ADMIN_PASSWORD puis redémarrer remplace son mot de passe.
async function seedAdmin(db) {
  const email = normEmail(process.env.ADMIN_EMAIL || 'admin@admin.com');
  const password = process.env.ADMIN_PASSWORD || 'Admin123*';
  const [[admin]] = await db.query('SELECT id, pass_hash FROM users WHERE email = ?', [email]);
  if (!admin) {
    // Réponse secrète aléatoire, impossible à deviner : son mot de passe ne se réinitialise que via ADMIN_PASSWORD
    await db.query('INSERT INTO users (email, pseudo, pass_hash, question, answer_hash, is_admin) VALUES (?, ?, ?, ?, ?, 1)',
      [email, 'Admin', await hashSecret(password), 'animal', await hashSecret(crypto.randomBytes(32).toString('hex'))]);
  } else if (!(await verifySecret(password, admin.pass_hash))) {
    await db.query('UPDATE users SET pass_hash = ?, is_admin = 1 WHERE id = ?', [await hashSecret(password), admin.id]);
    await db.query('DELETE FROM auth_tokens WHERE user_id = ?', [admin.id]);
  }
}

function buildApp(db) {
  const app = express();
  app.disable('x-powered-by');
  // Derrière le proxy HTTPS d'alwaysdata : vraie IP (limiteur) et req.secure (cookie Secure)
  if (process.env.TRUST_PROXY) app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.set({
      // Seuls nos scripts s'exécutent : une injection HTML ne peut pas lancer de JS
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
        "connect-src 'self' https://marine-api.open-meteo.com https://api.open-meteo.com; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'same-origin',
      'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
    });
    if (req.secure) res.set('Strict-Transport-Security', 'max-age=31536000');
    next();
  });
  app.use(express.json({ limit: '20kb' }));

  // Anti-CSRF : écriture seulement en JSON et depuis notre propre site
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET') return next();
    if (!req.is('application/json')) return res.status(415).json({ error: 'JSON attendu' });
    const origin = req.headers.origin;
    let sameHost = true;
    try { if (origin) sameHost = new URL(origin).host === req.headers.host; } catch { sameHost = false; }
    if (!sameHost) return res.status(403).json({ error: 'Origine refusée' });
    next();
  });

  const readToken = (req) => (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith('sid='))?.slice(4);
  app.use('/api', async (req, res, next) => {
    const t = readToken(req);
    if (t) {
      const [[u]] = await db.query(
        `SELECT u.id, u.email, u.pseudo, u.is_admin FROM auth_tokens a JOIN users u ON u.id = a.user_id
         WHERE a.token_hash = ? AND a.expires_at > NOW()`, [sha256(t)]);
      req.user = u;
    }
    next();
  });
  const requireUser = (req, res, next) =>
    (req.user ? next() : res.status(401).json({ error: 'Crée un compte ou connecte-toi pour enregistrer tes données' }));

  async function startSession(req, res, userId) {
    const t = crypto.randomBytes(32).toString('base64url');
    await db.query('DELETE FROM auth_tokens WHERE expires_at < NOW()');
    await db.query('INSERT INTO auth_tokens (token_hash, user_id, expires_at) VALUES (?, ?, NOW() + INTERVAL 30 DAY)', [sha256(t), userId]);
    // HttpOnly : illisible en JS ; SameSite : pas envoyé par les autres sites
    res.cookie('sid', t, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 30 * 864e5, path: '/' });
  }
  const publicUser = (u) => ({ id: u.id, email: u.email, pseudo: u.pseudo, isAdmin: !!u.is_admin });

  // Le rôle est relu en base à chaque requête (via le jeton), jamais pris dans ce qu'envoie le client
  const requireAdmin = (req, res, next) =>
    (req.user?.is_admin ? next() : res.status(req.user ? 403 : 401).json({ error: 'Réservé à l\'admin' }));

  app.get('/api/meta', (req, res) => res.json({ PRODUCTS, POLLUTION, HEALTH, QUESTIONS }));

  /* ---------- Comptes ---------- */
  const authLimit = limiter(20, 15 * 60e3);

  app.get('/api/me', (req, res) => res.json({ user: req.user ? publicUser(req.user) : null }));

  app.post('/api/register', authLimit, async (req, res) => {
    const v = validateRegister(req.body || {});
    if (v.error) return res.status(400).json(v);
    try {
      const [r] = await db.query(
        'INSERT INTO users (email, pseudo, pass_hash, question, answer_hash) VALUES (?, ?, ?, ?, ?)',
        [v.email, v.pseudo, await hashSecret(v.password), v.question, await hashSecret(v.answer)]);
      await startSession(req, res, r.insertId);
      res.status(201).json({ user: publicUser({ id: r.insertId, ...v }) });
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Un compte existe déjà avec cet email' });
      throw e;
    }
  });

  app.post('/api/login', authLimit, async (req, res) => {
    const [[u]] = await db.query('SELECT id, email, pseudo, is_admin, pass_hash FROM users WHERE email = ?', [normEmail(req.body?.email)]);
    const ok = await verifySecret(String(req.body?.password || ''), u ? u.pass_hash : await DUMMY_HASH);
    if (!u || !ok) return res.status(401).json({ error: 'Email ou mot de passe incorrect' });
    await startSession(req, res, u.id);
    res.json({ user: publicUser(u) });
  });

  app.post('/api/logout', async (req, res) => {
    const t = readToken(req);
    if (t) await db.query('DELETE FROM auth_tokens WHERE token_hash = ?', [sha256(t)]);
    res.clearCookie('sid', { path: '/' }).status(204).end();
  });

  // Mot de passe oublié, étape 1 : la question secrète du compte
  app.post('/api/forgot', authLimit, async (req, res) => {
    const email = normEmail(req.body?.email);
    const [[u]] = await db.query('SELECT question FROM users WHERE email = ?', [email]);
    // Email inconnu : fausse question, toujours la même pour cet email, pour ne pas révéler qui a un compte
    const keys = Object.keys(QUESTIONS);
    const q = u ? u.question : keys[parseInt(sha256(email).slice(0, 8), 16) % keys.length];
    res.json({ question: QUESTIONS[q] });
  });

  // Étape 2 : bonne réponse → nouveau mot de passe. 5 erreurs = 30 min de blocage (les réponses se devinent vite)
  app.post('/api/reset', authLimit, async (req, res) => {
    const b = req.body || {};
    if (!validPassword(b.password)) return res.status(400).json({ error: 'Nouveau mot de passe : 8 caractères minimum' });
    const [[u]] = await db.query(
      'SELECT id, email, pseudo, answer_hash, locked_until > NOW() locked FROM users WHERE email = ?', [normEmail(b.email)]);
    if (u?.locked) return res.status(429).json({ error: 'Trop de mauvaises réponses : réessaie dans 30 minutes' });
    const ok = await verifySecret(normAnswer(b.answer), u ? u.answer_hash : await DUMMY_HASH);
    if (!u || !ok) {
      // MySQL applique les SET de gauche à droite : failed est déjà incrémenté dans le IF
      if (u) await db.query('UPDATE users SET failed = failed + 1, locked_until = IF(failed >= 5, NOW() + INTERVAL 30 MINUTE, locked_until) WHERE id = ?', [u.id]);
      return res.status(400).json({ error: 'Réponse incorrecte' });
    }
    await db.query('UPDATE users SET pass_hash = ?, failed = 0, locked_until = NULL WHERE id = ?', [await hashSecret(b.password), u.id]);
    // Déconnecte tous les appareils (si quelqu'un d'autre était connecté)
    await db.query('DELETE FROM auth_tokens WHERE user_id = ?', [u.id]);
    await startSession(req, res, u.id);
    res.json({ user: publicUser(u) });
  });

  app.get('/api/spots', async (req, res) => {
    const [rows] = await db.query('SELECT * FROM spots ORDER BY city, name');
    res.json(rows);
  });

  // Un surfeur loin de tout spot connu peut créer le sien
  app.post('/api/spots', requireUser, async (req, res) => {
    const b = req.body || {};
    const name = String(b.name || '').trim().slice(0, 100);
    const city = String(b.city || '').trim().slice(0, 100);
    const lat = parseFloat(b.lat), lon = parseFloat(b.lon);
    if (name.length < 2 || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return res.status(400).json({ error: 'Nom ou position invalide' });
    // À ~500 m d'un spot existant : c'est le même, on ne crée pas de doublon
    const [[near]] = await db.query('SELECT * FROM spots WHERE ABS(lat - ?) < 0.005 AND ABS(lon - ?) < 0.005 LIMIT 1', [lat, lon]);
    if (near) return res.json(near);
    const [r] = await db.query('INSERT INTO spots SET ?', [{ name, city, lat, lon }]);
    res.status(201).json({ id: r.insertId, name, city, lat, lon });
  });

  // Signalement immédiat, sans session (on passe devant la plage et on voit un rejet)
  app.post('/api/alerts', requireUser, async (req, res) => {
    const b = req.body || {};
    const kinds = pickList(b.kinds, POLLUTION);
    const spot_id = parseInt(b.spot_id, 10);
    if (!kinds || !spot_id) return res.status(400).json({ error: 'Spot et type de pollution requis' });
    await db.query('INSERT INTO alerts (spot_id, waterman, user_id, kind) VALUES ?',
      [kinds.split(',').map((k) => [spot_id, req.user.pseudo, req.user.id, k])]);
    res.status(201).end();
  });

  // shortcut: NOW() et les heures saisies doivent être dans le même fuseau (TZ de la base), à revoir si l'app sort de France
  async function currentAlerts() {
    const [rows] = await db.query(
      `SELECT spot_id, kind, created_at at, 'pollution' source FROM alerts WHERE created_at > NOW() - INTERVAL 48 HOUR
       UNION ALL SELECT spot_id, pollution, ended_at, 'session' FROM sessions WHERE pollution <> '' AND ended_at > NOW() - INTERVAL 48 HOUR
       UNION ALL SELECT spot_id, health, started_at, 'health' FROM sessions WHERE health <> '' AND started_at > NOW() - INTERVAL 72 HOUR`);
    const signals = rows.flatMap((r) => (r.source === 'session'
      ? r.kind.split(',').map((kind) => ({ ...r, kind, source: 'pollution' })) : [r]));
    const [spots] = await db.query('SELECT id, name, city FROM spots');
    const byId = Object.fromEntries(spots.map((s) => [s.id, s]));
    return computeAlerts(signals).map((a) => ({ ...a, spot: byId[a.spot_id]?.name, city: byId[a.spot_id]?.city }));
  }
  app.get('/api/alerts', async (req, res) => res.json(await currentAlerts()));

  /* ---------- Info ou intox ? (Vigie, séparé du copilote) ---------- */
  // La clé Groq reste sur le serveur ; le navigateur n'envoie que le texte
  const checkLimit = limiter(30, 15 * 60e3);
  const checkCache = new Map(); // même texte = même réponse, sans rappeler l'IA (sobriété)
  app.post('/api/check', checkLimit, async (req, res) => {
    const text = String(req.body?.text || '').trim();
    if (text.length < 10) return res.status(400).json({ error: "Colle un texte d'au moins quelques mots" });
    if (text.length > fiab.MAX_TEXT) return res.status(400).json({ error: `Texte trop long (${fiab.MAX_TEXT} caractères max)` });
    const useAi = req.body?.ai !== false && fiab.aiEnabled();
    const key = `${useAi}:${sha256(text)}`;
    const hit = checkCache.get(key);
    if (hit && Date.now() - hit.at < 10 * 60e3) return res.json(hit.out); // 10 min : les alertes du terrain changent
    const clues = fiab.analyzeRules(text);
    const [spots] = await db.query('SELECT id, name, city FROM spots');
    const cross = fiab.crossCheck(text, spots, await currentAlerts());
    if (cross.clue) clues.push(cross.clue);
    const stats = fiab.analyzeStats(text);
    const ai = useAi ? await fiab.askAi(text, clues) : null;
    const out = { ...fiab.combine(text, clues, stats, ai, cross.note ? [cross.note] : []),
      mode: ai ? 'ia' : useAi ? 'degrade' : 'local', modele: ai ? fiab.MODEL : null };
    // On ne met en cache que les réponses complètes : une panne IA ne doit pas rester figée
    if (ai || !useAi) { if (checkCache.size > 200) checkCache.clear(); checkCache.set(key, { at: Date.now(), out }); }
    res.json(out);
  });
  /* ---------- Copilote (bulle de discussion) ---------- */
  // Le navigateur n'envoie que la question et l'id du spot affiché ; la clé Groq reste ici
  const copilotLimit = limiter(30, 15 * 60e3);
  app.post('/api/copilot', copilotLimit, async (req, res) => {
    const q = String(req.body?.question || '').trim();
    if (q.length < 2) return res.status(400).json({ error: 'Pose ta question' });
    if (q.length > chat.MAX_Q) return res.status(400).json({ error: `Question trop longue (${chat.MAX_Q} caractères max)` });
    const id = toId(req.body?.spot_id);
    const [[spot]] = await db.query('SELECT name, city FROM spots WHERE id = ?', [id]);
    const alert = spot ? (await currentAlerts()).find((a) => a.spot_id === id) : null;
    res.json(await chat.answer(q, spot, alert));
  });

  app.get('/api/check/status', (req, res) => res.json({ ai: fiab.aiEnabled(), model: fiab.aiEnabled() ? fiab.MODEL : null, local: fiab.LOCAL_EVAL }));

  app.post('/api/sessions', requireUser, async (req, res) => {
    // Le pseudo vient du compte, pas du client ; row ne contient que des champs validés un par un
    const { error, row } = validateSession({ ...req.body, waterman: req.user.pseudo });
    if (error) return res.status(400).json({ error });
    const [r] = await db.query('INSERT INTO sessions SET ?', [{ ...row, user_id: req.user.id }]);
    res.status(201).json({ id: r.insertId });
  });

  // Uniquement SES sessions (avant : n'importe qui lisait le carnet d'un autre en devinant son pseudo)
  app.get('/api/sessions', requireUser, async (req, res) => {
    const [rows] = await db.query(
      `SELECT s.*, p.name spot, p.city, TIMESTAMPDIFF(MINUTE, started_at, ended_at) minutes
       FROM sessions s JOIN spots p ON p.id = s.spot_id
       WHERE s.user_id = ? ORDER BY started_at DESC LIMIT 200`, [req.user.id]);
    res.json(rows);
  });

  // Les symptômes arrivent souvent après la session : on les ajoute ensuite
  app.patch('/api/sessions/:id/health', requireUser, async (req, res) => {
    const [r] = await db.query('UPDATE sessions SET health = ? WHERE id = ? AND user_id = ?',
      [pickList(req.body.health, HEALTH), toId(req.params.id), req.user.id]);
    res.status(r.affectedRows ? 204 : 404).end();
  });

  // Statistiques agrégées, anonymes : publiques (utiles au plaidoyer)
  app.get('/api/stats', async (req, res) => {
    const [bySpot] = await db.query(
      `SELECT p.name spot, p.city, COUNT(s.id) sessions, COUNT(DISTINCT s.user_id) watermen,
              COALESCE(SUM(TIMESTAMPDIFF(MINUTE, started_at, ended_at)), 0) minutes,
              SUM(s.pollution <> '') with_pollution, SUM(s.health <> '') with_health
       FROM spots p LEFT JOIN sessions s ON s.spot_id = p.id
       GROUP BY p.id ORDER BY sessions DESC`);
    const [byMonth] = await db.query(
      `SELECT DATE_FORMAT(started_at, '%Y-%m') month, COUNT(*) sessions,
              SUM(TIMESTAMPDIFF(MINUTE, started_at, ended_at)) minutes
       FROM sessions GROUP BY month ORDER BY month`);
    // Comptage fait par la base (une seule ligne renvoyée) au lieu de charger toutes les sessions en mémoire
    const fields = [['pollution', POLLUTION], ['health', HEALTH], ['products', PRODUCTS]];
    const sums = fields.flatMap(([f, list]) => list.map(() => `COALESCE(SUM(FIND_IN_SET(?, ${f}) > 0), 0)`));
    const [[counts]] = await db.query({ sql: `SELECT ${sums.join(', ')} FROM sessions`, rowsAsArray: true }, fields.flatMap(([, l]) => l));
    let i = 0;
    const tally = (list) => Object.fromEntries(list.map((k) => [k, Number(counts[i++])]));
    res.json({ bySpot, byMonth, ...Object.fromEntries(fields.map(([f, list]) => [f, tally(list)])) });
  });

  /* ---------- Admin ---------- */
  app.get('/api/admin/users', requireAdmin, async (req, res) => {
    const [rows] = await db.query(
      `SELECT u.id, u.email, u.pseudo, u.is_admin, DATE(u.created_at) created, COUNT(s.id) sessions
       FROM users u LEFT JOIN sessions s ON s.user_id = u.id GROUP BY u.id ORDER BY u.created_at DESC`);
    res.json(rows);
  });

  // Export de toutes les données d'un utilisateur (droit d'accès RGPD), sans les empreintes secrètes
  app.get('/api/admin/users/:id/export', requireAdmin, async (req, res) => {
    const id = toId(req.params.id);
    const [[user]] = await db.query('SELECT id, email, pseudo, created_at FROM users WHERE id = ?', [id]);
    if (!user) return res.status(404).json({ error: 'Compte introuvable' });
    const [sessions] = await db.query(
      `SELECT s.id, p.name spot, p.city, started_at, ended_at, swimmers, nautical, boats_fishing, boats_leisure, boats_sail,
              products, pollution, health, wave_height, wind_speed, water_temp, notes, s.created_at
       FROM sessions s JOIN spots p ON p.id = s.spot_id WHERE s.user_id = ? ORDER BY started_at`, [id]);
    const [alerts] = await db.query(
      'SELECT p.name spot, a.kind, a.created_at FROM alerts a JOIN spots p ON p.id = a.spot_id WHERE a.user_id = ? ORDER BY a.created_at', [id]);
    res.attachment(`donnees_compte_${id}.json`).json({ exporte_le: new Date().toISOString(), compte: user, sessions, alertes: alerts });
  });

  // Suppression d'un compte et de toutes ses données (droit à l'effacement RGPD), en une transaction
  app.delete('/api/admin/users/:id', requireAdmin, async (req, res) => {
    const id = toId(req.params.id);
    const [[u]] = await db.query('SELECT is_admin FROM users WHERE id = ?', [id]);
    if (!u) return res.status(404).json({ error: 'Compte introuvable' });
    if (u.is_admin) return res.status(400).json({ error: 'Un compte admin ne peut pas être supprimé' });
    const c = await db.getConnection();
    try {
      await c.beginTransaction();
      await c.query('DELETE FROM sessions WHERE user_id = ?', [id]);
      await c.query('DELETE FROM alerts WHERE user_id = ?', [id]);
      await c.query('DELETE FROM users WHERE id = ?', [id]); // ses connexions partent en cascade
      await c.commit();
    } catch (e) {
      await c.rollback();
      throw e;
    } finally {
      c.release();
    }
    res.status(204).end();
  });

  // Envoyé ligne par ligne (flux) : la mémoire reste la même avec 100 ou 1 million de sessions
  app.get('/api/export.csv', requireAdmin, async (req, res) => {
    const rows = db.pool.query(
      `SELECT s.id, p.city ville, p.name spot, s.waterman, DATE(started_at) date,
              TIME(started_at) debut, TIME(ended_at) fin,
              TIMESTAMPDIFF(MINUTE, started_at, ended_at) duree_min,
              swimmers baigneurs, nautical pratiquants, boats_fishing bateaux_peche,
              boats_leisure bateaux_loisir, boats_sail bateaux_voile,
              products produits, pollution, health sante,
              wave_height houle_m, wind_speed vent_kmh, water_temp temp_eau, notes
       FROM sessions s JOIN spots p ON p.id = s.spot_id ORDER BY started_at`).stream();
    res.type('text/csv').attachment('sessions_surfrider.csv');
    res.write('\ufeff'); // BOM : Excel lit l'UTF-8
    let cols;
    for await (const r of rows) {
      if (!cols) res.write((cols = Object.keys(r)).join(';'));
      // Le client lit moins vite que la base : on attend qu'il vide son tampon (pas d'accumulation en mémoire)
      if (!res.write('\n' + csvRow(cols, r))) await once(res, 'drain');
    }
    res.end();
  });

  app.use(express.static(__dirname + '/public'));

  app.use((err, req, res, next) => {
    console.error(err);
    if (res.headersSent) return res.destroy(); // erreur au milieu d'un flux (export CSV)
    res.status(500).json({ error: 'Erreur serveur' });
  });
  return app;
}

async function start() {
  const db = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    port: +process.env.DB_PORT || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    dateStrings: true,
    // Peu de connexions ouvertes (chacune coûte de la mémoire côté Node et côté MariaDB), fermées si inutilisées
    connectionLimit: 5,
    maxIdle: 1,
    idleTimeout: 60e3,
  });
  await initDb(db);
  // alwaysdata fournit IP et PORT dans l'environnement
  const port = process.env.PORT || 3000;
  buildApp(db).listen(port, process.env.IP || '0.0.0.0', () => console.log(`Écoute sur :${port}`));
}

if (require.main === module) start().catch((e) => { console.error(e); process.exit(1); });

module.exports = { buildApp, validateSession, toCsv, computeAlerts, hashSecret, verifySecret, normAnswer, validateRegister };

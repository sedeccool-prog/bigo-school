/* ============================================================
   BIGO SCHOOL — SITE WEB DES ÉCOLES (API)
   Fonctions : inscription d'une école, connexion, et gestion
   complète (classes/matières, élèves, professeurs, notes,
   bulletins, statistiques). Les données vivent dans Supabase,
   tableaux "web_*". Utilisé par server.js (route /web/api/*).
   ============================================================ */
const crypto = require('crypto');

const SUPABASE_URL = String(process.env.SUPABASE_URL || '');
const SUPABASE_KEY = String(process.env.SUPABASE_SERVICE_KEY || '');

function scrypt(pw, salt) {
  return crypto.scryptSync(String(pw), salt, 64).toString('hex');
}
function sameHash(a, b) {
  try {
    const ba = Buffer.from(a, 'hex');
    const bb = Buffer.from(b, 'hex');
    return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
  } catch { return false; }
}
function json(res, code, obj) {
  const s = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Content-Length': Buffer.byteLength(s)
  });
  res.end(s);
}
function key(prefix) { return prefix + crypto.randomBytes(6).toString('hex'); }
function clean(s) { return String(s == null ? '' : s).trim(); }
function normalizeName(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, ' ').trim();
}

/* ---------- Abonnement (règle du 17) ---------- */
function todayISO() {
  const d = new Date();
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
}
/* 17 du mois suivant la date donnée (inscription le 3 mars -> échéance 17 avril) */
function next17Str(date) {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth();
  const nm = (m + 1) % 12;
  const ny = m === 11 ? y + 1 : y;
  return ny + '-' + String(nm + 1).padStart(2, '0') + '-17';
}
function subExpired(paidUntil) {
  if (!paidUntil) return false;
  return String(paidUntil) < todayISO();
}
function addMonths(anchor, n) {
  let d = new Date(String(anchor) + 'T00:00:00Z');
  if (isNaN(d)) d = new Date();
  for (let i = 0; i < n; i++) d = new Date(next17Str(d) + 'T00:00:00Z');
  return d.toISOString().slice(0, 10);
}

async function supa(pathName, opts = {}) {
  if (!(SUPABASE_URL && SUPABASE_KEY)) throw new Error('Supabase non configuré');
  const res = await fetch(SUPABASE_URL + '/rest/v1' + pathName, {
    method: opts.method || 'GET',
    headers: {
      'apikey': SUPABASE_KEY,
      'Authorization': 'Bearer ' + SUPABASE_KEY,
      'Content-Type': 'application/json',
      'Prefer': opts.prefer || 'return=minimal'
    },
    body: opts.body
  });
  const text = await res.text();
  let out = null;
  try { out = text ? JSON.parse(text) : null; } catch {}
  if (!res.ok) throw new Error('Supabase ' + res.status + ' ' + text);
  return out;
}

/* ---------- Sessions (mémoire, 12 h) ---------- */
const sessions = new Map();
const SESSION_MS = 12 * 3600 * 1000;

function createSession(school_key, blocked) {
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, { school_key, blocked: !!blocked, exp: Date.now() + SESSION_MS });
  return token;
}
/* Renvoie { sk, blocked } ou null */
function auth(body) {
  const t = String(body.token || '');
  const s = sessions.get(t);
  if (!s) return null;
  if (Date.now() > s.exp) { sessions.delete(t); return null; }
  return { sk: s.school_key, blocked: s.blocked };
}
/* Garde : école authentifiée et non bloquée (utilisée par les données) */
function guard(body, res) {
  const au = auth(body);
  if (!au) { authFail(res); return null; }
  if (au.blocked) { blockedFail(res); return null; }
  return au.sk;
}
/* Garde ouverte : permet à une école expirée de voir l'abonnement et déclarer son paiement */
function openGuard(body, res) {
  const au = auth(body);
  if (!au) { authFail(res); return null; }
  return { sk: au.sk, blocked: au.blocked };
}
function blockedFail(res) {
  json(res, 200, { ok: false, expired: true, error: 'Votre abonnement est expiré. Payez pour continuer à utiliser Bigo School.' });
}

/* ---------- Sessions du Créateur ---------- */
const creatorSessions = new Map();
const CREATOR_PASSWORD = String(process.env.CREATOR_PASSWORD || '1979Mpiba');

function createCreatorToken() {
  const token = crypto.randomBytes(24).toString('hex');
  creatorSessions.set(token, { exp: Date.now() + SESSION_MS });
  return token;
}
function creatorLogin(password) {
  if (String(password || '') !== CREATOR_PASSWORD) return null;
  return createCreatorToken();
}
function authCreator(body) {
  const t = String(body.token || '');
  const s = creatorSessions.get(t);
  if (!s) return false;
  if (Date.now() > s.exp) { creatorSessions.delete(t); return false; }
  return true;
}

/* ---------- Réglages de l'abonnement ---------- */
async function getSettings() {
  try {
    const rows = await supa('/web_settings?select=*&id=eq.1&limit=1');
    if (rows && rows[0]) return rows[0];
  } catch {}
  return { id: 1, amount_monthly: 25000, phone: '061916889', operators: 'MTN Money, Airtel Money' };
}
async function saveSettings(fields) {
  const body = {};
  if (fields.amount_monthly !== undefined) body.amount_monthly = parseInt(fields.amount_monthly, 10) || 0;
  if (fields.phone !== undefined) body.phone = clean(fields.phone);
  if (fields.operators !== undefined) body.operators = clean(fields.operators);
  if (!Object.keys(body).length) return false;
  await supa('/web_settings?', { method: 'POST', prefer: 'resolution=merge-duplicates', body: JSON.stringify([{ id: 1, ...body, updated_at: new Date().toISOString() }]) });
  return true;
}

/* ---------- Accès Supabase ---------- */
const acc = (sk) => 'school_key=eq.' + encodeURIComponent(sk);
const accKey = (sk) => 'key=eq.' + encodeURIComponent(sk);

async function getAccount(sk) {
  const rows = await supa('/web_accounts?select=*&' + acc(sk) + '&limit=1');
  return rows && rows[0] ? rows[0] : null;
}
async function getSchoolsRow(sk) {
  const rows = await supa('/schools?select=active,paid_until&' + accKey(sk) + '&limit=1');
  return rows && rows[0] ? rows[0] : null;
}
async function listClasses(sk) {
  return supa('/web_classes?select=*&' + acc(sk) + '&order=name.asc') || [];
}
async function listStudents(sk) {
  return supa('/web_students?select=*&' + acc(sk) + '&order=last_name.asc') || [];
}
async function listTeachers(sk) {
  return supa('/web_teachers?select=*&' + acc(sk) + '&order=last_name.asc') || [];
}
async function getGrades(sk, class_key, term) {
  const rows = await supa('/web_grades?select=data&' + acc(sk) + '&class_key=eq.' + encodeURIComponent(class_key) + '&term=eq.' + term + '&limit=1');
  return rows && rows[0] ? (rows[0].data || []) : [];
}
const eq2 = (sk, k2) => acc(sk) + '&class_key=eq.' + encodeURIComponent(k2);

/* ---------- Routes ---------- */
async function handle(req, res, route, body) {
  try {
    switch (route) {
      case 'register': return await doRegister(res, body);
      case 'login': return await doLogin(res, body);
      case 'logout': return json(res, 200, { ok: true });
      case 'settings': {
        const sk = guard(body, res); if (!sk) return;
        const a = await getAccount(sk);
        if (!a) return json(res, 200, { ok: false, error: 'Compte introuvable.' });
        const { salt, hash, ...pub } = a;
        return json(res, 200, { ok: true, account: pub });
      }
      case 'settings/save': {
        const sk = guard(body, res); if (!sk) return;
        const fields = {};
        ['school_name', 'director_name', 'phone', 'city', 'address', 'motto', 'country', 'academic_year'].forEach((k) => {
          if (body[k] !== undefined) fields[k] = clean(body[k]);
        });
        await supa('/web_accounts?' + acc(sk), { method: 'PATCH', body: JSON.stringify(fields) });
        if (fields.school_name || fields.city) {
          const patch = {};
          if (fields.school_name) patch.school_name = fields.school_name;
          if (fields.city) patch.city = fields.city;
          await supa('/schools?' + accKey(sk), { method: 'PATCH', body: JSON.stringify(patch) }).catch(() => {});
        }
        return json(res, 200, { ok: true });
      }
      case 'password': {
        const g = openGuard(body, res); if (!g) return;
        return await doPassword(res, g.sk, body);
      }
      case 'subscription': {
        const g = openGuard(body, res); if (!g) return;
        return await doSubscription(res, g.sk);
      }
      case 'payments/submit': {
        const g = openGuard(body, res); if (!g) return;
        return await doPaymentSubmit(res, g.sk, body);
      }

      /* ----- Espace Créateur (site web + app) ----- */
      case 'creator/login': {
        const t = creatorLogin(body.password);
        if (!t) return json(res, 200, { ok: false, error: 'Mot de passe Créateur incorrect.' });
        return json(res, 200, { ok: true, token: t });
      }
      case 'creator/logout': return json(res, 200, { ok: true });
      case 'creator/schools': {
        if (!authCreator(body)) return creatorFail(res);
        return await creatorSchools(res);
      }
      case 'creator/schools/password': {
        if (!authCreator(body)) return creatorFail(res);
        return await creatorSchoolPassword(res, body);
      }
      case 'creator/schools/key': {
        if (!authCreator(body)) return creatorFail(res);
        return await creatorSchoolKey(res, body);
      }
      case 'creator/schools/extend': {
        if (!authCreator(body)) return creatorFail(res);
        return await creatorSchoolExtend(res, body);
      }
      case 'creator/payments': {
        if (!authCreator(body)) return creatorFail(res);
        return await creatorPayments(res);
      }
      case 'creator/payments/validate': {
        if (!authCreator(body)) return creatorFail(res);
        return await creatorPaymentValidate(res, body, true);
      }
      case 'creator/payments/reject': {
        if (!authCreator(body)) return creatorFail(res);
        return await creatorPaymentValidate(res, body, false);
      }
      case 'creator/settings': {
        if (!authCreator(body)) return creatorFail(res);
        return json(res, 200, { ok: true, settings: await getSettings() });
      }
      case 'creator/settings/save': {
        if (!authCreator(body)) return creatorFail(res);
        await saveSettings(body);
        return json(res, 200, { ok: true });
      }
      case 'classes': {
        const sk = guard(body, res); if (!sk) return;
        const classes = await listClasses(sk);
        const students = await listStudents(sk);
        const map = {};
        students.forEach((s) => { if (s.class_key) map[s.class_key] = (map[s.class_key] || 0) + 1; });
        return json(res, 200, { ok: true, classes: classes.map((c) => ({ ...c, count: map[c.class_key] || 0 })) });
      }
      case 'classes/add': { const sk = guard(body, res); if (!sk) return; return await doClassAdd(res, sk, body); }
      case 'classes/update': { const sk = guard(body, res); if (!sk) return; return await doClassUpdate(res, sk, body); }
      case 'classes/delete': { const sk = guard(body, res); if (!sk) return; return await doClassDelete(res, sk, body); }
      case 'students': {
        const sk = guard(body, res); if (!sk) return;
        const students = await listStudents(sk);
        const classes = await listClasses(sk);
        const cls = {};
        classes.forEach((c) => { cls[c.class_key] = c.name; });
        return json(res, 200, { ok: true, students: students.map((s) => ({ ...s, class_name: cls[s.class_key] || '' })) });
      }
      case 'students/add': { const sk = guard(body, res); if (!sk) return; return await doStudentAdd(res, sk, body); }
      case 'students/update': { const sk = guard(body, res); if (!sk) return; return await doStudentUpdate(res, sk, body); }
      case 'students/delete': { const sk = guard(body, res); if (!sk) return; return await doStudentDelete(res, sk, body); }
      case 'students/matricules': { const sk = guard(body, res); if (!sk) return; return await doMatricules(res, sk, body); }
      case 'teachers': {
        const sk = guard(body, res); if (!sk) return;
        return json(res, 200, { ok: true, teachers: await listTeachers(sk) });
      }
      case 'teachers/add': { const sk = guard(body, res); if (!sk) return; return await doTeacherAdd(res, sk, body); }
      case 'teachers/update': { const sk = guard(body, res); if (!sk) return; return await doTeacherUpdate(res, sk, body); }
      case 'teachers/delete': { const sk = guard(body, res); if (!sk) return; return await doTeacherDelete(res, sk, body); }
      case 'grades': {
        const sk = guard(body, res); if (!sk) return;
        const data = await getGrades(sk, clean(body.class_key), parseInt(body.term, 10) || 1);
        return json(res, 200, { ok: true, grades: data });
      }
      case 'grades/save': {
        const sk = guard(body, res); if (!sk) return;
        const class_key = clean(body.class_key);
        const term = parseInt(body.term, 10) || 1;
        const data = Array.isArray(body.data) ? body.data : [];
        await supa('/web_grades', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates',
          body: JSON.stringify([{ school_key: sk, class_key, term, data }])
        });
        return json(res, 200, { ok: true, saved: data.length });
      }

      /* ----- Présences ----- */
      case 'attendance/list': {
        const sk = guard(body, res); if (!sk) return;
        const rows = await supa('/web_attendance?select=*&' + acc(sk) + '&order=date.desc').catch(() => []);
        return json(res, 200, { ok: true, rows: rows || [] });
      }
      case 'attendance/save': {
        const sk = guard(body, res); if (!sk) return;
        const class_key = clean(body.class_key);
        const date = clean(body.date);
        if (!class_key || !date) return json(res, 200, { ok: false, error: 'Classe et date obligatoires.' });
        await supa('/web_attendance', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates',
          body: JSON.stringify([{ school_key: sk, class_key, date, data: Array.isArray(body.data) ? body.data : [] }])
        });
        return json(res, 200, { ok: true });
      }

      /* ----- Annonces ----- */
      case 'announcements/list': {
        const sk = guard(body, res); if (!sk) return;
        const rows = await supa('/web_announcements?select=*&' + acc(sk) + '&order=created_at.desc').catch(() => []);
        return json(res, 200, { ok: true, announcements: rows || [] });
      }
      case 'announcements/add': {
        const sk = guard(body, res); if (!sk) return;
        const title = clean(body.title);
        const txt = clean(body.body);
        if (!title || !txt) return json(res, 200, { ok: false, error: 'Titre et contenu obligatoires.' });
        await supa('/web_announcements', {
          method: 'POST',
          prefer: 'return=minimal',
          body: JSON.stringify([{ school_key: sk, title, body: txt, author: clean(body.author) }])
        });
        return json(res, 200, { ok: true, message: 'Annonce publiée.' });
      }
      case 'announcements/delete': {
        const sk = guard(body, res); if (!sk) return;
        await supa('/web_announcements?id=eq.' + encodeURIComponent(parseInt(body.id, 10) || 0) + '&' + acc(sk), { method: 'DELETE' }).catch(() => {});
        return json(res, 200, { ok: true });
      }

      /* ----- Accès (utilisateurs de l'école) ----- */
      case 'users/list': {
        const sk = guard(body, res); if (!sk) return;
        const rows = await supa('/web_users?select=school_key,id,username,role,active,created_at&' + acc(sk) + '&order=id.asc').catch(() => []);
        return json(res, 200, { ok: true, users: rows || [] });
      }
      case 'users/add': {
        const sk = guard(body, res); if (!sk) return;
        const username = clean(body.username);
        const password = String(body.password || '');
        if (!username || password.length < 4) return json(res, 200, { ok: false, error: 'Nom et mot de passe (4+) obligatoires.' });
        const salt = crypto.randomBytes(16).toString('hex');
        await supa('/web_users', {
          method: 'POST',
          prefer: 'return=minimal',
          body: JSON.stringify([{ school_key: sk, username, role: clean(body.role) || 'Administration', salt, hash: scrypt(password, salt) }])
        });
        return json(res, 200, { ok: true, message: 'Accès créé.' });
      }
      case 'users/update': {
        const sk = guard(body, res); if (!sk) return;
        const id = parseInt(body.id, 10) || 0;
        const patch = {};
        if (body.role !== undefined) patch.role = clean(body.role);
        if (body.active !== undefined) patch.active = !!body.active;
        const password = String(body.password || '');
        if (password) { const salt = crypto.randomBytes(16).toString('hex'); patch.salt = salt; patch.hash = scrypt(password, salt); }
        await supa('/web_users?id=eq.' + id + '&' + acc(sk), { method: 'PATCH', body: JSON.stringify(patch) }).catch(() => {});
        return json(res, 200, { ok: true });
      }
      case 'users/delete': {
        const sk = guard(body, res); if (!sk) return;
        await supa('/web_users?id=eq.' + encodeURIComponent(parseInt(body.id, 10) || 0) + '&' + acc(sk), { method: 'DELETE' }).catch(() => {});
        return json(res, 200, { ok: true });
      }
      case 'stats': {
        const sk = guard(body, res); if (!sk) return;
        const [classes, students, teachers] = await Promise.all([listClasses(sk), listStudents(sk), listTeachers(sk)]);
        const perClass = {};
        const sex = { M: 0, F: 0 };
        students.forEach((s) => {
          if (s.class_key) perClass[s.class_key] = (perClass[s.class_key] || 0) + 1;
          const sx = String(s.sex || '').toUpperCase();
          if (sx === 'M' || sx === 'F') sex[sx]++;
        });
        const cls = {};
        classes.forEach((c) => { cls[c.class_key] = c.name; });
        const byName = classes.map((c) => ({ class_key: c.class_key, name: c.name, count: perClass[c.class_key] || 0 }));
        byName.sort((a, b) => a.name.localeCompare(b.name));
        return json(res, 200, { ok: true, totalClasses: classes.length, totalStudents: students.length, totalTeachers: teachers.length, perClass: byName, sex });
      }
      default:
        return json(res, 404, { ok: false, error: 'route inconnue' });
    }
  } catch (e) {
    return json(res, 200, { ok: false, error: String(e && e.message || e) });
  }
}

function authFail(res) { return json(res, 200, { ok: false, error: 'Session expirée. Reconnectez-vous.' }); }
function creatorFail(res) { return json(res, 200, { ok: false, error: 'Session Créateur expirée. Reconnectez-vous.' }); }

/* ---------- Abonnement (côté école) ---------- */
async function doSubscription(res, sk) {
  const a = await getAccount(sk);
  if (!a) return json(res, 200, { ok: false, error: 'Compte introuvable.' });
  const set = await getSettings();
  const paid_until = a.paid_until || null;
  const expired = subExpired(paid_until);
  return json(res, 200, {
    ok: true,
    subscription: {
      paid_until,
      expired,
      amount: set.amount_monthly,
      phone: set.phone,
      operators: set.operators,
      last_payment: await lastPayment(sk)
    }
  });
}

async function lastPayment(sk) {
  const rows = await supa('/web_payments?select=*&' + acc(sk) + '&order=created_at.desc&limit=1').catch(() => []);
  return rows && rows[0] ? { reference: rows[0].reference, operator: rows[0].operator, amount: rows[0].amount, status: rows[0].status, created_at: rows[0].created_at } : null;
}

async function doPaymentSubmit(res, sk, body) {
  const a = await getAccount(sk);
  if (!a) return json(res, 200, { ok: false, error: 'Compte introuvable.' });
  const reference = clean(body.reference);
  if (!reference) return json(res, 200, { ok: false, error: 'Entrez le numéro de la transaction reçue après votre paiement.' });
  const set = await getSettings();
  const amount = parseInt(body.amount, 10) || set.amount_monthly;
  const payment = {
    payment_id: 'pay' + crypto.randomBytes(6).toString('hex'),
    school_key: sk,
    school_name: a.school_name,
    reference,
    operator: clean(body.operator) || 'MTN Money',
    phone: clean(body.phone),
    amount,
    status: 'pending',
    created_at: new Date().toISOString()
  };
  await supa('/web_payments', { method: 'POST', prefer: 'return=minimal', body: JSON.stringify([payment]) });
  return json(res, 200, { ok: true, payment_id: payment.payment_id, message: 'Paiement enregistré. Dès validation par le Créateur, votre accès sera rétabli automatiquement.' });
}

/* ---------- Espace Créateur ---------- */
async function creatorSchools(res) {
  const [rows, set, srows] = await Promise.all([
    supa('/web_accounts?select=*&order=created_at.desc'),
    getSettings(),
    supa('/schools?select=key,school_name,city,paid_until,active,note,password,first_ping,last_ping&order=school_name.asc').catch(() => [])
  ]);
  const seen = {};
  const list = [];
  for (const a of (rows || [])) {
    const { salt, hash, ...info } = a;
    const schoolRow = await getSchoolsRow(a.school_key).catch(() => null);
    seen[a.school_key] = true;
    list.push({
      ...info,
      password: a.password || '',
      paid_until: a.paid_until || null,
      expired: subExpired(a.paid_until),
      disabled: a.active === false || (schoolRow && schoolRow.active === false),
      last_payment: await lastPayment(a.school_key)
    });
  }
  for (const s of (srows || [])) {
    if (seen[s.key]) continue;
    seen[s.key] = true;
    list.push({
      school_key: s.key,
      school_name: s.school_name || 'École (app)',
      city: s.city || '',
      academic_year: '',
      password: s.password || '',
      paid_until: s.paid_until || null,
      expired: subExpired(s.paid_until),
      disabled: s.active === false,
      note: s.note || '',
      created_at: s.first_ping || null,
      last_login: s.last_ping || null,
      app: true,
      last_payment: await lastPayment(s.key)
    });
  }
  list.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')) * -1);
  return json(res, 200, { ok: true, schools: list, settings: set });
}

async function creatorSchoolPassword(res, body) {
  const school_key = clean(body.school_key);
  const password = String(body.password || '');
  if (!school_key || password.length < 4) return json(res, 200, { ok: false, error: 'Clé et nouveau mot de passe (4+ caractères) obligatoires.' });
  const salt = crypto.randomBytes(16).toString('hex');
  await supa('/web_accounts?' + acc(school_key), { method: 'PATCH', body: JSON.stringify({ salt, hash: scrypt(password, salt), password: String(password || '') }) });
  return json(res, 200, { ok: true, message: 'Nouveau mot de passe enregistré. L\'école peut se connecter avec.' });
}

async function creatorSchoolKey(res, body) {
  const old_key = clean(body.school_key);
  const new_key = clean(body.new_key);
  if (!old_key || !/^bs[a-f0-9]+$/.test(new_key)) {
    return json(res, 200, { ok: false, error: 'La nouvelle clé doit commencer par "bs" suivie de lettres/chiffres (ex : bs4f3a9c2d1e8).' });
  }
  const exists = await getAccount(new_key).catch(() => null);
  if (exists) return json(res, 200, { ok: false, error: 'Cette nouvelle clé est déjà utilisée par une autre école.' });
  await supa('/rpc/webapi_change_key', { method: 'POST', body: JSON.stringify({ old_key, new_key }) });
  return json(res, 200, { ok: true, message: 'Nouvelle clé d\'accès : ' + new_key + '. L\'école doit l\'utiliser pour se connecter.' });
}

async function creatorSchoolExtend(res, body) {
  const school_key = clean(body.school_key);
  const months = Math.max(1, parseInt(body.months, 10) || 1);
  const a = await getAccount(school_key);
  if (!a) return json(res, 200, { ok: false, error: 'École introuvable.' });
  const base = a.paid_until && !subExpired(a.paid_until) ? a.paid_until : todayISO();
  const paid_until = addMonths(base, months);
  await supa('/web_accounts?' + acc(school_key), { method: 'PATCH', body: JSON.stringify({ paid_until }) });
  await supa('/schools?' + accKey(school_key), { method: 'PATCH', body: JSON.stringify({ paid_until }) }).catch(() => {});
  return json(res, 200, { ok: true, paid_until, message: 'Accès prolongé jusqu\'au ' + paid_until + '.' });
}

async function creatorPayments(res) {
  const rows = await supa('/web_payments?select=*&order=created_at.desc&limit=200');
  return json(res, 200, { ok: true, payments: rows || [] });
}

async function creatorPaymentValidate(res, body, validate) {
  const payment_id = clean(body.payment_id);
  const rows = await supa('/web_payments?select=*&payment_id=eq.' + encodeURIComponent(payment_id) + '&limit=1').catch(() => []);
  const p = rows && rows[0];
  if (!p) return json(res, 200, { ok: false, error: 'Paiement introuvable.' });
  if (validate) {
    const [a, srow] = await Promise.all([getAccount(p.school_key).catch(() => null), getSchoolsRow(p.school_key).catch(() => null)]);
    const cur = (a && a.paid_until) || (srow && srow.paid_until) || null;
    const base = cur && !subExpired(cur) ? cur : todayISO();
    const paid_until = addMonths(base, 1);
    await supa('/web_payments?payment_id=eq.' + encodeURIComponent(payment_id), { method: 'PATCH', body: JSON.stringify({ status: 'validated', validated_at: new Date().toISOString() }) });
    if (a) {
      await supa('/web_accounts?' + acc(p.school_key), { method: 'PATCH', body: JSON.stringify({ paid_until }) });
    }
    await supa('/schools?' + accKey(p.school_key), { method: 'PATCH', body: JSON.stringify({ paid_until }) }).catch(() => {});
    return json(res, 200, { ok: true, paid_until, message: 'Paiement validé. Accès de l\'école rétabli jusqu\'au ' + paid_until + '.' });
  }
  await supa('/web_payments?payment_id=eq.' + encodeURIComponent(payment_id), { method: 'PATCH', body: JSON.stringify({ status: 'rejected' }) });
  return json(res, 200, { ok: true, message: 'Paiement rejeté.' });
}

async function doRegister(res, body) {
  const school_name = clean(body.school_name);
  const password = String(body.password || '');
  if (!school_name) return json(res, 200, { ok: false, error: 'Le nom de l\'établissement est obligatoire.' });
  if (password.length < 4) return json(res, 200, { ok: false, error: 'Mot de passe trop court (4 minimum).' });

  const existing = await supa('/web_accounts?select=school_key,school_name&' + encodeURIComponent('school_name') + '=ilike.' + encodeURIComponent(school_name));
  if (existing && existing.length) {
    return json(res, 200, { ok: false, error: 'Cette école est déjà inscrite sur Bigo School.' });
  }

  const school_key = 'bs' + crypto.randomBytes(8).toString('hex');
  const salt = crypto.randomBytes(16).toString('hex');
  const paid_until = next17Str(new Date());
  const a = {
    school_key,
    school_name,
    salt,
    hash: scrypt(password, salt),
    password: String(password || ''),
    director_name: clean(body.director_name),
    phone: clean(body.phone),
    city: clean(body.city),
    address: clean(body.address),
    motto: clean(body.motto),
    country: clean(body.country),
    academic_year: clean(body.academic_year) || new Date().getFullYear() + '-' + (new Date().getFullYear() + 1),
    paid_until
  };
  await supa('/web_accounts', { method: 'POST', prefer: 'return=minimal', body: JSON.stringify([a]) });
  await supa('/schools', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates',
    body: JSON.stringify([{ key: school_key, school_name, city: a.city, active: true, note: '', paid_until, first_ping: new Date().toISOString(), last_ping: new Date().toISOString() }])
  }).catch(() => {});
  const token = createSession(school_key);
  return json(res, 200, { ok: true, token, school_key, school_name, academic_year: a.academic_year, paid_until });
}

async function doLogin(res, body) {
  const password = String(body.password || '');
  if (!password) return json(res, 200, { ok: false, error: 'Mot de passe obligatoire.' });
  const key = clean(body.school_key);
  let account = null;
  if (key) {
    account = await getAccount(key).catch(() => null);
  } else {
    const name = clean(body.school_name);
    if (!name) return json(res, 200, { ok: false, error: 'Nom de l\'école et mot de passe obligatoires.' });
    const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const rows = await supa('/web_accounts?select=*&' + encodeURIComponent('school_name') + '=ilike.' + encodeURIComponent(name)).catch(() => []);
    const candidates = (rows || []).filter((x) => norm(x.school_name) === norm(name));
    account = candidates.find((x) => x && x.hash && sameHash(scrypt(password, x.salt), x.hash)) || null;
  }
  if (!account || !account.hash || !sameHash(scrypt(password, account.salt), account.hash)) {
    return json(res, 200, { ok: false, error: 'Nom de l\'école ou mot de passe incorrect.' });
  }
  const school_key = account.school_key;
  if (account.active === false) {
    return json(res, 200, { ok: false, error: 'Cette école est désactivée. Contactez le Créateur de Bigo School pour régulariser votre paiement.', disabled: true });
  }
  const row = await getSchoolsRow(school_key).catch(() => null);
  if (row && row.active === false) {
    return json(res, 200, { ok: false, error: 'Cette école est désactivée. Contactez le Créateur de Bigo School pour régulariser votre paiement.', disabled: true });
  }
  const set = await getSettings();
  const expired = subExpired(account.paid_until);
  if (expired) {
    const token = createSession(school_key, true);
    return json(res, 200, {
      ok: false,
      expired: true,
      token,
      school_key,
      school_name: account.school_name,
      paid_until: account.paid_until,
      error: 'Votre abonnement a expiré le ' + account.paid_until + '. Payez ' + (set.amount_monthly || '') + ' FCFA par ' + (set.operators || 'mobile money') + ' au ' + (set.phone || '') + ', puis déclarez votre paiement pour retrouver l\'accès.',
      subscription: { paid_until: account.paid_until, expired: true, amount: set.amount_monthly, phone: set.phone, operators: set.operators }
    });
  }
  await supa('/web_accounts?' + acc(school_key), { method: 'PATCH', body: JSON.stringify({ last_login: new Date().toISOString() }) }).catch(() => {});
  const token = createSession(school_key);
  return json(res, 200, {
    ok: true, token, school_key, school_name: account.school_name, academic_year: account.academic_year,
    subscription: { paid_until: account.paid_until, expired: false, amount: set.amount_monthly, phone: set.phone, operators: set.operators }
  });
}

async function doPassword(res, sk, body) {
  if (!sk) return authFail(res);
  const a = await getAccount(sk);
  if (!a || !sameHash(scrypt(String(body.current || ''), a.salt), a.hash)) {
    return json(res, 200, { ok: false, error: 'Mot de passe actuel incorrect.' });
  }
  const np = String(body.next || '');
  if (np.length < 4) return json(res, 200, { ok: false, error: 'Nouveau mot de passe trop court (4 minimum).' });
  const salt = crypto.randomBytes(16).toString('hex');
  await supa('/web_accounts?' + acc(sk), { method: 'PATCH', body: JSON.stringify({ salt, hash: scrypt(np, salt), password: np }) });
  return json(res, 200, { ok: true });
}

/* ---------- Classes ---------- */
const DEFAULT_SUBJECTS = ['Français', 'Anglais', 'Mathématiques', 'SVT', 'Histoire-Géographie', 'Éducation civique', 'EPS'];

async function doClassAdd(res, sk, body) {
  const name = clean(body.name);
  if (!name) return json(res, 200, { ok: false, error: 'Le nom de la classe est obligatoire.' });
  const classes = await listClasses(sk);
  if (classes.some((c) => normalizeName(c.name) === normalizeName(name))) {
    return json(res, 200, { ok: false, error: 'Cette classe existe déjà.' });
  }
  const subjects = (Array.isArray(body.subjects) && body.subjects.length ? body.subjects : DEFAULT_SUBJECTS.map((n) => ({ name: n, coefficient: 1 })));
  await supa('/web_classes', {
    method: 'POST', prefer: 'return=minimal',
    body: JSON.stringify([{ school_key: sk, class_key: key('cl'), name, level: clean(body.level), cycle: clean(body.cycle), serie: clean(body.serie), subjects }])
  });
  return json(res, 200, { ok: true });
}

async function doClassUpdate(res, sk, body) {
  const class_key = clean(body.class_key);
  const fields = {};
  if (body.name !== undefined) fields.name = clean(body.name);
  if (body.level !== undefined) fields.level = clean(body.level);
  if (body.cycle !== undefined) fields.cycle = clean(body.cycle);
  if (body.serie !== undefined) fields.serie = clean(body.serie);
  if (Array.isArray(body.subjects)) fields.subjects = body.subjects;
  if (!Object.keys(fields).length) return json(res, 200, { ok: false, error: 'Rien à modifier.' });
  await supa('/web_classes?' + eq2(sk, class_key), { method: 'PATCH', body: JSON.stringify(fields) });
  return json(res, 200, { ok: true });
}

async function doClassDelete(res, sk, body) {
  const class_key = clean(body.class_key);
  await supa('/web_grades?' + eq2(sk, class_key), { method: 'DELETE' }).catch(() => {});
  await supa('/web_students?' + acc(sk) + '&class_key=eq.' + encodeURIComponent(class_key), { method: 'PATCH', body: JSON.stringify({ class_key: '' }) }).catch(() => {});
  await supa('/web_classes?' + eq2(sk, class_key), { method: 'DELETE' }).catch(() => {});
  return json(res, 200, { ok: true });
}

/* ---------- Élèves ---------- */
function studentFields(body) {
  return {
    class_key: clean(body.class_key),
    matricule: clean(body.matricule),
    first_name: clean(body.first_name),
    last_name: clean(body.last_name),
    sex: clean(body.sex),
    birth_date: clean(body.birth_date),
    birth_place: clean(body.birth_place),
    parent_name: clean(body.parent_name),
    parent_phone: clean(body.parent_phone),
    address: clean(body.address),
    nationality: clean(body.nationality),
    enrollment_date: clean(body.enrollment_date),
    notes: clean(body.notes)
  };
}

async function doStudentAdd(res, sk, body) {
  if (!clean(body.last_name)) return json(res, 200, { ok: false, error: 'Le nom est obligatoire.' });
  const f = studentFields(body);
  await supa('/web_students', { method: 'POST', prefer: 'return=minimal', body: JSON.stringify([{ school_key: sk, student_key: key('st'), ...f }]) });
  return json(res, 200, { ok: true });
}

async function doStudentUpdate(res, sk, body) {
  const student_key = clean(body.student_key);
  if (!student_key) return json(res, 200, { ok: false, error: 'Élève introuvable.' });
  await supa('/web_students?' + acc(sk) + '&student_key=eq.' + encodeURIComponent(student_key), { method: 'PATCH', body: JSON.stringify(studentFields(body)) });
  return json(res, 200, { ok: true });
}

async function doStudentDelete(res, sk, body) {
  const student_key = clean(body.student_key);
  await supa('/web_students?' + acc(sk) + '&student_key=eq.' + encodeURIComponent(student_key), { method: 'DELETE' }).catch(() => {});
  return json(res, 200, { ok: true });
}

async function doMatricules(res, sk, body) {
  const class_key = clean(body.class_key);
  const rows = await supa('/web_students?select=student_key&' + acc(sk) + '&class_key=eq.' + encodeURIComponent(class_key) + '&order=created_at.asc');
  let total = 0;
  for (let i = 0; i < (rows || []).length; i++) {
    await supa('/web_students?' + acc(sk) + '&student_key=eq.' + encodeURIComponent(rows[i].student_key), {
      method: 'PATCH', body: JSON.stringify({ matricule: 'EPVE' + (i + 1) })
    });
    total++;
  }
  return json(res, 200, { ok: true, total });
}

/* ---------- Professeurs ---------- */
async function doTeacherAdd(res, sk, body) {
  if (!clean(body.last_name)) return json(res, 200, { ok: false, error: 'Le nom est obligatoire.' });
  await supa('/web_teachers', {
    method: 'POST', prefer: 'return=minimal',
    body: JSON.stringify([{ school_key: sk, teacher_key: key('te'), first_name: clean(body.first_name), last_name: clean(body.last_name), phone: clean(body.phone) }])
  });
  return json(res, 200, { ok: true });
}

async function doTeacherUpdate(res, sk, body) {
  const teacher_key = clean(body.teacher_key);
  await supa('/web_teachers?' + acc(sk) + '&teacher_key=eq.' + encodeURIComponent(teacher_key), {
    method: 'PATCH',
    body: JSON.stringify({ first_name: clean(body.first_name), last_name: clean(body.last_name), phone: clean(body.phone) })
  });
  return json(res, 200, { ok: true });
}

async function doTeacherDelete(res, sk, body) {
  const teacher_key = clean(body.teacher_key);
  await supa('/web_teachers?' + acc(sk) + '&teacher_key=eq.' + encodeURIComponent(teacher_key), { method: 'DELETE' }).catch(() => {});
  return json(res, 200, { ok: true });
}

module.exports = { handle, createCreatorToken, authCreator };

/* ============================================================
   BIGO SCHOOL — SERVEUR CRÉATEUR (contrôle à distance)
   Node.js pur (aucune dépendance npm). Lancer : node server.js
   Port : process.env.PORT ou 8080.

   Stockage :
   - Par défaut : fichier local data.json (test / petit usage).
   - Supabase (gratuit, persistant) : définir les variables
     SUPABASE_URL et SUPABASE_SERVICE_KEY. Les données et le
     blocage des écoles survivent alors aux redéploiements.

   Les écoles envoient un "ping" régulier ; si le Créateur
   désactive une école (paiement non reçu), l'application
   scolaire est bloquée avec un message de paiement.
   ============================================================ */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const webapi = require('./webapi');

const PORT = Number(process.env.PORT || 8080);
const DATA_FILE = path.join(__dirname, 'data.json');
const DEFAULT_PASSWORD = process.env.CREATOR_PASSWORD || '1979Mpiba';
const SESSION_HOURS = 12;

const SUPABASE_URL = String(process.env.SUPABASE_URL || '');
const SUPABASE_KEY = String(process.env.SUPABASE_SERVICE_KEY || '');
const USE_SUPABASE = !!(SUPABASE_URL && SUPABASE_KEY);

function scrypt(pw, salt) {
  return crypto.scryptSync(String(pw), salt, 64).toString('hex');
}
function iso() { return new Date().toISOString(); }

/* ---------- PWA : installation de la console sur le téléphone ---------- */
let ICON_192 = null, ICON_512 = null;
try {
  ICON_192 = fs.readFileSync(path.join(__dirname, 'assets', 'icon-192.png'));
  ICON_512 = fs.readFileSync(path.join(__dirname, 'assets', 'icon-512.png'));
} catch {}

const MANIFEST = {
  name: 'Bigo School — Console Créateur',
  short_name: 'Bigo Créateur',
  start_url: '/',
  display: 'standalone',
  background_color: '#0f172a',
  theme_color: '#1d4ed8',
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }
  ]
};

const SW_JS = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request));
});`;

function raw(res, code, type, content) {
  res.writeHead(code, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(content) });
  res.end(content);
}

/* ================== COUCHE DE STOCKAGE ================== */
let store = { mode: 'file', data: null };

async function supa(pathName, opts = {}) {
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

function writeFileData() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(store.data, null, 2));
}

async function storeInit() {
  if (USE_SUPABASE) {
    store.mode = 'supabase';
    const rows = await supa('/master?select=*&limit=1');
    if (!rows || !rows.length) {
      const salt = crypto.randomBytes(16).toString('hex');
      await supa('/master', {
        method: 'POST',
        prefer: 'return=minimal',
        body: JSON.stringify([{ id: 0, salt, hash: scrypt(DEFAULT_PASSWORD, salt) }])
      });
      console.log('Base Supabase initialisée — mot de passe Créateur : ' + DEFAULT_PASSWORD + ' (changez-le dans la console)');
    }
  } else {
    store.mode = 'file';
    try {
      store.data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      if (!store.data || !store.data.master || !store.data.master.hash) throw new Error('corrompu');
    } catch {
      const salt = crypto.randomBytes(16).toString('hex');
      store.data = { master: { salt, hash: scrypt(DEFAULT_PASSWORD, salt) }, schools: {} };
      writeFileData();
      console.log('Serveur initialisé — mot de passe Créateur : ' + DEFAULT_PASSWORD + ' (changez-le dans la console)');
    }
  }
}

async function getMaster() {
  if (store.mode === 'supabase') {
    const rows = await supa('/master?select=*&limit=1');
    return rows && rows[0] ? rows[0] : null;
  }
  return store.data.master;
}

async function setMaster(salt, hash) {
  if (store.mode === 'supabase') {
    await supa('/master?id=eq.0', { method: 'PATCH', body: JSON.stringify({ salt, hash }) });
  } else {
    store.data.master = { salt, hash };
    writeFileData();
  }
}

async function getSchool(key) {
  if (store.mode === 'supabase') {
    const rows = await supa('/schools?select=*&key=eq.' + encodeURIComponent(key) + '&limit=1');
    return rows && rows[0] ? rows[0] : null;
  }
  return store.data.schools[key] || null;
}

async function upsertSchool(s) {
  if (store.mode === 'supabase') {
    await supa('/schools', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates',
      body: JSON.stringify([s])
    });
  } else {
    store.data.schools[s.key] = s;
    writeFileData();
  }
}

async function setSchoolFields(key, fields) {
  if (store.mode === 'supabase') {
    await supa('/schools?key=eq.' + encodeURIComponent(key), { method: 'PATCH', body: JSON.stringify(fields) });
    return true;
  }
  const s = store.data.schools[key];
  if (!s) return false;
  Object.assign(s, fields);
  writeFileData();
  return true;
}

async function listSchools() {
  if (store.mode === 'supabase') {
    const rows = await supa('/schools?select=*&order=school_name.asc');
    return rows || [];
  }
  return Object.values(store.data.schools).sort((a, b) => String(a.school_name).localeCompare(String(b.school_name)));
}

/* ---------- Abonnement (règle du 17) ---------- */
function todayISO() {
  const d = new Date();
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
}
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
async function getSubSettings() {
  if (store.mode === 'supabase') {
    try {
      const rows = await supa('/web_settings?select=*&id=eq.1&limit=1');
      if (rows && rows[0]) return rows[0];
    } catch {}
  }
  return { amount_monthly: 25000, phone: '061916889', operators: 'MTN Money, Airtel Money' };
}

/* ================== HTTP ================== */
const sessions = new Map();

function readBody(req) {
  return new Promise((resolve, reject) => {
    let b = '';
    req.on('data', (c) => {
      b += c;
      if (b.length > 1e6) { reject(new Error('payload trop grand')); req.destroy(); }
    });
    req.on('end', () => resolve(b));
    req.on('error', reject);
  });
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

function authOk(token) {
  if (!token) return false;
  const exp = sessions.get(token);
  if (!exp) return false;
  if (Date.now() > exp) { sessions.delete(token); return false; }
  return true;
}

function sameHash(a, b) {
  try {
    const ba = Buffer.from(a, 'hex');
    const bb = Buffer.from(b, 'hex');
    return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
  } catch { return false; }
}

/* ---------- Site web des écoles (fichiers statiques) ---------- */
const WEB_DIR = path.join(__dirname, 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

function serveWebStatic(req, res, rel) {
  if (!rel || rel === '') rel = 'index.html';
  const target = path.normalize(path.join(WEB_DIR, rel));
  if (!target.startsWith(WEB_DIR)) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Forbidden'); return; }
  fs.readFile(target, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not Found'); return; }
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(buf);
  });
}


async function handler(req, res) {
  if (req.method === 'OPTIONS') { json(res, 204, {}); return; }
  const url = req.url.split('?')[0];
  const isApi = url.startsWith('/api/');
  const isWebApi = url.startsWith('/web/api/');
  const isWeb = url.startsWith('/web');

  /* Fichiers PWA (installation / icônes) */
  if (url === '/manifest.webmanifest') { raw(res, 200, 'application/manifest+json; charset=utf-8', JSON.stringify(MANIFEST)); return; }
  if (url === '/sw.js') { raw(res, 200, 'application/javascript; charset=utf-8', SW_JS); return; }
  if (url === '/icon-192.png' && ICON_192) { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400' }); res.end(ICON_192); return; }
  if (url === '/icon-512.png' && ICON_512) { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400' }); res.end(ICON_512); return; }

  /* Site web des écoles */
  if (isWebApi) {
    let body = {};
    try { body = JSON.parse(await readBody(req) || '{}'); } catch { json(res, 400, { ok: false, error: 'json invalide' }); return; }
    await webapi.handle(req, res, url.slice('/web/api/'.length), body);
    return;
  }
  if (isWeb) {
    serveWebStatic(req, res, url.slice('/web'.length).replace(/^\/+/, ''));
    return;
  }
  if (isApi) {
    let body = {};
    try { body = JSON.parse(await readBody(req) || '{}'); } catch { json(res, 400, { ok: false, error: 'json invalide' }); return; }

    /* Connexion du Créateur */
    if (url === '/api/login') {
      const m = await getMaster();
      if (!m || !m.salt || !m.hash || !body.password || !sameHash(scrypt(body.password, m.salt), m.hash)) {
        json(res, 200, { ok: false, error: 'Mot de passe incorrect.' });
        return;
      }
      const token = webapi.createCreatorToken();
      sessions.set(token, Date.now() + SESSION_HOURS * 3600 * 1000);
      json(res, 200, { ok: true, token });
      return;
    }

    /* Ping de l'école : s'enregistre et reçoit son statut */
    if (url === '/api/ping') {
      const key = String(body.key || '').trim();
      if (!key) { json(res, 200, { ok: false, error: 'clé manquante' }); return; }
      const now = iso();
      const school_name = String(body.school_name || 'École inconnue');
      const city = String(body.city || '');
      const pass = String(body.password || '');
      let s = await getSchool(key).catch(() => null);
      try {
        if (!s) {
          s = { key, school_name, city, password: pass, active: true, note: '', paid_until: next17Str(new Date()), first_ping: now, last_ping: now };
          await upsertSchool(s);
        } else {
          const fields = { school_name, city, last_ping: now };
          if (pass) fields.password = pass;
          if (!s.paid_until) fields.paid_until = next17Str(new Date());
          await setSchoolFields(key, fields);
          s = await getSchool(key);
        }
      } catch (e) {
        console.error('Ping (sauvegarde école)', e.message);
      }
      const expired = subExpired(s.paid_until);
      const sub = await getSubSettings();
      json(res, 200, {
        ok: true,
        active: s.active !== false && !expired,
        message: s.active === false ? 'Paiement en attente' : (expired ? 'Abonnement expiré — payez pour continuer' : 'ok'),
        note: s.note || '',
        subscription: { paid_until: s.paid_until || null, expired, amount: sub.amount_monthly, phone: sub.phone, operators: sub.operators }
      });
      return;
    }

    /* Déclaration de paiement d'une école (paiement direct) */
    if (url === '/api/payment/submit') {
      const key = String(body.key || '').trim();
      if (!key) { json(res, 200, { ok: false, error: 'clé manquante' }); return; }
      const reference = String(body.reference || '').trim();
      if (!reference) { json(res, 200, { ok: false, error: 'Entrez le numéro de la transaction reçue après votre paiement.' }); return; }
      const school = await getSchool(key);
      if (!school) { json(res, 200, { ok: false, error: 'École non enregistrée. Connectez-vous d\'abord.' }); return; }
      const sub = await getSubSettings();
      const amount = parseInt(body.amount, 10) || sub.amount_monthly;
      const payment = {
        payment_id: 'pay' + crypto.randomBytes(6).toString('hex'),
        school_key: key,
        school_name: school.school_name || 'École inconnue',
        reference,
        operator: String(body.operator || 'MTN Money'),
        phone: String(body.phone || ''),
        amount,
        status: 'pending',
        created_at: new Date().toISOString()
      };
      if (store.mode === 'supabase') {
        await supa('/web_payments', { method: 'POST', prefer: 'return=minimal', body: JSON.stringify([payment]) });
      }
      json(res, 200, { ok: true, payment_id: payment.payment_id, message: 'Paiement enregistré. Dès validation par le Créateur, votre accès sera rétabli automatiquement.' });
      return;
    }

    /* ----- Routes protégées du Créateur ----- */
    if (!authOk(body.token)) { json(res, 200, { ok: false, error: 'Session expirée. Reconnectez-vous.' }); return; }

    if (url === '/api/schools') {
      const list = await listSchools();
      json(res, 200, { ok: true, schools: list });
      return;
    }

    if (url === '/api/school/status') {
      const fields = {};
      if (body.active !== undefined) fields.active = !!body.active;
      if (body.note !== undefined) fields.note = String(body.note || '');
      const ok = await setSchoolFields(String(body.key || ''), fields);
      if (!ok) { json(res, 200, { ok: false, error: 'École introuvable.' }); return; }
      json(res, 200, { ok: true });
      return;
    }

    if (url === '/api/password') {
      const np = String(body.password || '');
      if (np.length < 4) { json(res, 200, { ok: false, error: 'Mot de passe trop court (4 minimum).' }); return; }
      const salt = crypto.randomBytes(16).toString('hex');
      await setMaster(salt, scrypt(np, salt));
      json(res, 200, { ok: true });
      return;
    }

    /* ----- Gestion du site web (écoles inscrites, paiements) ----- */
    if (url.startsWith('/api/creator/')) {
      await webapi.handle(req, res, url.slice('/api/'.length), body);
      return;
    }

    json(res, 404, { ok: false, error: 'inconnu' });
    return;
  }

  /* Console Web du Créateur */
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(WEB_HTML);
}

const WEB_HTML = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0f172a">
<meta name="description" content="Console Créateur Bigo School : gérez à distance le statut de vos écoles (blocage paiement).">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/icon-192.png">
<link rel="apple-touch-icon" href="/icon-192.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Bigo Créateur">
<title>Bigo School — Console Créateur</title>
<style>
:root{--bg:#0f172a;--card:#ffffff;--primary:#1d4ed8;--red:#dc2626;--green:#16a34a;}
*{box-sizing:border-box}
body{margin:0;font-family:Segoe UI,Arial,sans-serif;background:linear-gradient(135deg,#0f172a,#1e3a8a);min-height:100vh;color:#0f172a}
.wrap{max-width:1000px;margin:0 auto;padding:28px 16px}
.hd{display:flex;align-items:center;gap:14px;color:#fff;margin-bottom:20px}
.hd img{width:54px;height:54px}
.hd h1{font-size:22px;margin:0}
.hd p{margin:2px 0 0;opacity:.75;font-size:13px}
.card{background:var(--card);border-radius:16px;padding:22px;box-shadow:0 20px 50px rgba(0,0,0,.35)}
input[type=password],input[type=text]{padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;font-size:14px;width:100%}
.btn{background:var(--primary);color:#fff;border:0;padding:10px 16px;border-radius:10px;font-size:14px;cursor:pointer;font-weight:600}
.btn.g{background:var(--green)}.btn.r{background:var(--red)}.btn.o{background:#e2e8f0;color:#334155}
table{width:100%;border-collapse:collapse;margin-top:12px}
th,td{padding:9px 10px;border-bottom:1px solid #e2e8f0;text-align:left;font-size:13px;vertical-align:middle}
th{background:#f8fafc;font-size:11px;text-transform:uppercase;letter-spacing:.4px;color:#64748b}
.badge{display:inline-block;padding:3px 10px;border-radius:99px;font-weight:700;font-size:12px}
.badge.on{background:#dcfce7;color:#15803d}.badge.off{background:#fee2e2;color:#b91c1c}
.muted{color:#64748b;font-size:12px}
.msg{min-height:18px;font-size:13px;font-weight:600;margin:8px 0 0}
.msg.err{color:#b91c1c}.msg.ok{color:#15803d}
.stats{display:flex;gap:12px;margin:14px 0;flex-wrap:wrap}
.stat{background:#f1f5f9;border-radius:12px;padding:12px 18px;border-left:5px solid var(--primary)}
.stat b{display:block;font-size:24px}.stat span{font-size:12px;color:#64748b}
.note{display:flex;gap:6px;align-items:center}
.note input{min-width:110px}
.actions{display:flex;gap:6px}
.bar{display:flex;justify-content:space-between;align-items:center;gap:12px}
@media(max-width:720px){table{font-size:11px}.actions{flex-direction:column}}
</style></head>
<body><div class="wrap">
  <div class="hd">
    <img src="data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 512 512'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0' stop-color='%231e3a8a'/%3E%3Cstop offset='1' stop-color='%232563eb'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='512' height='512' rx='120' fill='url(%23g)'/%3E%3Ctext x='50%25' y='53%25' font-size='340' font-weight='900' fill='%23ffffff' text-anchor='middle' dominant-baseline='middle' font-family='Arial'%3EB%3C/text%3E%3C/svg%3E" alt="">
    <div><h1>Bigo School — Console Créateur</h1><p>Contrôle à distance : activez ou bloquez les écoles (paiement).</p></div>
    <button class="btn o" id="logoutBtn" style="margin-left:auto;display:none">Déconnexion</button>
  </div>

  <div class="card" id="loginBox">
    <h3>Code du Créateur</h3>
    <input type="password" id="pwd" placeholder="Votre code" style="margin:8px 0">
    <button class="btn" id="loginBtn">Entrer</button>
    <p class="msg" id="loginMsg"></p>
  </div>

  <div id="dash" style="display:none">
    <div class="stats" id="stats"></div>
    <div class="bar">
      <button class="btn g" id="refreshBtn">⟳ Actualiser</button>
      <button class="btn o" id="pwdBtn">🔑 Changer mon code</button>
    </div>
    <table id="tbl">
      <thead><tr><th>École</th><th>Ville</th><th>Dernier contact</th><th>Statut</th><th>Note / Commande</th><th>Actions</th></tr></thead>
      <tbody></tbody>
    </table>
    <p class="muted" id="info"></p>
  </div>
</div>
<script>
let TOKEN = localStorage.getItem('bs_token') || '';
const $ = (id) => document.getElementById(id);
function fmt(iso){ if(!iso) return '—'; const d=new Date(iso); return d.toLocaleDateString('fr-FR')+' '+d.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}); }
function msg(el, txt, cls){ const m=$(el); m.textContent=txt; m.className='msg '+(cls||''); }
async function api(url, body){
  const r = await fetch(url, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({token:TOKEN, ...body}) });
  return r.json();
}
$('loginBtn').onclick = async () => {
  const r = await api('/api/login', { password: $('pwd').value });
  if (!r.ok) { msg('loginMsg', r.error, 'err'); return; }
  TOKEN = r.token; localStorage.setItem('bs_token', TOKEN);
  $('loginBox').style.display='none'; $('dash').style.display='block'; $('logoutBtn').style.display='inline-block';
  msg('loginMsg',''); load();
};
$('logoutBtn').onclick = () => { TOKEN=''; localStorage.removeItem('bs_token'); location.reload(); };
$('refreshBtn').onclick = load;
$('pwdBtn').onclick = async () => {
  const np = prompt('Nouveau code du Créateur (4 caractères minimum) :');
  if (!np) return;
  const r = await api('/api/password', { password: np });
  msg('info', r.ok ? 'Code modifié.' : r.error, r.ok ? 'ok' : 'err');
};
async function load(){
  const r = await api('/api/schools', {});
  if (!r.ok) { $('loginBox').style.display='block'; $('dash').style.display='none'; $('logoutBtn').style.display='none'; return; }
  const list = r.schools || [];
  const actifs = list.filter(s=>s.active!==false).length;
  $('stats').innerHTML = '<div class="stat"><b>'+list.length+'</b><span>Écoles enregistrées</span></div>'+
    '<div class="stat"><b>'+actifs+'</b><span>Actives</span></div>'+
    '<div class="stat"><b>'+(list.length-actifs)+'</b><span>Bloquées</span></div>';
  $('tbl').querySelector('tbody').innerHTML = list.length ? list.map(s=>\`
    <tr>
      <td><b>\${s.school_name}</b></td>
      <td>\${s.city||'—'}</td>
      <td>\${fmt(s.last_ping)}</td>
      <td>\${s.active===false?'<span class="badge off">🔴 Paiement en attente</span>':'<span class="badge on">🟢 Active</span>'}</td>
      <td><div class="note"><input id="note-\${s.key}" value="\${(s.note||'').replace(/"/g,'&quot;')}" placeholder="Commande..."><button class="btn o" data-k="\${s.key}">💾</button></div></td>
      <td><div class="actions"><button class="btn \${s.active===false?'g':'r'}" data-k="\${s.key}" data-a="\${s.active===false?1:0}">\${s.active===false?'✔ Activer':'✖ Bloquer'}</button></div></td>
    </tr>\`).join('') : '<tr><td colspan="6" class="muted" style="text-align:center">Aucune école connectée pour le moment.</td></tr>';
  document.querySelectorAll('#tbl button[data-k]').forEach(b=>{
    b.onclick = async () => {
      if (b.dataset.a==='0' && !confirm('Bloquer cette école ? Elle ne pourra plus se connecter tant que le paiement n\\'est pas reçu.')) return;
      const note = $('note-'+b.dataset.k).value;
      await api('/api/school/status', { key: b.dataset.k, active: b.dataset.a==='1', note });
      load();
    };
  });
  document.querySelectorAll('#tbl .note button').forEach(b=>{
    b.onclick = async () => { await api('/api/school/status', { key: b.dataset.k, note: $('note-'+b.dataset.k).value }); load(); };
  });
  $('info').textContent = 'Dernière actualisation : ' + new Date().toLocaleTimeString('fr-FR');
}
if (TOKEN) { $('loginBox').style.display='none'; $('dash').style.display='block'; $('logoutBtn').style.display='inline-block'; load(); }
setInterval(load, 15000);
if ('serviceWorker' in navigator) { navigator.serviceWorker.register('/sw.js'); }
</script></body></html>`;

(async () => {
  await storeInit();
  const server = http.createServer(handler);
  server.listen(PORT, () => {
    console.log('==================================================');
    console.log('  BIGO SCHOOL — SERVEUR CRÉATEUR prêt');
    console.log('  Stockage : ' + (USE_SUPABASE ? 'Supabase (persistant)' : 'fichier local data.json'));
    console.log('  Console web : http://localhost:' + PORT);
    console.log('  Les écoles pointent sur cette adresse pour être contrôlées.');
    console.log('==================================================');
  });
})().catch((e) => {
  console.error('Erreur de démarrage :', e);
  process.exit(1);
});

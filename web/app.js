/* ================== BIGO SCHOOL — SITE WEB (interface) ================== */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const round = (n, d = 2) => { const p = Math.pow(10, d); return Math.round(n * p) / p; };
const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
const fmt2 = (v) => (v !== null && v !== undefined ? v.toFixed(2) : '—');
function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = parseFloat(String(v).replace(',', '.'));
  return isNaN(n) ? null : n;
}
function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(String(iso).slice(0, 10) + 'T00:00:00');
  if (isNaN(d)) return String(iso);
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}
function mention(avg, scale) {
  if (avg === null || avg === undefined) return '—';
  const s = scale || DEFAULT_MENTIONS;
  let best = '', bestMin = -Infinity;
  for (const [k, v] of Object.entries(s)) {
    if (k.startsWith('>=')) { const m = parseFloat(k.slice(2)); if (!isNaN(m) && avg >= m && m >= bestMin) { best = v; bestMin = m; } }
    else if (k.startsWith('<')) { const m = parseFloat(k.slice(1)); if (!isNaN(m) && avg < m) return v; }
    else if (k.startsWith('>')) { const m = parseFloat(k.slice(1)); if (!isNaN(m) && avg > m && m >= bestMin) { best = v; bestMin = m; } }
  }
  return best || '—';
}
const DEFAULT_MENTIONS = { '>=16': 'TRES BIEN', '>=14': 'BIEN', '>=12': 'ASSEZ BIEN', '>=10': 'PASSABLE', '>=8': 'FAIBLE', '<8': 'TRES FAIBLE' };

/* ================== ÉTAT ================== */
let token = localStorage.getItem('web_token') || '';
let account = null;
let classes = [];
let students = [];
let teachers = [];
let sub = null;
let creatorToken = '';
let gradeData = {}; // "class_key|term" -> { student_key: { subject: {d1,d2,compo} } }

function msg(el, text, ok) { el.textContent = text || ''; el.className = 'msg ' + (ok ? 'ok' : 'err'); }

/* ================== API ================== */
async function api(route, body) {
  try {
    const r = await fetch('/web/api/' + route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ token }, body || {}))
    });
    let j; try { j = await r.json(); } catch { j = { ok: false, error: 'Réponse invalide du serveur.' }; }
    return j;
  } catch {
    return { ok: false, error: 'Impossible de joindre le serveur. Vérifiez votre connexion internet.' };
  }
}

function isDisabled(res) { return res.disabled === true; }

/* ================== AUTH ================== */
function showAuth() { $('appScreen').classList.add('hidden'); $('authScreen').classList.remove('hidden'); }
function showApp() {
  $('authScreen').classList.add('hidden');
  $('appScreen').classList.remove('hidden');
  $('sideSchool').textContent = (account && account.school_name) || 'Mon école';
}

/* ---------- Pays d'Afrique + villes (inscription) ---------- */
function setupAfricaSelects() {
  const sel = $('regCountry');
  if (!sel || !window.AFRICA_COUNTRIES) return;
  const list = Object.keys(AFRICA_COUNTRIES).sort((a, b) => a.localeCompare(b));
  sel.innerHTML = '<option value="">-- Choisir un pays d\'Afrique --</option>' + list.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  sel.addEventListener('change', () => {
    const citySel = $('regCity');
    const cities = (sel.value && AFRICA_COUNTRIES[sel.value]) || [];
    citySel.innerHTML = '<option value="">-- Choisir une ville --</option>' + cities.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
    citySel.disabled = !cities.length;
  });
}

/* ---------- Géolocalisation automatique ---------- */
async function detectUserLocation() {
  const btn = $('detectLocBtn');
  if (!navigator.geolocation) {
    alert('La géolocalisation n\'est pas supportée par votre navigateur.');
    return;
  }
  btn.disabled = true;
  btn.textContent = '📍 Détection en cours...';
  try {
    const pos = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000 });
    });
    const { latitude, longitude } = pos.coords;
    const resp = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&zoom=18&addressdetails=1&accept-language=fr`);
    const data = await resp.json();
    const a = data.address || {};
    const geoCountry = a.country || '';
    const geoCity = a.city || a.town || a.village || a.municipality || a.hamlet || '';
    const sel = $('regCountry');
    const citySel = $('regCity');
    const countries = Object.keys(AFRICA_COUNTRIES);
    const matched = countries.find((c) => c.toLowerCase().includes(geoCountry.toLowerCase()) || geoCountry.toLowerCase().includes(c.toLowerCase()));
    if (matched) {
      sel.value = matched;
      sel.dispatchEvent(new Event('change'));
      await new Promise((r) => setTimeout(r, 50));
      if (geoCity) {
        const cities = AFRICA_COUNTRIES[matched] || [];
        const matchedCity = cities.find((v) => v.toLowerCase().includes(geoCity.toLowerCase()) || geoCity.toLowerCase().includes(v.toLowerCase()));
        if (matchedCity) citySel.value = matchedCity;
      }
    }
    const parts = [];
    if (a.house_number) parts.push(a.house_number);
    if (a.road) parts.push(a.road);
    if (a.quarter || a.suburb || a.neighbourhood) parts.push(a.quarter || a.suburb || a.neighbourhood);
    if (a.commune || a.city_district) parts.push(a.commune || a.city_district);
    const street = parts.join(', ');
    if (geoCity && street && !street.toLowerCase().includes(geoCity.toLowerCase())) parts.push(geoCity);
    const fullAddress = parts.join(', ') || data.display_name || '';
    const addrField = $('regAddress');
    if (addrField && fullAddress) addrField.value = fullAddress;
    btn.textContent = '✅ Position détectée : ' + (matched || geoCountry) + (citySel && citySel.value ? ', ' + citySel.value : '') + (fullAddress ? ' — ' + fullAddress : '');
  } catch (e) {
    const msgs = { 1: 'Autorisation refusée.', 2: 'Position indisponible.', 3: 'Délai dépassé.' };
    btn.textContent = '❌ ' + (msgs[e.code] || 'Erreur de géolocalisation.');
  }
  setTimeout(() => { btn.disabled = false; }, 3000);
}

document.querySelectorAll('.auth-tab').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.auth-tab').forEach((x) => x.classList.remove('active'));
  b.classList.add('active');
  const tab = b.dataset.tab;
  $('tab-login').classList.toggle('hidden', tab !== 'login');
  $('tab-register').classList.toggle('hidden', tab !== 'register');
  msg($('authMsg'), '', true);
}));

$('loginBtn').addEventListener('click', async () => {
  msg($('authMsg'), '', true);
  const school_name = $('loginName').value.trim();
  const password = $('loginPassword').value;
  if (!school_name || !password) return msg($('authMsg'), 'Entrez le nom de votre école et votre mot de passe.', false);
  const res = await api('login', { school_name, password });
  if (!res.ok) {
    if (res.expired && res.token) {
      token = res.token;
      localStorage.setItem('web_token', token);
      account = { school_name, academic_year: '', school_key: '', expired: true };
      sub = res.subscription || {};
      await enterApp();
      showExpired();
    } else {
      msg($('authMsg'), res.error, false);
    }
    return;
  }
  token = res.token;
  localStorage.setItem('web_token', token);
  account = { school_name: res.school_name, academic_year: res.academic_year, school_key: res.school_key, expired: false };
  sub = res.subscription || null;
  await enterApp();
});

$('registerBtn').addEventListener('click', async () => {
  msg($('authMsg'), '', true);
  const payload = {
    school_name: $('regName').value.trim(),
    city: $('regCity').value.trim(),
    country: $('regCountry').value.trim(),
    director_name: $('regDirector').value.trim(),
    phone: $('regPhone').value.trim(),
    address: $('regAddress').value.trim(),
    motto: $('regMotto').value.trim(),
    academic_year: $('regYear').value.trim(),
    password: $('regPassword').value
  };
  if (!payload.school_name) return msg($('authMsg'), 'Le nom de l\'établissement est obligatoire.', false);
  if (payload.password.length < 4) return msg($('authMsg'), 'Mot de passe trop court (4 caractères minimum).', false);
  const res = await api('register', payload);
  if (!res.ok) return msg($('authMsg'), res.error, false);
  token = res.token;
  localStorage.setItem('web_token', token);
  account = { school_name: res.school_name, academic_year: res.academic_year, school_key: res.school_key };
  msg($('authMsg'), 'Votre école est inscrite ! Vous pouvez vous connecter avec son nom et votre mot de passe. Votre premier paiement (25 000 FCFA) sera dû le ' + (res.paid_until || '17 du mois prochain') + '.', true);
  await enterApp();
  switchView('settings');
});

$('logoutBtn').addEventListener('click', () => {
  localStorage.removeItem('web_token');
  token = '';
  account = null;
  showAuth();
});

async function enterApp() {
  showApp();
  await loadAll();
  const sres = await api('subscription');
  if (sres.ok && sres.subscription) {
    sub = sres.subscription;
    renderSubscription();
    if (sub.expired) showExpired();
  }
}

async function refreshSub() {
  const sres = await api('subscription');
  if (!sres.ok) return;
  sub = sres.subscription;
  renderSubscription();
  if (sub.expired) showExpired();
}

/* ================== CHARGEMENT ================== */
async function loadAll() {
  msg($('appMsg'), 'Chargement...', true);
  const [s, c, st, t] = await Promise.all([api('settings'), api('classes'), api('students'), api('teachers')]);
  if (!s.ok || !c.ok || !st.ok || !t.ok) {
    if (s.expired) { return; }
    if (isDisabled(s)) { logoutForced(s.error); return; }
    msg($('appMsg'), 'Session expirée. Reconnectez-vous.', false);
    localStorage.removeItem('web_token'); token = ''; showAuth(); return;
  }
  account = s.account;
  classes = c.classes;
  students = st.students;
  teachers = t.teachers;
  gradeData = {};
  renderAll();
  msg($('appMsg'), '', true);
}

function logoutForced(message) {
  msg($('appMsg'), message, false);
  localStorage.removeItem('web_token'); token = ''; showAuth();
}

function classById(id) { return classes.find((c) => c.class_key === id); }
function classByName(name) { return classes.find((c) => c.name === name); }
function studentsInClass(classKey) { return classKey ? students.filter((s) => s.class_key === classKey) : students; }

/* ================== NAVIGATION ================== */
const VIEW_TITLES = {
  dashboard: 'Tableau de bord',
  classes: 'Classes & matières',
  students: 'Élèves',
  teachers: 'Professeurs',
  grades: 'Saisie des notes',
  bulletins: 'Bulletins',
  presences: 'Présences',
  annonces: 'Annonces',
  acces: 'Accès',
  stats: 'Statistiques',
  abonnement: 'Abonnement',
  settings: 'Paramètres'
};
function switchView(name) {
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  document.querySelectorAll('.view').forEach((v) => v.classList.add('hidden'));
  const v = $('view-' + name);
  if (v) v.classList.remove('hidden');
  $('viewTitle').textContent = VIEW_TITLES[name] || '';
  if (name === 'presences') renderPresences();
  if (name === 'annonces') renderAnnonces();
  if (name === 'acces') renderAcces();
}
document.querySelectorAll('.nav-item').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));

function renderAll() {
  renderDashboard();
  renderClasses();
  fillClassSelects();
  renderStudents();
  renderTeachers();
  renderSettings();
}

/* ================== TABLEAU DE BORD ================== */
function renderDashboard() {
  const perClass = {};
  students.forEach((s) => { if (s.class_key) perClass[s.class_key] = (perClass[s.class_key] || 0) + 1; });
  const boys = students.filter((s) => String(s.sex).toUpperCase() === 'M').length;
  const girls = students.filter((s) => String(s.sex).toUpperCase() === 'F').length;
  $('dashStats').innerHTML = [
    ['Écoles inscrites', 1, '🏫'],
    ['Classes', classes.length, '📚'],
    ['Élèves', students.length, '🧑‍🎓'],
    ['Professeurs', teachers.length, '👨‍🏫'],
    ['Garçons', boys, '👦'],
    ['Filles', girls, '👧']
  ].map(([l, n, i]) => `<div class="stat"><span>${i} ${l}</span><b>${n}</b></div>`).join('');

  const bars = classes.map((c) => {
    const n = perClass[c.class_key] || 0;
    const max = Math.max(1, ...classes.map((x) => perClass[x.class_key] || 0));
    const pct = Math.round((n / max) * 100);
    return `<div class="cbar"><div class="lbl">${esc(c.name)}</div><div class="track"><div class="fill" style="width:${pct}%"></div></div><div class="num">${n}</div></div>`;
  }).join('');
  $('dashClasses').innerHTML = bars || '<p class="muted">Aucune classe pour le moment. Allez dans « Classes & matières » pour créer votre première classe.</p>';
  $('dashWelcome').innerHTML = '<p class="muted">Bienvenue, ' + esc(account && account.school_name) + ' ! Utilisez le menu à gauche pour gérer vos classes, élèves, professeurs, notes et bulletins.</p>';
}

/* ================== CLASSES ================== */
function renderClasses() {
  $('classesBody').innerHTML = classes.map((c) => `
    <tr>
      <td><b>${esc(c.name)}</b></td>
      <td>${esc(c.level || '—')} / ${esc(c.cycle || '—')}</td>
      <td>${esc(c.serie || '—')}</td>
      <td>${(c.subjects || []).length}</td>
      <td>${c.count || 0}</td>
      <td class="ta-r">
        <button class="btn" onclick="editClass('${c.class_key}')">✏️ Matières</button>
        <button class="btn" onclick="editClassInfo('${c.class_key}')">📝</button>
        <button class="btn btn-danger" onclick="deleteClass('${c.class_key}')">🗑️</button>
      </td>
    </tr>`).join('') || '<tr><td colspan="6" class="muted" style="text-align:center;padding:24px">Aucune classe. Cliquez sur « + Ajouter une classe ».</td></tr>';
}

function openModal(title, html) {
  $('modalTitle').textContent = title;
  $('modalBody').innerHTML = html;
  $('modal').classList.remove('hidden');
}
function closeModal() { $('modal').classList.add('hidden'); }
$('modalClose').addEventListener('click', closeModal);
$('modal').addEventListener('click', (e) => { if (e.target === $('modal')) closeModal(); });

const LEVELS = ['', 'Sil', 'CP', 'CE1', 'CE2', 'CM1', 'CM2', '6e', '5e', '4e', '3e', 'Seconde', 'Première', 'Terminale'];
const CYCLES = ['', 'Maternelle', 'Primaire', 'Collège', 'Lycée'];

function classModalHtml(c) {
  const subjects = (c && c.subjects || []).map((s) => `
    <div class="subject-row">
      <input class="input subj-name" placeholder="Matière" value="${esc(s.name)}">
      <input class="input subj-coef" type="number" min="1" max="10" value="${s.coefficient || 1}">
      <button class="subject-del" onclick="this.parentElement.remove()">✕</button>
    </div>`).join('');
  return `
    <label>Nom de la classe *</label>
    <input id="clsName" class="input" placeholder="Ex : 6e A" value="${esc(c ? c.name : '')}">
    <div class="row2">
      <div><label>Niveau</label><select id="clsLevel" class="input">${LEVELS.map((l) => `<option ${(c ? c.level : '') === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
      <div><label>Cycle</label><select id="clsCycle" class="input">${CYCLES.map((l) => `<option ${(c ? c.cycle : '') === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
    </div>
    <label>Série (facultatif, ex : scientifique)</label>
    <input id="clsSerie" class="input" value="${esc(c ? c.serie : '')}">
    <label>Matières et coefficients</label>
    <div id="subjectsBox">${subjects}</div>
    <button class="btn" id="addSubjectBtn" style="margin-top:8px">+ Ajouter une matière</button>
    <button class="btn btn-primary btn-block" id="saveClassBtn" style="margin-top:12px">💾 Enregistrer</button>`;
}

$('addClassBtn').addEventListener('click', () => {
  openModal('Nouvelle classe', classModalHtml(null));
  bindClassModal(null);
});
function bindClassModal(c) {
  $('addSubjectBtn').addEventListener('click', () => {
    const d = document.createElement('div');
    d.className = 'subject-row';
    d.innerHTML = '<input class="input subj-name" placeholder="Matière"><input class="input subj-coef" type="number" min="1" max="10" value="1"><button class="subject-del" onclick="this.parentElement.remove()">✕</button>';
    $('subjectsBox').appendChild(d);
  });
  $('saveClassBtn').addEventListener('click', async () => {
    const name = $('clsName').value.trim();
    if (!name) return alert('Le nom de la classe est obligatoire.');
    const subjects = [...$('subjectsBox').querySelectorAll('.subject-row')].map((r) => {
      const n = r.querySelector('.subj-name').value.trim();
      const coef = parseInt(r.querySelector('.subj-coef').value, 10) || 1;
      return n ? { name: n, coefficient: Math.min(10, Math.max(1, coef)) } : null;
    }).filter(Boolean);
    if (!subjects.length) return alert('Ajoutez au moins une matière.');
    const payload = { name, level: $('clsLevel').value, cycle: $('clsCycle').value, serie: $('clsSerie').value.trim(), subjects };
    const res = c
      ? await api('classes/update', Object.assign({ class_key: c.class_key }, payload))
      : await api('classes/add', payload);
    if (!res.ok) return alert(res.error);
    closeModal();
    await loadAll();
  });
}
async function editClass(key) { const c = classById(key); openModal('Matières — ' + c.name, classModalHtml(c)); bindClassModal(c); }
async function editClassInfo(key) {
  const c = classById(key);
  openModal('Modifier la classe', `
    <label>Nom</label><input id="cname2" class="input" value="${esc(c.name)}">
    <label>Niveau</label><select id="clevel2" class="input">${LEVELS.map((l) => `<option ${(c.level) === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
    <label>Cycle</label><select id="ccycle2" class="input">${CYCLES.map((l) => `<option ${(c.cycle) === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
    <label>Série</label><input id="cserie2" class="input" value="${esc(c.serie)}">
    <button class="btn btn-primary btn-block" id="save2Btn" style="margin-top:12px">💾 Enregistrer</button>`);
  $('save2Btn').addEventListener('click', async () => {
    const res = await api('classes/update', { class_key: key, name: $('cname2').value.trim() || c.name, level: $('clevel2').value, cycle: $('ccycle2').value, serie: $('cserie2').value.trim() });
    if (!res.ok) return alert(res.error);
    closeModal(); await loadAll();
  });
}
async function deleteClass(key) {
  const c = classById(key);
  if (!confirm('Supprimer la classe « ' + c.name + ' » et toutes ses notes ? Les élèves ne seront pas supprimés.') ) return;
  const res = await api('classes/delete', { class_key: key });
  if (!res.ok) return alert(res.error);
  await loadAll();
}

/* ================== ÉLÈVES ================== */
function fillClassSelects() {
  const opts = classes.map((c) => `<option value="${c.class_key}">${esc(c.name)}</option>`).join('');
  ['studentsClass'].forEach((id) => { $(id).innerHTML = '<option value="">Toutes les classes</option>' + opts; });
  ['gradesClass', 'bulletinClass', 'statsClass'].forEach((id) => { $(id).innerHTML = opts; });
}
$('studentsClass').addEventListener('change', renderStudents);
$('studentsSearch').addEventListener('input', renderStudents);

function renderStudents() {
  const filterClass = $('studentsClass').value;
  const q = $('studentsSearch').value.toLowerCase();
  let list = studentsInClass(filterClass);
  if (q) list = list.filter((s) => [s.last_name, s.first_name, s.matricule].join(' ').toLowerCase().includes(q));
  $('studentsBody').innerHTML = list.map((s) => `
    <tr>
      <td><b>${esc(s.matricule || '—')}</b></td>
      <td>${esc(s.last_name)} ${esc(s.first_name)}</td>
      <td>${esc(s.class_name || '—')}</td>
      <td>${s.sex === 'F' ? 'F' : 'M'}</td>
      <td>${fmtDate(s.birth_date)} ${esc(s.birth_place ? 'à ' + s.birth_place : '')}</td>
      <td>${esc(s.parent_name || '—')}</td>
      <td>${esc(s.parent_phone || '—')}</td>
      <td class="ta-r">
        <button class="btn" onclick="editStudent('${s.student_key}')">✏️</button>
        <button class="btn btn-danger" onclick="deleteStudent('${s.student_key}')">🗑️</button>
      </td>
    </tr>`).join('') || '<tr><td colspan="8" class="muted" style="text-align:center;padding:24px">Aucun élève.' + (classes.length ? '' : ' Créez d\'abord une classe.') + '</td></tr>';
}

function studentModalHtml(s) {
  const classOpts = classes.map((c) => `<option value="${c.class_key}" ${s && s.class_key === c.class_key ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  return `
    <div class="row2">
      <div><label>Nom *</label><input id="stLast" class="input" value="${esc(s ? s.last_name : '')}"></div>
      <div><label>Prénom(s)</label><input id="stFirst" class="input" value="${esc(s ? s.first_name : '')}"></div>
    </div>
    <label>Classe</label><select id="stClass" class="input">${classOpts}</select>
    <div class="row2">
      <div><label>Sexe</label><select id="stSex" class="input"><option ${s && s.sex === 'M' ? 'selected' : ''}>M</option><option ${s && s.sex === 'F' ? 'selected' : ''}>F</option></select></div>
      <div><label>Date de naissance</label><input type="date" id="stBirth" class="input" value="${esc(s ? (s.birth_date || '').slice(0, 10) : '')}"></div>
    </div>
    <label>Lieu de naissance</label><input id="stBirthPlace" class="input" value="${esc(s ? s.birth_place : '')}">
    <div class="row2">
      <div><label>Parent / Tuteur</label><input id="stParent" class="input" value="${esc(s ? s.parent_name : '')}"></div>
      <div><label>Téléphone du parent</label><input id="stPhone" class="input" value="${esc(s ? s.parent_phone : '')}"></div>
    </div>
    <label>Adresse</label><input id="stAddr" class="input" value="${esc(s ? s.address : '')}">
    <div class="row2">
      <div><label>Nationalité</label><input id="stNat" class="input" value="${esc(s ? s.nationality : '')}"></div>
      <div><label>Date d'inscription</label><input type="date" id="stEnroll" class="input" value="${esc(s ? (s.enrollment_date || '').slice(0, 10) : '')}"></div>
    </div>
    <label>Observations</label><input id="stNotes" class="input" value="${esc(s ? s.notes : '')}">
    <button class="btn btn-primary btn-block" id="saveStudentBtn" style="margin-top:12px">💾 Enregistrer</button>`;
}

$('addStudentBtn').addEventListener('click', () => {
  if (!classes.length) return alert('Créez d\'abord une classe.');
  openModal('Nouvel élève', studentModalHtml(null));
  bindStudentModal(null);
});
function bindStudentModal(s) {
  $('saveStudentBtn').addEventListener('click', async () => {
    const payload = {
      class_key: $('stClass').value,
      last_name: $('stLast').value.trim(),
      first_name: $('stFirst').value.trim(),
      sex: $('stSex').value,
      birth_date: $('stBirth').value || '',
      birth_place: $('stBirthPlace').value.trim(),
      parent_name: $('stParent').value.trim(),
      parent_phone: $('stPhone').value.trim(),
      address: $('stAddr').value.trim(),
      nationality: $('stNat').value.trim(),
      enrollment_date: $('stEnroll').value || '',
      notes: $('stNotes').value.trim()
    };
    if (!payload.last_name) return alert('Le nom est obligatoire.');
    const res = s ? await api('students/update', Object.assign({ student_key: s.student_key }, payload)) : await api('students/add', payload);
    if (!res.ok) return alert(res.error);
    closeModal(); await loadAll();
  });
}
async function editStudent(key) { const s = students.find((x) => x.student_key === key); openModal('Modifier l\'élève', studentModalHtml(s)); bindStudentModal(s); }
async function deleteStudent(key) {
  if (!confirm('Supprimer cet élève et ses notes ?')) return;
  const res = await api('students/delete', { student_key: key });
  if (!res.ok) return alert(res.error);
  await loadAll();
}
$('matriculesBtn').addEventListener('click', async () => {
  const filterClass = $('studentsClass').value;
  if (!filterClass) return alert('Sélectionnez d\'abord une classe dans la liste pour attribuer les matricules de cette classe.');
  const c = classById(filterClass);
  if (!confirm('Attribuer les matricules EPVE1, EPVE2... aux élèves de « ' + c.name + ' » ?')) return;
  const res = await api('students/matricules', { class_key: filterClass });
  if (!res.ok) return alert(res.error);
  alert(res.total + ' matricule(s) attribué(s).');
  await loadAll();
});

/* ================== PROFESSEURS ================== */
function renderTeachers() {
  $('teachersBody').innerHTML = teachers.map((t) => `
    <tr>
      <td><b>${esc(t.last_name)} ${esc(t.first_name)}</b></td>
      <td>${esc(t.phone || '—')}</td>
      <td class="ta-r">
        <button class="btn" onclick="editTeacher('${t.teacher_key}')">✏️</button>
        <button class="btn btn-danger" onclick="deleteTeacher('${t.teacher_key}')">🗑️</button>
      </td>
    </tr>`).join('') || '<tr><td colspan="3" class="muted" style="text-align:center;padding:24px">Aucun professeur enregistré.</td></tr>';
}
$('addTeacherBtn').addEventListener('click', () => {
  openModal('Nouveau professeur', `
    <label>Nom *</label><input id="teLast" class="input">
    <label>Prénom(s)</label><input id="teFirst" class="input">
    <label>Téléphone</label><input id="tePhone" class="input">
    <button class="btn btn-primary btn-block" id="saveTeacherBtn" style="margin-top:12px">💾 Enregistrer</button>`);
  bindTeacherModal(null);
});
function bindTeacherModal(t) {
  $('saveTeacherBtn').addEventListener('click', async () => {
    const payload = { last_name: $('teLast').value.trim(), first_name: $('teFirst').value.trim(), phone: $('tePhone').value.trim() };
    if (!payload.last_name) return alert('Le nom est obligatoire.');
    const res = t ? await api('teachers/update', Object.assign({ teacher_key: t.teacher_key }, payload)) : await api('teachers/add', payload);
    if (!res.ok) return alert(res.error);
    closeModal(); await loadAll();
  });
}
async function editTeacher(key) {
  const t = teachers.find((x) => x.teacher_key === key);
  openModal('Modifier le professeur', `
    <label>Nom *</label><input id="teLast" class="input" value="${esc(t.last_name)}">
    <label>Prénom(s)</label><input id="teFirst" class="input" value="${esc(t.first_name)}">
    <label>Téléphone</label><input id="tePhone" class="input" value="${esc(t.phone)}">
    <button class="btn btn-primary btn-block" id="saveTeacherBtn" style="margin-top:12px">💾 Enregistrer</button>`);
  bindTeacherModal(t);
}
async function deleteTeacher(key) {
  if (!confirm('Supprimer ce professeur ?')) return;
  const res = await api('teachers/delete', { teacher_key: key });
  if (!res.ok) return alert(res.error);
  await loadAll();
}

/* ================== CALCULS (identiques à l'app) ================== */
function computeAverages(studentKey, subjects, gradeMap) {
  const rows = (subjects || []).map((s) => {
    const g = gradeMap[studentKey] ? gradeMap[studentKey][s.name] || {} : {};
    const d1 = numOrNull(g.d1), d2 = numOrNull(g.d2), compo = numOrNull(g.compo);
    const dv = [d1, d2].filter((v) => v !== null);
    const note = dv.length ? round(mean(dv)) : null;
    const moyGen = (note !== null && compo !== null) ? round((note + compo) / 2) : (note !== null ? note : compo);
    return { name: s.name, coef: s.coefficient || 1, d1, d2, compo, note, moyGen };
  });
  let sum = 0, cs = 0;
  rows.forEach((r) => { if (r.moyGen !== null) { sum += r.moyGen * r.coef; cs += r.coef; } });
  return { rows, general: cs ? round(sum / cs) : null };
}

/* ================== SAISIE DES NOTES ================== */
async function loadGrades(classKey, term) {
  const cacheKey = classKey + '|' + term;
  if (gradeData[cacheKey]) return;
  const res = await api('grades', { class_key: classKey, term });
  if (!res.ok) return alert(res.error);
  const map = {};
  (res.grades || []).forEach((g) => {
    if (!g || !g.student_key || !g.subject) return;
    map[g.student_key] = map[g.student_key] || {};
    map[g.student_key][g.subject] = { d1: numOrNull(g.d1), d2: numOrNull(g.d2), compo: numOrNull(g.compo) };
  });
  gradeData[cacheKey] = map;
}
async function renderGrades() {
  const classKey = $('gradesClass').value;
  const term = $('gradesTerm').value;
  if (!classKey) { $('gradesWrap').innerHTML = '<p class="muted">Créez d\'abord une classe.</p>'; return; }
  const c = classById(classKey);
  const subjects = c ? c.subjects : [];
  const list = studentsInClass(classKey);
  $('gradesHint').textContent = 'Trimestre ' + term + ' — ' + (c ? c.name : '') + ' — ' + list.length + ' élève(s). Moyennes calculées automatiquement.';
  if (!list.length) { $('gradesWrap').innerHTML = '<p class="muted">Aucun élève dans cette classe.</p>'; return; }
  await loadGrades(classKey, term);
  const gm = gradeData[classKey + '|' + term];
  const heads = subjects.map((s) => `
    <th colspan="4" style="border-left:2px solid #cbd5e1">${esc(s.name)}<br><small>C${s.coefficient || 1}</small></th>`).join('');
  const subHeads = subjects.map((s) => `
    <th style="border-left:2px solid #cbd5e1">D1</th><th>D2</th><th>COMPO</th><th>MOY</th>`).join('');
  let body = '';
  const colVals = {};
  list.forEach((st) => {
    const line = subjects.map((s) => {
      const g = gm[st.student_key] ? gm[st.student_key][s.name] || {} : {};
      const d1 = g.d1, d2 = g.d2, compo = g.compo;
      const dv = [d1, d2].filter((v) => v !== null);
      const note = dv.length ? round(mean(dv)) : null;
      const moyGen = (note !== null && compo !== null) ? round((note + compo) / 2) : (note !== null ? note : compo);
      if (moyGen !== null) (colVals[s.name] = colVals[s.name] || []).push(moyGen);
      return `<td style="border-left:2px solid #cbd5e1" class="cell-g"><input type="number" step="0.5" min="0" max="20" value="${d1 === null ? '' : d1}" data-key="${st.student_key}" data-subj="${esc(s.name)}" data-type="d1"></td>
        <td class="cell-g"><input type="number" step="0.5" min="0" max="20" value="${d2 === null ? '' : d2}" data-key="${st.student_key}" data-subj="${esc(s.name)}" data-type="d2"></td>
        <td class="cell-g"><input type="number" step="0.5" min="0" max="20" value="${compo === null ? '' : compo}" data-key="${st.student_key}" data-subj="${esc(s.name)}" data-type="compo"></td>
        <td class="avg" id="moy-${st.student_key}-${esc(s.name)}">${fmt2(moyGen)}</td>`;
    }).join('');
    const a = computeAverages(st.student_key, subjects, gm);
    body += `<tr>
      <td><b>${esc(st.matricule || '—')}</b></td>
      <td style="min-width:150px">${esc(st.last_name)} ${esc(st.first_name)}</td>
      ${line}
      <td class="avg" id="gen-${st.student_key}">${fmt2(a.general)}</td>
    </tr>`;
  });
  const cavgRow = `<tr><td colspan="2" class="muted">Moy. classe par matière</td>` +
    subjects.map((s) => {
      const v = colVals[s.name];
      const avg = v && v.length ? fmt2(round(mean(v))) : '—';
      return `<td colspan="4" style="border-left:2px solid #cbd5e1" class="avg" id="cavg-${esc(s.name)}">${avg}</td>`;
    }).join('') +
    `<td class="avg"></td></tr>`;
  $('gradesWrap').innerHTML = `<table class="table grades-table">
    <thead><tr><th>Matricule</th><th>Élève</th>${heads}<th>MOY.</th></tr>
    <tr><th></th><th></th>${subHeads}<th>GÉN.</th></tr></thead>
    <tbody>${body}${cavgRow}</tbody></table>`;

  $('gradesWrap').querySelectorAll('input').forEach((inp) => inp.addEventListener('input', () => {
    const stKey = inp.dataset.key, subj = inp.dataset.subj, type = inp.dataset.type;
    const gm2 = gradeData[classKey + '|' + term];
    gm2[stKey] = gm2[stKey] || {};
    gm2[stKey][subj] = gm2[stKey][subj] || {};
    gm2[stKey][subj][type] = inp.value === '' ? null : numOrNull(inp.value);
    const a = computeAverages(stKey, subjects, gm2);
    const dv = [gm2[stKey][subj].d1, gm2[stKey][subj].d2].filter((v) => v !== null);
    const note = dv.length ? round(mean(dv)) : null;
    const moyGen = (note !== null && gm2[stKey][subj].compo !== null) ? round((note + gm2[stKey][subj].compo) / 2) : (note !== null ? note : gm2[stKey][subj].compo);
    $('moy-' + stKey + '-' + subj).textContent = fmt2(moyGen);
    $('gen-' + stKey).textContent = fmt2(a.general);
    const vals = [];
    studentsInClass(classKey).forEach((st2) => {
      const g = gm2[st2.student_key] && gm2[st2.student_key][subj];
      if (g) { const dv2 = [g.d1, g.d2].filter((v) => v !== null); const n2 = dv2.length ? round(mean(dv2)) : null; const mg = (n2 !== null && g.compo !== null) ? round((n2 + g.compo) / 2) : (n2 !== null ? n2 : g.compo); if (mg !== null) vals.push(mg); }
    });
    $('cavg-' + subj).textContent = vals.length ? fmt2(round(mean(vals))) : '—';
  }));
}
$('gradesClass').addEventListener('change', renderGrades);
$('gradesTerm').addEventListener('change', renderGrades);

$('saveGradesBtn').addEventListener('click', async () => {
  const classKey = $('gradesClass').value;
  const term = $('gradesTerm').value;
  if (!classKey) return alert('Choisissez une classe.');
  const gm = gradeData[classKey + '|' + term] || {};
  const data = [];
  Object.entries(gm).forEach(([stKey, subs]) => {
    Object.entries(subs).forEach(([subj, g]) => {
      if (g.d1 !== null || g.d2 !== null || g.compo !== null) {
        data.push({ student_key: stKey, subject: subj, d1: g.d1, d2: g.d2, compo: g.compo });
      }
    });
  });
  const res = await api('grades/save', { class_key: classKey, term, data });
  if (!res.ok) return alert(res.error);
  alert(res.saved + ' note(s) enregistrée(s) pour le trimestre ' + term + '.');
});

/* ================== BULLETINS ================== */
let lastBulletin = null;
async function renderBulletins() {
  const classKey = $('bulletinClass').value;
  if (!classKey) { $('bulletinOutput').innerHTML = '<p class="muted">Créez d\'abord une classe.</p>'; return; }
  const list = studentsInClass(classKey);
  $('bulletinStudent').innerHTML = list.map((s) => `<option value="${s.student_key}">${esc(s.last_name)} ${esc(s.first_name)}${s.matricule ? ' — ' + esc(s.matricule) : ''}</option>`).join('');
  if (!list.length) { $('bulletinOutput').innerHTML = '<p class="muted">Aucun élève dans cette classe.</p>'; return; }
  generateBulletin();
}
$('bulletinClass').addEventListener('change', renderBulletins);
$('bulletinTerm').addEventListener('change', generateBulletin);
$('bulletinStudent').addEventListener('change', generateBulletin);

async function generateBulletin() {
  const classKey = $('bulletinClass').value;
  const term = parseInt($('bulletinTerm').value, 10);
  const studentKey = $('bulletinStudent').value;
  if (!classKey || !studentKey) return;
  const c = classById(classKey);
  const student = students.find((s) => s.student_key === studentKey);
  if (!c || !student) return;
  const list = studentsInClass(classKey);
  await loadGrades(classKey, term);
  const gm = gradeData[classKey + '|' + term];

  const all = list.map((st) => ({ st, a: computeAverages(st.student_key, c.subjects, gm) }));
  const mine = all.find((x) => x.st.student_key === studentKey);
  const termLabel = 'COMPOSITION DU ' + ['PREMIER', 'DEUXIEME', 'TROISIEME'][term - 1] + ' TRIMESTRE';
  const my = mine ? mine.a : { rows: [], general: null };

  const gens = all.filter((x) => x.a.general !== null).map((x) => x.a.general).sort((x, y) => y - x);
  const rank = my.general !== null ? gens.indexOf(my.general) + 1 : null;
  const effectif = all.length;
  const moyen1 = gens.length ? gens[0] : null;
  const moyenDernier = gens.length ? gens[gens.length - 1] : null;

  let totalPts = 0, totalCoef = 0;
  my.rows.forEach((r) => { if (r.moyGen !== null) { totalPts += r.moyGen * r.coef; totalCoef += r.coef; } });
  const moyEl = totalCoef ? round(totalPts / totalCoef) : null;

  const classAvgs = {};
  all.forEach((x) => x.a.rows.forEach((r) => { if (r.note !== null) (classAvgs[r.name] = classAvgs[r.name] || []).push(r.note); }));
  Object.keys(classAvgs).forEach((k) => { classAvgs[k] = round(mean(classAvgs[k])); });

  const appr = mention(moyEl, DEFAULT_MENTIONS);
  let dec;
  if (term === 3) {
    dec = moyEl !== null ? (moyEl >= 10 ? 'ADMIS PASSE EN CLASSE SUPÉRIEURE' : (moyEl >= 9 ? 'ADMIS' : 'REDOUBLE')) : '—';
  } else {
    dec = moyEl !== null ? (moyEl >= 16 ? 'TRÈS BIEN' : moyEl >= 14 ? 'BIEN' : moyEl >= 12 ? 'ASSEZ BIEN' : moyEl >= 10 ? 'PASSABLE' : moyEl >= 8 ? 'INSUFFISANT — FOURNIR PLUS D\'EFFORTS' : 'TRÈS INSUFFISANT — FOURNIR PLUS D\'EFFORTS') : '—';
  }
  const dateTxt = new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });

  lastBulletin = `
    <div class="bulletin">
      <div class="bh-top">
        <div class="bh-left">
          <img class="bulletin-logo" src="/web/assets/icon-192.png" alt="logo">
          <div class="bh-school">
            <div class="bh-school-type">${esc(account.school_name)}</div>
            <h2>${esc(account.school_name)}</h2>
            <div class="bh-motto">${esc(account.motto || '')}</div>
            <div class="bh-address">${esc(account.address || '')}</div>
            <div class="bh-address">${esc(account.city || '')}${account.phone ? ' — ' + esc(account.phone) : ''}</div>
          </div>
        </div>
        <div class="bh-right">
          <div class="bh-country">${esc(account.country || '')}</div>
          <div class="bh-year">Année scolaire ${esc(account.academic_year)}</div>
        </div>
      </div>
      <div class="bh-title">BULLETIN DE NOTES</div>
      <table class="bulletin-student">
        <tr>
          <td><span>Élève</span> <b>${esc(student.last_name)} ${esc(student.first_name)}</b></td>
          <td><span>Classe</span> <b>${esc(c.name)}${c.serie ? ' — Série ' + esc(c.serie) : ''}</b></td>
          <td><span>Matricule</span> <b>${esc(student.matricule || '—')}</b></td>
        </tr>
        <tr>
          <td><span>Genre</span> <b>${student.sex === 'F' ? 'FÉMININ' : 'MASCULIN'}</b></td>
          <td><span>Cycle</span> <b>${esc(c.cycle || '—')}</b></td>
          <td><span>Composition</span> <b>${termLabel}</b></td>
        </tr>
      </table>
      <table>
        <thead><tr>
          <th style="width:16%">MATIÈRES</th><th>DEVOIR 1</th><th>DEVOIR 2</th><th>MOY CLASSE</th>
          <th>NOTE</th><th>COMPO</th><th>MOY GEN</th><th>COEF</th><th>TOTAL</th><th>MENTION</th>
        </tr></thead>
        <tbody>` +
        my.rows.map((r) => `
          <tr>
            <td class="left"><b>${esc(r.name)}</b></td>
            <td>${fmt2(r.d1)}</td>
            <td>${fmt2(r.d2)}</td>
            <td>${classAvgs[r.name] !== undefined ? fmt2(classAvgs[r.name]) : '—'}</td>
            <td>${fmt2(r.note)}</td>
            <td>${fmt2(r.compo)}</td>
            <td class="b-avg">${fmt2(r.moyGen)}</td>
            <td>${r.coef}</td>
            <td>${r.moyGen !== null ? (r.moyGen * r.coef).toFixed(2) : '—'}</td>
            <td>${mention(r.moyGen, DEFAULT_MENTIONS)}</td>
          </tr>`).join('') +
      `</tbody>
      </table>
      <div class="bulletin-results">
        <div class="br-box">
          <div class="br-row"><span>Total des points</span><b>${fmt2(totalPts)}</b></div>
          <div class="br-row"><span>Moyenne élève</span><b>${fmt2(moyEl)}</b></div>
          <div class="br-row"><span>Rang élève</span><b>${rank ? rank + 'ème' : '—'}</b></div>
          <div class="br-row"><span>Appréciation</span><b>${esc(appr)}</b></div>
          <div class="br-row"><span>Effectif de classe</span><b>${effectif}</b></div>
          <div class="br-row"><span>Moyenne du 1er</span><b>${fmt2(moyen1)}</b></div>
          <div class="br-row"><span>Moyenne du dernier</span><b>${fmt2(moyenDernier)}</b></div>
        </div>
      </div>
      <div class="bh-decision">${esc(dec)}</div>
      <div class="bulletin-obs"><b>Observations :</b> <span></span></div>
      <div class="bulletin-sign">
        <div class="bsig"><div class="line"></div><b>Directeur des Études</b></div>
        <div class="bsig"><div class="line"></div><b>Directeur Général</b></div>
      </div>
      <div class="bulletin-foot">Fait à ${esc(account.city || '')}, le ${dateTxt}</div>
    </div>
    <div class="btn-row"><button class="btn btn-primary" id="printBulletinBtn">⬇️ Télécharger le bulletin (PDF)</button></div>`;

  $('bulletinOutput').innerHTML = lastBulletin;
  $('printBulletinBtn').addEventListener('click', printBulletin);
}

function printBulletin() {
  if (!lastBulletin) return;
  const w = window.open('', '_blank', 'width=920,height=760');
  if (!w) return alert('Autorisez les fenêtres pop-up pour imprimer le bulletin.');
  w.document.write('<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Bulletin de notes</title><style>' + BULLETIN_CSS + '</style></head><body>' + lastBulletin.replace(/<div class="btn-row">.*?<\/div>/, '') + '</body></html>');
  w.document.close();
  w.focus();
  setTimeout(() => { w.print(); }, 600);
}

const BULLETIN_CSS = `
  body { font-family: 'Segoe UI', Arial, sans-serif; margin: 0; padding: 20px; background: #fff; color: #000; }
  .bulletin { max-width: 900px; margin: 0 auto; font-size: 12px; }
  .bh-top { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 10px; }
  .bh-left { display: flex; gap: 10px; align-items: center; }
  .bulletin-logo { width: 64px; height: 64px; }
  .bh-school-type { font-weight: 700; }
  .bh-school h2 { margin: 0; font-size: 20px; text-transform: uppercase; }
  .bh-school .bh-motto { font-style: italic; }
  .bh-right { text-align: right; }
  .bh-right .bh-year { font-weight: 700; }
  .bh-title { text-align: center; font-weight: 800; font-size: 16px; letter-spacing: .08em; margin: 6px 0 10px; }
  table { width: 100%; border-collapse: collapse; }
  table th, table td { border: 1px solid #000; padding: 4px 6px; text-align: center; }
  table th { font-weight: 700; }
  .left { text-align: left; }
  .b-avg { font-weight: 800; }
  .bulletin-student td { text-align: left; }
  .bulletin-results { display: flex; gap: 10px; margin-top: 10px; }
  .br-box { flex: 1; border: 1px solid #000; padding: 6px 10px; }
  .br-row { display: flex; justify-content: space-between; padding: 1px 0; }
  .bh-decision { margin-top: 10px; font-weight: 800; text-align: center; font-size: 14px; }
  .bulletin-obs { margin-top: 8px; }
  .bulletin-sign { display: flex; justify-content: space-between; margin-top: 30px; }
  .bsig { text-align: center; width: 45%; }
  .bsig .line { border-top: 1px solid #000; margin-bottom: 4px; }
  .bulletin-foot { margin-top: 14px; }
  @media print { body { padding: 0; } }
`;

/* ================== STATISTIQUES ================== */
async function renderStats() {
  const classKey = $('statsClass').value;
  const term = $('statsTerm').value;
  if (!classKey) { $('statsWrap').innerHTML = '<p class="muted">Créez d\'abord une classe.</p>'; return; }
  const c = classById(classKey);
  const list = studentsInClass(classKey);
  await loadGrades(classKey, term);
  const gm = gradeData[classKey + '|' + term];
  const rows = list.map((st) => {
    const a = computeAverages(st.student_key, c.subjects, gm);
    return { st, general: a.general, rows: a.rows };
  }).filter((x) => x.general !== null).sort((a, b) => b.general - a.general);
  $('statsTitle').textContent = c.name + ' — ' + ['1er', '2e', '3e'][term - 1] + ' trimestre — classement complet (' + rows.length + ' élèves)';
  if (!rows.length) { $('statsWrap').innerHTML = '<p class="muted">Aucune note enregistrée pour ce trimestre.</p>'; return; }
  const classAvgs = {};
  rows.forEach((x) => x.rows.forEach((r) => { if (r.note !== null) (classAvgs[r.name] = classAvgs[r.name] || []).push(r.note); }));
  Object.keys(classAvgs).forEach((k) => { classAvgs[k] = round(mean(classAvgs[k])); });

  const top = rows[0].general;
  $('statsWrap').innerHTML = `
    <p><b>Moyenne du 1er :</b> ${fmt2(top)} &nbsp;·&nbsp; <b>Effectif :</b> ${rows.length}</p>
    <table class="table">
      <thead><tr><th>Rang</th><th>Élève</th><th>Matricule</th><th>Moyenne</th><th>Mention</th></tr></thead>
      <tbody>` + rows.map((x, i) => `
        <tr><td><b>${i + 1}</b></td><td>${esc(x.st.last_name)} ${esc(x.st.first_name)}</td><td>${esc(x.st.matricule || '—')}</td><td><b>${fmt2(x.general)}</b></td><td>${mention(x.general, DEFAULT_MENTIONS)}</td></tr>`).join('') + `
      </tbody></table>
    <h3 style="margin-top:16px">Moyennes de classe par matière</h3>
    <table class="table"><thead><tr><th>Matière</th><th>Coef.</th><th>Moy. classe</th></tr></thead><tbody>` +
    (c.subjects || []).map((s) => `<tr><td>${esc(s.name)}</td><td>${s.coefficient || 1}</td><td><b>${classAvgs[s.name] !== undefined ? fmt2(classAvgs[s.name]) : '—'}</b></td></tr>`).join('') + `
    </tbody></table>`;
}
$('statsClass').addEventListener('change', renderStats);
$('statsTerm').addEventListener('change', renderStats);

$('statsPdfBtn').addEventListener('click', () => {
  const table = $('statsWrap').querySelector('table');
  if (!table) return alert('Affichez d\'abord le classement.');
  const w = window.open('', '_blank', 'width=800,height=700');
  if (!w) return alert('Autorisez les fenêtres pop-up.');
  w.document.write(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Classement</title><style>
    body { font-family: Arial, sans-serif; padding: 20px; color: #000; }
    h2 { text-align: center; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #000; padding: 5px 8px; text-align: left; }
    th { background: #eee; }
    @media print { body { padding: 0; } }
  </style></head><body><h2>${esc($('statsTitle').textContent)}</h2>${table.outerHTML}</body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 500);
});

$('statsCsvBtn').addEventListener('click', () => {
  const table = $('statsWrap').querySelector('table');
  if (!table) return alert('Affichez d\'abord le classement.');
  const lines = [...table.querySelectorAll('tr')].map((tr) =>
    [...tr.querySelectorAll('th,td')].map((c) => '"' + String(c.textContent).trim().replace(/"/g, '""') + '"').join(';')
  );
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'classement.csv';
  a.click();
  URL.revokeObjectURL(a.href);
});

/* ================== PARAMÈTRES ================== */
function renderSettings() {
  if (!account) return;
  const s = account;
  $('setName').value = s.school_name || '';
  $('setDirector').value = s.director_name || '';
  $('setPhone').value = s.phone || '';
  $('setCity').value = s.city || '';
  $('setCountry').value = s.country || '';
  $('setAddress').value = s.address || '';
  $('setMotto').value = s.motto || '';
  $('setYear').value = s.academic_year || '';
}
$('saveSettingsBtn').addEventListener('click', async () => {
  const res = await api('settings/save', {
    school_name: $('setName').value.trim(),
    director_name: $('setDirector').value.trim(),
    phone: $('setPhone').value.trim(),
    city: $('setCity').value.trim(),
    country: $('setCountry').value.trim(),
    address: $('setAddress').value.trim(),
    motto: $('setMotto').value.trim(),
    academic_year: $('setYear').value.trim()
  });
  if (!res.ok) return alert(res.error);
  account.school_name = $('setName').value.trim();
  $('sideSchool').textContent = account.school_name;
  alert('Paramètres enregistrés.');
});
$('changePwdBtn').addEventListener('click', async () => {
  const current = $('pwdCurrent').value;
  const next = $('pwdNext').value;
  if (!current || next.length < 4) return alert('Entrez votre mot de passe actuel et un nouveau mot de passe (4+ caractères).');
  const res = await api('password', { current, next });
  if (!res.ok) return alert(res.error);
  $('pwdCurrent').value = ''; $('pwdNext').value = '';
  alert('Mot de passe changé.');
});

/* ================== ABONNEMENT (école) ================== */
function fmtAmount(n) { return (n || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' FCFA'; }
function fmtDateFr(s) { if (!s) return '—'; const d = new Date(String(s).slice(0, 10) + 'T00:00:00'); return isNaN(d) ? s : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }); }

function fillSubFields() {
  if (!sub) return;
  const amt = fmtAmount(sub.amount);
  ['payAmount', 'expAmount'].forEach((id) => { const el = $(id); if (el) el.textContent = amt; });
  ['payPhone', 'expPhone'].forEach((id) => { const el = $(id); if (el) el.textContent = sub.phone || '061916889'; });
  ['payOps', 'expOps'].forEach((id) => { const el = $(id); if (el) el.textContent = sub.operators || 'MTN Money, Airtel Money'; });
  const amtInp = $('payAmt'); if (amtInp && !amtInp.value) amtInp.value = sub.amount || 25000;
  const expAmtInp = $('expAmt'); if (expAmtInp && !expAmtInp.value) expAmtInp.value = sub.amount || 25000;
}

function renderSubscription() {
  if (!sub) return;
  fillSubFields();
  const expired = sub.expired;
  const days = sub.paid_until ? Math.ceil((new Date(sub.paid_until + 'T00:00:00Z') - new Date()) / 86400000) : null;
  $('subStatus').innerHTML = `
    <div class="sub-status">
      <div class="sub-box ${expired ? 'sub-exp' : 'sub-ok'}"><span>Statut</span><b>${expired ? '⛔ Expiré' : '✅ Actif'}</b></div>
      <div class="sub-box"><span>Valable jusqu'au</span><b>${fmtDateFr(sub.paid_until)}</b></div>
      <div class="sub-box"><span>Paiement mensuel</span><b>${fmtAmount(sub.amount)}</b></div>
      <div class="sub-box"><span>Envoyer l'argent à</span><b>${esc(sub.phone || '061916889')}</b></div>
      <div class="sub-box"><span>Opérateurs</span><b>${esc(sub.operators || 'MTN Money, Airtel Money')}</b></div>
      ${expired ? '<div class="sub-box sub-exp"><span>Vos accès sont suspendus</span><b>⛔ Payez pour continuer</b></div>' : ''}
    </div>
    ${!expired && days !== null ? '<p class="hint" style="margin-top:10px">Votre prochain paiement est attendu le <b>' + fmtDateFr(sub.paid_until) + '</b>' + (days < 5 ? ' — pensez à payer avant cette date.' : '.') + '</p>' : ''}`;
  if (sub.last_payment) {
    $('payMsg').innerHTML = 'Dernier paiement déclaré : <b>' + esc(sub.last_payment.reference) + '</b> (' + esc(sub.last_payment.operator) + ') — statut : <b>' + esc(sub.last_payment.status) + '</b>.';
  }
}

function showExpired() {
  fillSubFields();
  $('expiredText').textContent = 'Votre abonnement a expiré le ' + fmtDateFr(sub && sub.paid_until) + '. Pour continuer à utiliser Bigo School, payez puis déclarez votre paiement ci-dessous. Votre accès sera rétabli automatiquement dès validation par le Créateur.';
  $('expiredOverlay').classList.remove('hidden');
  $('expMsg').textContent = '';
}

async function submitPayment(refInp, opInp, amtInp, msgEl, done) {
  const reference = $(refInp).value.trim();
  if (!reference) { msg($(msgEl), 'Entrez le numéro de la transaction reçue après votre paiement.', false); return; }
  msg($(msgEl), 'Enregistrement...', true);
  const res = await api('payments/submit', { reference, operator: $(opInp).value, amount: $(amtInp).value, phone: $('payPhoneInp') ? $('payPhoneInp').value.trim() : '' });
  if (!res.ok) return msg($(msgEl), res.error, false);
  msg($(msgEl), '✅ ' + (res.message || 'Paiement enregistré, en attente de validation.'), true);
  if (done) done();
}
$('paySubmitBtn').addEventListener('click', () => submitPayment('payRef', 'payOp', 'payAmt', 'payMsg'));
$('expPayBtn').addEventListener('click', () => submitPayment('expRef', 'expOp', 'expAmt', 'expMsg', () => { $('expRef').value = ''; }));
$('expLogoutBtn').addEventListener('click', () => { localStorage.removeItem('web_token'); token = ''; account = null; sub = null; showAuth(); });

/* ================== ESPACE CRÉATEUR ================== */
$('openCreatorBtn').addEventListener('click', () => {
  $('authScreen').classList.add('hidden');
  $('creatorScreen').classList.remove('hidden');
  msg($('creatorMsg'), '', true);
});
$('creatorBackBtn').addEventListener('click', () => {
  $('creatorScreen').classList.add('hidden');
  $('authScreen').classList.remove('hidden');
});

document.querySelectorAll('[data-ctab]').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('[data-ctab]').forEach((x) => x.classList.remove('active'));
  b.classList.add('active');
  ['schools', 'payments', 'csettings'].forEach((t) => $('ctab-' + t).classList.toggle('hidden', t !== b.dataset.ctab));
  if (b.dataset.ctab === 'schools') loadCreatorSchools();
  if (b.dataset.ctab === 'payments') loadCreatorPayments();
  if (b.dataset.ctab === 'csettings') loadCreatorSettings();
}));

$('creatorLoginBtn').addEventListener('click', async () => {
  msg($('creatorMsg'), '', true);
  const res = await api('creator/login', { password: $('creatorPwd').value });
  if (!res.ok) return msg($('creatorMsg'), res.error, false);
  creatorToken = res.token;
  $('creatorLoginBox').classList.add('hidden');
  $('creatorDash').classList.remove('hidden');
  loadCreatorSchools();
});

async function creatorApi(route, body) {
  return api(route, Object.assign({ token: creatorToken }, body || {}));
}
function cmsg(el, text, ok) { const e = $(el); if (e) { e.textContent = text || ''; e.className = 'msg ' + (ok ? 'ok' : 'err'); } }

async function loadCreatorSchools() {
  const res = await creatorApi('creator/schools');
  if (!res.ok) { cmsg('creatorMsg', res.error, false); return; }
  const rows = res.schools || [];
  $('creatorSchoolsWrap').innerHTML = `
    <p class="muted" style="margin-top:0">${rows.length} école(s) inscrite(s) — le montant de l'abonnement : <b>${fmtAmount((res.settings || {}).amount_monthly)}</b>.</p>
    <table class="table"><thead><tr>
      <th>École</th><th>Directeur</th><th>Téléphone</th><th>Ville</th><th>Clé</th><th>Mot de passe</th><th>Inscrite le</th><th>Dernière connexion</th><th>Paiement</th><th>Statut</th><th class="ta-r">Actions</th>
    </tr></thead><tbody>` +
    rows.map((s) => `<tr>
      <td><b>${esc(s.school_name)}</b>${s.app ? ' <span class="pill" style="background:#e0e7ff;color:#4338ca">App</span>' : ''}<br><small class="muted">${esc(s.academic_year || '')}</small></td>
      <td>${esc(s.director_name || '—')}</td>
      <td>${esc(s.phone || '—')}</td>
      <td>${esc(s.city || '—')}</td>
      <td style="font-size:11px">${esc(s.school_key)}</td>
      <td style="font-size:11px;white-space:nowrap"><code id="pw${s.school_key}" data-pw="${esc(s.password || '')}">${s.password ? '••••••' : '—'}</code>${s.password ? ' <button class="btn" onclick="togglePw(this)">👁</button>' : ''}</td>
      <td>${fmtDateFr((s.created_at || '').slice(0, 10))}</td>
      <td>${fmtDateFr((s.last_login || '').slice(0, 10))}</td>
      <td>${s.paid_until ? fmtDateFr(s.paid_until) : '—'}</td>
      <td>${s.disabled ? '<span class="pill bad">Désactivée</span>' : (s.expired ? '<span class="pill bad">Expirée</span>' : '<span class="pill ok">Active</span>')}</td>
      <td class="ta-r" style="white-space:nowrap">
        <button class="btn" onclick="cResetPwd('${s.school_key}')">🔑 Mot de passe</button>
        <button class="btn" onclick="cChangeKey('${s.school_key}')">🔁 Clé</button>
        <button class="btn" onclick="cExtend('${s.school_key}')">➕ Prolonger</button>
      </td>
    </tr>`).join('') || '<tr><td colspan="11" class="muted" style="text-align:center;padding:24px">Aucune école inscrite pour le moment.</td></tr>' +
    `</tbody></table>`;
}

function togglePw(btn) {
  const code = btn.previousElementSibling;
  if (!code || !code.dataset.pw) return;
  code.textContent = code.textContent === '••••••' ? code.dataset.pw : '••••••';
}

async function cResetPwd(key) {
  const pw = prompt('Nouveau mot de passe pour ' + key + ' (4 caractères minimum) :');
  if (!pw) return;
  const res = await creatorApi('creator/schools/password', { school_key: key, password: pw });
  alert(res.ok ? '✅ ' + res.message : '❌ ' + res.error);
}
async function cChangeKey(key) {
  const nk = prompt('Nouvelle clé d\'accès (commence par "bs", ex : bs4f3a9c2d1e8) :');
  if (!nk) return;
  const res = await creatorApi('creator/schools/key', { school_key: key, new_key: nk.trim() });
  alert(res.ok ? '✅ ' + res.message : '❌ ' + res.error);
  loadCreatorSchools();
}
async function cExtend(key) {
  const m = prompt('Prolonger l\'accès de ' + key + ' de combien de mois ? (1 = jusqu\'au 17 du mois prochain)');
  if (!m) return;
  const res = await creatorApi('creator/schools/extend', { school_key: key, months: parseInt(m, 10) });
  alert(res.ok ? '✅ ' + res.message : '❌ ' + res.error);
  loadCreatorSchools();
}

async function loadCreatorPayments() {
  const res = await creatorApi('creator/payments');
  if (!res.ok) { cmsg('creatorMsg', res.error, false); return; }
  const rows = res.payments || [];
  $('creatorPayWrap').innerHTML = `<table class="table"><thead><tr>
    <th>Date</th><th>École</th><th>Référence</th><th>Opérateur</th><th>Montant</th><th>Statut</th><th class="ta-r">Action</th>
  </tr></thead><tbody>` +
    rows.map((p) => `<tr>
      <td>${fmtDateFr((p.created_at || '').slice(0, 10))}</td>
      <td><b>${esc(p.school_name)}</b></td>
      <td>${esc(p.reference)}</td>
      <td>${esc(p.operator)}</td>
      <td>${fmtAmount(p.amount)}</td>
      <td>${p.status === 'validated' ? '<span class="pill ok">Validé</span>' : p.status === 'rejected' ? '<span class="pill bad">Rejeté</span>' : '<span class="pill" style="background:#fef3c7;color:#92400e">En attente</span>'}</td>
      <td class="ta-r" style="white-space:nowrap">${p.status === 'pending' ? `
        <button class="btn" style="background:var(--ok);border-color:var(--ok);color:#fff" onclick="cValidate('${p.payment_id}')">✔ Valider</button>
        <button class="btn" onclick="cReject('${p.payment_id}')">✖ Rejeter</button>` : ''}</td>
    </tr>`).join('') || '<tr><td colspan="7" class="muted" style="text-align:center;padding:24px">Aucun paiement déclaré.</td></tr>' +
    `</tbody></table>`;
}
async function cValidate(id) {
  if (!confirm('Valider ce paiement ? L\'accès de l\'école sera prolongé d\'un mois.')) return;
  const res = await creatorApi('creator/payments/validate', { payment_id: id });
  alert(res.ok ? '✅ ' + res.message : '❌ ' + res.error);
  loadCreatorPayments();
}
async function cReject(id) {
  if (!confirm('Rejeter ce paiement ?')) return;
  await creatorApi('creator/payments/reject', { payment_id: id });
  loadCreatorPayments();
}

async function loadCreatorSettings() {
  const res = await creatorApi('creator/settings');
  if (!res.ok) return;
  const s = res.settings || {};
  $('setAmount').value = s.amount_monthly || 25000;
  $('setPhone').value = s.phone || '';
  $('setOperators').value = s.operators || '';
}
$('setSaveBtn').addEventListener('click', async () => {
  const res = await creatorApi('creator/settings/save', {
    amount_monthly: $('setAmount').value,
    phone: $('setPhone').value.trim(),
    operators: $('setOperators').value.trim()
  });
  alert(res.ok ? '✅ Réglages enregistrés. Ils s\'appliquent immédiatement (montant, numéro, opérateurs).' : '❌ ' + res.error);
});

/* ================== DÉMARRAGE ================== */
(async function init() {
  setupAfricaSelects();
  const detBtn = $('detectLocBtn');
  if (detBtn) detBtn.addEventListener('click', detectUserLocation);
  if (token) {
    const res = await api('settings');
    if (res.ok && res.account) { account = res.account; await enterApp(); return; }
    localStorage.removeItem('web_token'); token = '';
  }
  showAuth();
})();

/* ================== PRÉSENCES ================== */
async function renderPresences() {
  const sel = $('presClass');
  sel.innerHTML = classes.map((c) => `<option value="${esc(c.class_key)}">${esc(c.name)}</option>`).join('');
  if (!classes.length) { $('presWrap').innerHTML = '<p class="muted">Ajoutez d\'abord une classe.</p>'; return; }
  if (!$('presDate').value) $('presDate').value = new Date().toISOString().slice(0, 10);
  const key = sel.value || classes[0].class_key;
  const list = studentsInClass(key);
  if (!list.length) { $('presWrap').innerHTML = '<p class="muted">Aucun élève dans cette classe.</p>'; return; }
  const res = await api('attendance/list');
  const rows = (res.ok && res.rows) ? res.rows : [];
  const found = rows.find((r) => r.class_key === key && r.date === $('presDate').value);
  const map = {};
  (found ? found.data : []).forEach((d) => { map[d.student_key] = !!d.present; });
  $('presWrap').innerHTML = `<table class="table"><thead><tr>
    <th>#</th><th>Élève</th><th>Matricule</th><th class="ta-c">Présent</th><th class="ta-c">Absent</th>
  </tr></thead><tbody>` + list.map((s, i) => `
    <tr>
      <td>${i + 1}</td>
      <td><b>${esc(s.last_name)}</b> ${esc(s.first_name)}</td>
      <td>${esc(s.matricule || '—')}</td>
      <td class="ta-c"><input type="radio" name="pres-${s.student_key}" value="1" ${map[s.student_key] !== false ? 'checked' : ''}></td>
      <td class="ta-c"><input type="radio" name="pres-${s.student_key}" value="0" ${map[s.student_key] === false ? 'checked' : ''}></td>
    </tr>`).join('') + `</tbody></table>
    <p class="hint">${list.length} élève(s) — présence comptée pour le ${$('presDate').value}.</p>`;
}
$('savePresBtn').addEventListener('click', async () => {
  const class_key = $('presClass').value;
  const date = $('presDate').value;
  if (!class_key || !date) return alert('Choisissez une classe et une date.');
  const data = studentsInClass(class_key).map((s) => {
    const checked = document.querySelector(`input[name="pres-${s.student_key}"]:checked`);
    return { student_key: s.student_key, present: checked ? checked.value !== '0' : true };
  });
  const res = await api('attendance/save', { class_key, date, data });
  alert(res.ok ? '✅ Présences enregistrées.' : '❌ ' + res.error);
  renderPresences();
});
$('presClass').addEventListener('change', renderPresences);
$('presDate').addEventListener('change', renderPresences);

/* ================== ANNONCES ================== */
async function renderAnnonces() {
  const res = await api('announcements/list');
  const list = (res.ok && res.announcements) ? res.announcements : [];
  $('annList').innerHTML = list.length ? list.map((a) => `
    <div class="ann">
      <div class="ann-head">
        <b>${esc(a.title)}</b>
        <span class="muted">${fmtDateFr((a.created_at || '').slice(0, 10))}${a.author ? ' · ' + esc(a.author) : ''}</span>
        <button class="btn" onclick="annDelete(${a.id})" title="Supprimer">🗑</button>
      </div>
      <p>${esc(a.body)}</p>
    </div>`).join('') : '<p class="muted">Aucune annonce pour le moment.</p>';
}
$('annAddBtn').addEventListener('click', async () => {
  const title = $('annTitle').value.trim();
  const body = $('annBody').value.trim();
  const author = $('annAuthor').value.trim();
  if (!title || !body) return msg($('annMsg'), 'Titre et contenu obligatoires.', false);
  const res = await api('announcements/add', { title, body, author });
  msg($('annMsg'), res.ok ? '✅ ' + (res.message || 'Annonce publiée.') : '❌ ' + res.error, res.ok);
  if (res.ok) { $('annTitle').value = ''; $('annBody').value = ''; $('annAuthor').value = ''; renderAnnonces(); }
});
async function annDelete(id) {
  if (!confirm('Supprimer cette annonce ?')) return;
  const res = await api('announcements/delete', { id });
  alert(res.ok ? '✅ Annonce supprimée.' : '❌ ' + res.error);
  renderAnnonces();
}

/* ================== ACCÈS ================== */
async function renderAcces() {
  const res = await api('users/list');
  const list = (res.ok && res.users) ? res.users : [];
  $('accBody').innerHTML = list.map((u) => `
    <tr>
      <td><b>${esc(u.username)}</b></td>
      <td>${esc(u.role)}</td>
      <td>${u.active ? '<span class="pill ok">Actif</span>' : '<span class="pill bad">Bloqué</span>'}</td>
      <td class="ta-r" style="white-space:nowrap">
        <button class="btn" onclick="accToggle(${u.id}, ${!!u.active})">${u.active ? '🔒 Bloquer' : '🔓 Débloquer'}</button>
        <button class="btn" onclick="accReset(${u.id})">🔑 Réinitialiser</button>
        <button class="btn" onclick="accDelete(${u.id})">🗑</button>
      </td>
    </tr>`).join('') || '<tr><td colspan="4" class="muted" style="text-align:center;padding:24px">Aucun utilisateur supplémentaire. Le compte Directeur reste actif.</td></tr>';
}
$('accAddBtn').addEventListener('click', async () => {
  const username = $('accUser').value.trim();
  const password = $('accPwd').value;
  const role = $('accRole').value;
  if (!username || password.length < 4) return msg($('accMsg'), 'Nom et mot de passe (4+ caractères) obligatoires.', false);
  const res = await api('users/add', { username, password, role });
  msg($('accMsg'), res.ok ? '✅ ' + (res.message || 'Accès créé.') : '❌ ' + res.error, res.ok);
  if (res.ok) { $('accUser').value = ''; $('accPwd').value = ''; renderAcces(); }
});
async function accToggle(id, active) { await api('users/update', { id, active: !active }); renderAcces(); }
async function accReset(id) {
  const pw = prompt('Nouveau mot de passe (4+ caractères) :');
  if (!pw) return;
  const res = await api('users/update', { id, password: pw });
  alert(res.ok ? '✅ Mot de passe réinitialisé.' : '❌ ' + res.error);
}
async function accDelete(id) {
  if (!confirm('Supprimer cet utilisateur ?')) return;
  const res = await api('users/delete', { id });
  alert(res.ok ? '✅ Utilisateur supprimé.' : '❌ ' + res.error);
  renderAcces();
}

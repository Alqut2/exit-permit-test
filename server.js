// تصريح خروج من المنزل — سيرفر بسيط (Express + ملف JSON)
// المالك بيتعرف عليه من IP أو كوكي المالك أو رابط الدخول السري.
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'db.json');

const COOKIE_PARTY = 'ep_party';
const COOKIE_OWNER = 'ep_owner';
const COOKIE_UID = 'ep_uid';
const COOKIE_PARTNER = 'ep_partner';

// مفتاح الدخول السري (رابط مش موجود في أي مكان في الموقع)
const GATE_KEY = (process.env.GATE_KEY || '665e247380bddf511ba3').trim();

// عناوين المالك: من متغيّر بيئة OWNER_IPS (مفصولة بفاصلة) + اللي محفوظ في الداتا
const ENV_OWNER_IPS = (process.env.OWNER_IPS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '4mb' }));
app.use(express.static(path.join(__dirname, 'public')));

/* ---------- التخزين ---------- */
// الطلبات بتتحفظ في Upstash Redis (REST) عشان تفضل موجودة بعد النوم والريستارت.
// لو المتغيّرات مش موجودة (تشغيل محلي) بنرجع لملف data/db.json.
const STORE_URL = (process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
const STORE_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || '';
const STORE_KEY = (process.env.STORE_KEY || 'exit-permit:db').trim();
const storeEnabled = !!(STORE_URL && STORE_TOKEN);
const STORE_TIMEOUT_MS = 9000;
const CACHE_MS = 3000;

let DB = null;
let lastSync = 0;
let storeError = null;

function emptyDb() {
  return { requests: [], ownerIps: [], partnerUids: [], partnerDevices: [], partnerToken: '' };
}

function normalizeDb(raw) {
  const d = raw || {};
  return {
    requests: Array.isArray(d.requests) ? d.requests : (Array.isArray(d) ? d : []),
    ownerIps: Array.isArray(d.ownerIps) ? d.ownerIps : [],
    partnerUids: Array.isArray(d.partnerUids) ? d.partnerUids : [],
    partnerDevices: Array.isArray(d.partnerDevices) ? d.partnerDevices : [],
    partnerToken: typeof d.partnerToken === 'string' ? d.partnerToken : ''
  };
}

function readFileDb() {
  try {
    return normalizeDb(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')));
  } catch (e) {
    return null;
  }
}

function writeFileDb(db) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
}

async function storeCmd(cmd) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), STORE_TIMEOUT_MS);
  try {
    const r = await fetch(STORE_URL, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + STORE_TOKEN,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(cmd),
      signal: ctrl.signal
    });
    if (!r.ok) throw new Error('store HTTP ' + r.status);
    const j = await r.json();
    if (j && j.error) throw new Error('store error: ' + j.error);
    return j ? j.result : null;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('store timeout');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function storeRead() {
  const raw = await storeCmd(['GET', STORE_KEY]);
  if (!raw) return null;
  return normalizeDb(JSON.parse(raw));
}

async function storeWrite(db) {
  const res = await storeCmd(['SET', STORE_KEY, JSON.stringify(db)]);
  if (res !== 'OK') throw new Error('store SET failed');
}

// بنقرا من المخزن قبل كل عملية (بكاش قصير جدًا) عشان أي نسخة جديدة تلاقي أحدث داتا
async function refreshDb() {
  if (!storeEnabled) {
    if (!DB) DB = readFileDb() || emptyDb();
    return DB;
  }
  if (DB && Date.now() - lastSync < CACHE_MS) return DB;
  try {
    const fromStore = await storeRead();
    DB = fromStore || emptyDb();
    lastSync = Date.now();
    storeError = null;
    return DB;
  } catch (e) {
    storeError = e;
    throw e;
  }
}

function loadDb() {
  return DB || emptyDb();
}

async function saveDb(db) {
  DB = db;
  lastSync = Date.now();
  if (storeEnabled) {
    try {
      await storeWrite(db);
      storeError = null;
    } catch (e) {
      storeError = e;
      throw e;
    }
    return;
  }
  writeFileDb(db);
}

async function initDb() {
  if (!storeEnabled) {
    DB = readFileDb() || emptyDb();
    if (!DB.partnerToken) {
      DB.partnerToken = crypto.randomBytes(18).toString('hex');
      writeFileDb(DB);
    }
    console.log('التخزين: ملف محلي (data/db.json)');
    return;
  }
  try {
    const fromStore = await storeRead();
    if (fromStore) {
      DB = fromStore;
    } else {
      const local = readFileDb();
      DB = local || emptyDb();
      await storeWrite(DB);
      if (local && local.requests.length) {
        console.log('اتنقل ' + local.requests.length + ' طلب من الملف للمخزن');
      }
    }
    if (!DB.partnerToken) {
      DB.partnerToken = crypto.randomBytes(18).toString('hex');
      await storeWrite(DB);
    }
    lastSync = Date.now();
    console.log('التخزين: Upstash Redis');
  } catch (e) {
    storeError = e;
    DB = readFileDb() || emptyDb();
    console.error('فشل الاتصال بالمخزن: ' + e.message);
  }
}

// كل راوت بيتنادى بعد التأكد إن الداتا محدثة، ولو المخزن وقع بنقول للمستخدم بصراحة
function guard(handler) {
  return async (req, res) => {
    try {
      await refreshDb();
    } catch (e) {
      return res.status(503).json({
        error: 'المخزن مش متاح دلوقتي — الطلب ما اتحفظش. جرّب تاني بعد شوية.',
        offline: true
      });
    }
    try {
      await handler(req, res);
    } catch (e) {
      console.error('خطأ في الطلب: ' + e.message);
      if (!res.headersSent) {
        res.status(503).json({
          error: 'المخزن مش متاح دلوقتي — الطلب ما اتحفظش. جرّب تاني بعد شوية.',
          offline: true
        });
      }
    }
  };
}

/* ---------- أدوات ---------- */

function makeId() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let s = '';
  for (let i = 0; i < 6; i++) s += alphabet[bytes[i] % alphabet.length];
  return s;
}

function clean(v, max) {
  if (typeof v !== 'string') return '';
  return v.replace(/\s+/g, ' ').trim().slice(0, max || 300);
}

function cleanSignature(v) {
  if (typeof v !== 'string') return '';
  if (!v.startsWith('data:image/png;base64,')) return '';
  if (v.length > 900000) return '';
  return v;
}

function cleanPermit(p) {
  p = p || {};
  return {
    day: clean(p.day, 20),
    dd: clean(p.dd, 2),
    mm: clean(p.mm, 2),
    year: '2027',
    fromTime: clean(p.fromTime, 20),
    toTime: clean(p.toTime, 20),
    reason: clean(p.reason, 600)
  };
}

function isPrivateIp(ip) {
  if (!ip) return true;
  const v = ip.replace(/^::ffff:/, '');
  if (v === '::1' || v === 'localhost') return true;
  if (/^127\./.test(v)) return true;
  if (/^10\./.test(v)) return true;
  if (/^192\.168\./.test(v)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(v)) return true;
  return false;
}

function clientIp(req) {
  // آخر عنوان في السلسلة هو اللي حطه بروكسي الاستضافة (Render)، والباقي ممكن يكون متزوّر
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.length) {
    const parts = xff.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  const parts = raw.split(';').map((p) => p.trim());
  for (const p of parts) {
    const i = p.indexOf('=');
    if (i > -1 && p.slice(0, i) === name) return decodeURIComponent(p.slice(i + 1));
  }
  return '';
}

function setOwnerCookies(res) {
  res.cookie(COOKIE_OWNER, '1', {
    maxAge: 1000 * 60 * 60 * 24 * 365,
    httpOnly: true,
    sameSite: 'lax'
  });
  res.cookie(COOKIE_PARTY, 'a', {
    maxAge: 1000 * 60 * 60 * 24 * 365,
    httpOnly: false,
    sameSite: 'lax'
  });
}

// بصمة الجهاز: الـ IP + نوع المتصفح — بتفضل ثابتة لو الكوكيز اتمسحت
function deviceKey(req) {
  const ip = clientIp(req);
  const ua = req.headers['user-agent'] || '';
  return crypto.createHash('sha256').update(ip + '|' + ua).digest('hex').slice(0, 20);
}

// يعرف مين اللي داخل: المالك (IP أو كوكي أو رابط سري)، أو الطرف التاني (رابط الدعوة)، أو زائر
async function identify(req, res) {
  const db = loadDb();
  const ip = clientIp(req);
  const usableIp = !!ip && ip !== 'unknown' && !isPrivateIp(ip);

  // معرّف ثابت لصاحب الجهاز
  let uid = readCookie(req, COOKIE_UID);
  if (!/^[a-f0-9]{10,24}$/.test(uid || '')) uid = crypto.randomBytes(8).toString('hex');
  res.cookie(COOKIE_UID, uid, {
    maxAge: 1000 * 60 * 60 * 24 * 365,
    httpOnly: true,
    sameSite: 'lax'
  });

  let role = 'guest';
  let via = '';

  if (readCookie(req, COOKIE_OWNER) === '1') { role = 'owner'; via = 'owner-cookie'; }
  else if (readCookie(req, COOKIE_PARTY) === 'a') { role = 'owner'; via = 'legacy-cookie'; }
  else if (usableIp && (ENV_OWNER_IPS.includes(ip) || db.ownerIps.includes(ip))) { role = 'owner'; via = 'ip'; }

  if (role === 'owner') {
    setOwnerCookies(res);
    // نحفظ الـ IP بتاعه أول ما يتعرف عليه بالكوكي القديم (تليفونه) — القائمة بتكبر لوحدها
    if (via === 'legacy-cookie' && usableIp && !db.ownerIps.includes(ip)) {
      db.ownerIps.push(ip);
      try { await saveDb(db); } catch (e) { /* مش هنوقف الصفحة عشان تسجيل الـ IP */ }
    }
  }

  // الطرف التاني: مربوط برابط الدعوة (كوكي الجهاز أو بصمة الجهاز نفسها)
  if (role !== 'owner') {
    const isPartner =
      (readCookie(req, COOKIE_PARTNER) === '1' && db.partnerUids.includes(uid)) ||
      db.partnerDevices.includes(deviceKey(req));
    if (isPartner) {
      role = 'partner';
      res.cookie(COOKIE_PARTNER, '1', {
        maxAge: 1000 * 60 * 60 * 24 * 365,
        httpOnly: true,
        sameSite: 'lax'
      });
    } else {
      role = 'guest';
    }
  }

  return { db, ip, uid, role, owner: role === 'owner' };
}

function isPartyRole(role) {
  return role === 'owner' || role === 'partner';
}

// الطرفين بيشوفوا طلبات بعض. الزائر بيشوف طلبه هو بس.
function canSee(role, uid, item) {
  if (isPartyRole(role)) return item.requester.party === 'owner' || item.requester.party === 'partner';
  return item.requester.uid === uid;
}

/* ---------- الهوية ---------- */

app.get('/api/me', guard(async (req, res) => {
  const { role, uid } = await identify(req, res);
  res.json({
    role,
    uid,
    isOwner: role === 'owner',
    isPartner: role === 'partner',
    isGuest: role === 'guest'
  });
}));

app.get('/api/health', guard(async (req, res) => {
  res.json({ ok: !storeError, store: storeEnabled ? 'upstash' : 'file', error: storeError ? storeError.message : null });
}));

/* ---------- رابط دعوة الطرف التاني ---------- */

app.get('/join/:token', guard(async (req, res) => {
  const db = loadDb();
  if (!db.partnerToken || req.params.token !== db.partnerToken) {
    return res.status(404).send('Not found');
  }

  let uid = readCookie(req, COOKIE_UID);
  if (!/^[a-f0-9]{10,24}$/.test(uid || '')) uid = crypto.randomBytes(8).toString('hex');
  res.cookie(COOKIE_UID, uid, {
    maxAge: 1000 * 60 * 60 * 24 * 365,
    httpOnly: true,
    sameSite: 'lax'
  });

  // أحدث جهاز يفتح الرابط هو الطرف التاني، واللي قبله بيرجع زائر
  db.partnerUids = [uid];
  db.partnerDevices = [deviceKey(req)];
  await saveDb(db);

  res.cookie(COOKIE_PARTNER, '1', {
    maxAge: 1000 * 60 * 60 * 24 * 365,
    httpOnly: true,
    sameSite: 'lax'
  });
  res.redirect('/');
}));

/* ---------- رابط الدخول السري للمالك ---------- */

app.get('/gate/:key', guard(async (req, res) => {
  if (req.params.key !== GATE_KEY) return res.status(404).send('Not found');
  const db = loadDb();
  if (req.query.reset === 'partner') {
    db.partnerUids = [];
    db.partnerDevices = [];
    await saveDb(db);
  }
  const ip = clientIp(req);
  if (ip && ip !== 'unknown' && !isPrivateIp(ip) && !db.ownerIps.includes(ip)) {
    db.ownerIps.push(ip);
    await saveDb(db);
  }
  setOwnerCookies(res);
  res.redirect('/');
}));

/* ---------- الطلبات ---------- */

app.post('/api/requests', guard(async (req, res) => {
  const { db, role, uid } = await identify(req, res);
  const b = req.body || {};

  const requester = {
    uid,
    party: role,
    name: clean(b.requester && b.requester.name, 60),
    signature: cleanSignature(b.requester && b.requester.signature)
  };
  if (!requester.name) return res.status(400).json({ error: 'اكتب اسمك الأول' });
  if (!requester.signature) return res.status(400).json({ error: 'لازم توقّع الأول' });

  const permit = cleanPermit(b.permit);
  if (!permit.reason) return res.status(400).json({ error: 'اكتب سبب الخروج' });

  const item = {
    id: makeId(),
    createdAt: new Date().toISOString(),
    status: 'pending',
    version: role === 'owner' ? 'B' : 'A',
    requester,
    approver: { role: null, name: '', signature: '' },
    permit,
    sealedAt: null,
    rejectNote: ''
  };
  db.requests.unshift(item);
  await saveDb(db);
  res.json({ ok: true, id: item.id, version: item.version });
}));

// المالك يشوف كل الطلبات. الطرف التاني يشوف طلباته هو بس.
app.get('/api/requests', guard(async (req, res) => {
  const { db, role, uid } = await identify(req, res);
  const list = db.requests.filter((r) => canSee(role, uid, r));
  res.json(list);
}));

app.get('/api/requests/:id', guard(async (req, res) => {
  const { db, role, uid } = await identify(req, res);
  const item = db.requests.find((r) => r.id === req.params.id.toUpperCase());
  if (!item || !canSee(role, uid, item)) {
    return res.status(404).json({ error: 'الطلب مش موجود' });
  }
  res.json(item);
}));

app.post('/api/requests/:id/approve', guard(async (req, res) => {
  const { db, role, uid } = await identify(req, res);
  if (!isPartyRole(role)) return res.status(403).json({ error: 'الموافقة للطرفين بس' });

  const item = db.requests.find((r) => r.id === req.params.id.toUpperCase());
  if (!item || !canSee(role, uid, item)) return res.status(404).json({ error: 'الطلب مش موجود' });
  if (item.status === 'approved') return res.status(409).json({ error: 'الطلب مختوم خلاص' });
  if (item.requester.uid === uid) return res.status(403).json({ error: 'مينفعش توافق على طلبك' });
  if (item.requester.party === role) return res.status(403).json({ error: 'الطلب ده مش للطرف التاني' });

  const b = req.body || {};
  const approver = {
    role,
    name: clean(b.approver && b.approver.name, 60),
    signature: cleanSignature(b.approver && b.approver.signature)
  };
  if (!approver.name) return res.status(400).json({ error: 'اكتب اسمك' });
  if (!approver.signature) return res.status(400).json({ error: 'لازم توقّع الأول' });

  item.approver = approver;
  item.status = 'approved';
  item.sealedAt = new Date().toISOString();
  await saveDb(db);
  res.json({ ok: true, item });
}));

app.post('/api/requests/:id/reject', guard(async (req, res) => {
  const { db, role, uid } = await identify(req, res);
  if (!isPartyRole(role)) return res.status(403).json({ error: 'الرفض للطرفين بس' });

  const item = db.requests.find((r) => r.id === req.params.id.toUpperCase());
  if (!item || !canSee(role, uid, item)) return res.status(404).json({ error: 'الطلب مش موجود' });
  if (item.requester.uid === uid) return res.status(403).json({ error: 'مينفعش ترفض طلبك' });
  if (item.requester.party === role) return res.status(403).json({ error: 'الطلب ده مش للطرف التاني' });

  item.status = 'rejected';
  item.rejectNote = clean(req.body && req.body.note, 200);
  await saveDb(db);
  res.json({ ok: true, item });
}));

// روابط قديمة
app.get('/admin', (req, res) => res.redirect('/'));
app.get('/r/:id', (req, res) => res.redirect('/?req=' + encodeURIComponent(req.params.id)));

initDb().then(() => {
  app.listen(PORT, () => {
    console.log('');
    console.log('  تصريح خروج من المنزل شغّال على:  http://localhost:' + PORT);
    console.log('');
  });
});

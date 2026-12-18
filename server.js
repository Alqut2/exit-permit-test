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

function loadDb() {
  try {
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return {
      requests: Array.isArray(raw.requests) ? raw.requests : (Array.isArray(raw) ? raw : []),
      ownerIps: Array.isArray(raw.ownerIps) ? raw.ownerIps : [],
      partnerUids: Array.isArray(raw.partnerUids) ? raw.partnerUids : []
    };
  } catch (e) {
    return { requests: [], ownerIps: [], partnerUids: [] };
  }
}

function saveDb(db) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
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

// يعرف مين اللي داخل: المالك (IP أو كوكي أو رابط سري)، أو الطرف التاني (أول جهاز غير المالك)، أو زائر
function identify(req, res) {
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
  else if (readCookie(req, COOKIE_PARTNER) === '1') { role = 'partner'; via = 'partner-cookie'; }
  else if (usableIp && (ENV_OWNER_IPS.includes(ip) || db.ownerIps.includes(ip))) { role = 'owner'; via = 'ip'; }

  if (role === 'owner') {
    setOwnerCookies(res);
    // نحفظ الـ IP بتاعه أول ما يتعرف عليه بالكوكي القديم (تليفونه) — القائمة بتكبر لوحدها
    if (via === 'legacy-cookie' && usableIp && !db.ownerIps.includes(ip)) {
      db.ownerIps.push(ip);
      saveDb(db);
    }
  } else if (role === 'partner') {
    if (!db.partnerUids.includes(uid)) {
      if (!db.partnerUids.length) { db.partnerUids.push(uid); saveDb(db); }
      else { role = 'guest'; via = 'partner-unknown'; }
    }
    if (role === 'partner') {
      res.cookie(COOKIE_PARTNER, '1', {
        maxAge: 1000 * 60 * 60 * 24 * 365,
        httpOnly: true,
        sameSite: 'lax'
      });
    }
  } else {
    // أول جهاز غير المالك بيبقى الطرف التاني
    if (!db.partnerUids.length) {
      db.partnerUids.push(uid);
      saveDb(db);
      role = 'partner';
      via = 'first-other';
      res.cookie(COOKIE_PARTNER, '1', {
        maxAge: 1000 * 60 * 60 * 24 * 365,
        httpOnly: true,
        sameSite: 'lax'
      });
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

app.get('/api/me', (req, res) => {
  const { role, uid } = identify(req, res);
  res.json({
    role,
    uid,
    isOwner: role === 'owner',
    isPartner: role === 'partner',
    isGuest: role === 'guest'
  });
});

/* ---------- رابط الدخول السري للمالك ---------- */

app.get('/gate/:key', (req, res) => {
  if (req.params.key !== GATE_KEY) return res.status(404).send('Not found');
  const db = loadDb();
  if (req.query.reset === 'partner') {
    db.partnerUids = [];
    saveDb(db);
  }
  const ip = clientIp(req);
  if (ip && ip !== 'unknown' && !isPrivateIp(ip) && !db.ownerIps.includes(ip)) {
    db.ownerIps.push(ip);
    saveDb(db);
  }
  setOwnerCookies(res);
  res.redirect('/');
});

/* ---------- الطلبات ---------- */

app.post('/api/requests', (req, res) => {
  const { db, role, uid } = identify(req, res);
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
  saveDb(db);
  res.json({ ok: true, id: item.id, version: item.version });
});

// المالك يشوف كل الطلبات. الطرف التاني يشوف طلباته هو بس.
app.get('/api/requests', (req, res) => {
  const { db, role, uid } = identify(req, res);
  const list = db.requests.filter((r) => canSee(role, uid, r));
  res.json(list);
});

app.get('/api/requests/:id', (req, res) => {
  const { db, role, uid } = identify(req, res);
  const item = db.requests.find((r) => r.id === req.params.id.toUpperCase());
  if (!item || !canSee(role, uid, item)) {
    return res.status(404).json({ error: 'الطلب مش موجود' });
  }
  res.json(item);
});

app.post('/api/requests/:id/approve', (req, res) => {
  const { db, role, uid } = identify(req, res);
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
  saveDb(db);
  res.json({ ok: true, item });
});

app.post('/api/requests/:id/reject', (req, res) => {
  const { db, role, uid } = identify(req, res);
  if (!isPartyRole(role)) return res.status(403).json({ error: 'الرفض للطرفين بس' });

  const item = db.requests.find((r) => r.id === req.params.id.toUpperCase());
  if (!item || !canSee(role, uid, item)) return res.status(404).json({ error: 'الطلب مش موجود' });
  if (item.requester.uid === uid) return res.status(403).json({ error: 'مينفعش ترفض طلبك' });
  if (item.requester.party === role) return res.status(403).json({ error: 'الطلب ده مش للطرف التاني' });

  item.status = 'rejected';
  item.rejectNote = clean(req.body && req.body.note, 200);
  saveDb(db);
  res.json({ ok: true, item });
});

// روابط قديمة
app.get('/admin', (req, res) => res.redirect('/'));
app.get('/r/:id', (req, res) => res.redirect('/?req=' + encodeURIComponent(req.params.id)));

app.listen(PORT, () => {
  console.log('');
  console.log('  تصريح خروج من المنزل شغّال على:  http://localhost:' + PORT);
  console.log('');
});

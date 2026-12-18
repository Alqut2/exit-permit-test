// تصريح خروج من المنزل — سيرفر محلي بسيط (Express + ملف JSON)
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'db.json');
const COOKIE = 'ep_party';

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
      parties: raw.parties && typeof raw.parties === 'object' ? raw.parties : {},
      names: { a: 'عبد الله', b: 'سلمى', ...(raw.names || {}) }
    };
  } catch (e) {
    return { requests: [], parties: {}, names: { a: 'عبد الله', b: 'سلمى' } };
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
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.length) return xff.split(',')[0].trim();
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

function isParty(v) {
  return v === 'a' || v === 'b' || /^guest-\d+$/.test(v || '');
}

// يعرف الطرف: الكوكي الأول، وبعده الـ IP، ولو جديد يسجّله
function identify(req, res) {
  const db = loadDb();
  const ip = clientIp(req);
  const cookieParty = readCookie(req, COOKIE);
  let party = null;

  const usableIp = ip && ip !== 'unknown' && !isPrivateIp(ip);

  if (isParty(cookieParty)) {
    party = cookieParty;
    if (usableIp && !db.parties[ip]) db.parties[ip] = party;
  } else if (usableIp && db.parties[ip]) {
    party = db.parties[ip];
  } else {
    const taken = Object.values(db.parties);
    if (!taken.includes('a')) party = 'a';
    else if (!taken.includes('b')) party = 'b';
    else {
      let n = 3;
      while (taken.includes('guest-' + n)) n++;
      party = 'guest-' + n;
    }
    if (usableIp) db.parties[ip] = party;
  }

  saveDb(db);
  res.cookie(COOKIE, party, {
    maxAge: 1000 * 60 * 60 * 24 * 365,
    httpOnly: false,
    sameSite: 'lax'
  });

  return { db, party, ip };
}

function partyName(db, party) {
  if (party === 'a') return db.names.a;
  if (party === 'b') return db.names.b;
  return 'زائر';
}

/* ---------- الهوية ---------- */

app.get('/api/me', (req, res) => {
  const { db, party } = identify(req, res);
  res.json({
    party,
    name: partyName(db, party),
    names: db.names,
    isGuest: party.startsWith('guest-')
  });
});

app.post('/api/names', (req, res) => {
  const { db } = identify(req, res);
  const b = req.body || {};
  db.names = {
    a: clean(b.a, 30) || db.names.a,
    b: clean(b.b, 30) || db.names.b
  };
  saveDb(db);
  res.json({ ok: true, names: db.names });
});

/* ---------- الطلبات ---------- */

app.post('/api/requests', (req, res) => {
  const { db, party } = identify(req, res);
  const b = req.body || {};

  const requester = {
    party,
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
    version: party === 'b' ? 'A' : 'B',
    requester,
    approver: { party: null, name: '', signature: '' },
    permit,
    sealedAt: null,
    rejectNote: ''
  };
  db.requests.unshift(item);
  saveDb(db);
  res.json({ ok: true, id: item.id, version: item.version });
});

app.get('/api/requests', (req, res) => {
  const { db, party } = identify(req, res);
  const guest = party.startsWith('guest-');
  const list = guest
    ? db.requests.filter((r) => r.requester.party === party)
    : db.requests;
  res.json(list);
});

app.get('/api/requests/:id', (req, res) => {
  const { db, party } = identify(req, res);
  const item = db.requests.find((r) => r.id === req.params.id.toUpperCase());
  if (!item) return res.status(404).json({ error: 'الطلب مش موجود' });
  if (party.startsWith('guest-') && item.requester.party !== party) {
    return res.status(404).json({ error: 'الطلب مش موجود' });
  }
  res.json(item);
});

app.post('/api/requests/:id/approve', (req, res) => {
  const { db, party } = identify(req, res);
  if (party.startsWith('guest-')) return res.status(403).json({ error: 'الزوار ميعرفوش يوافقوا' });

  const item = db.requests.find((r) => r.id === req.params.id.toUpperCase());
  if (!item) return res.status(404).json({ error: 'الطلب مش موجود' });
  if (item.status === 'approved') return res.status(409).json({ error: 'الطلب مختوم خلاص' });
  if (item.requester.party === party) return res.status(403).json({ error: 'مينفعش توافق على طلبك' });

  const b = req.body || {};
  const approver = {
    party,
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
  const { db, party } = identify(req, res);
  if (party.startsWith('guest-')) return res.status(403).json({ error: 'الزوار ميعرفوش يوافقوا' });

  const item = db.requests.find((r) => r.id === req.params.id.toUpperCase());
  if (!item) return res.status(404).json({ error: 'الطلب مش موجود' });
  if (item.requester.party === party) return res.status(403).json({ error: 'مينفعش ترفض طلبك' });

  item.status = 'rejected';
  item.rejectNote = clean(req.body && req.body.note, 200);
  saveDb(db);
  res.json({ ok: true, item });
});

// روابط قديمة
app.get('/admin', (req, res) => res.redirect('/#list'));
app.get('/r/:id', (req, res) => res.redirect('/?req=' + encodeURIComponent(req.params.id)));

app.listen(PORT, () => {
  console.log('');
  console.log('  تصريح خروج من المنزل شغّال على:  http://localhost:' + PORT);
  console.log('');
});

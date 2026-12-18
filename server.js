// تصريح خروج من المنزل — سيرفر محلي بسيط (Express + ملف JSON)
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'requests.json');

const app = express();
app.use(express.json({ limit: '4mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function loadAll() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (e) {
    return [];
  }
}

function saveAll(list) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
}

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

// ---------- إرسال طلب ----------
app.post('/api/requests', (req, res) => {
  const b = req.body || {};
  const party = b.party === 'b' ? 'b' : 'a';
  const version = party === 'b' ? 'A' : 'B';
  const requester = {
    party,
    name: clean(b.requester && b.requester.name, 60),
    signature: cleanSignature(b.requester && b.requester.signature)
  };
  if (!requester.name) return res.status(400).json({ error: 'اكتب اسمك الأول' });
  if (!requester.signature) return res.status(400).json({ error: 'لازم توقّع الأول' });

  const permit = cleanPermit(b.permit);
  if (!permit.reason) return res.status(400).json({ error: 'اكتب سبب الخروج' });

  const all = loadAll();
  const item = {
    id: makeId(),
    createdAt: new Date().toISOString(),
    status: 'pending',
    version,
    requester,
    approver: { name: '', signature: '' },
    permit,
    sealedAt: null,
    rejectNote: ''
  };
  all.unshift(item);
  saveAll(all);
  res.json({ ok: true, id: item.id, version });
});

app.get('/api/requests', (req, res) => {
  res.json(loadAll());
});

app.get('/api/requests/:id', (req, res) => {
  const item = loadAll().find(r => r.id === req.params.id.toUpperCase());
  if (!item) return res.status(404).json({ error: 'الطلب مش موجود' });
  res.json(item);
});

// ---------- الموافقة والختم ----------
app.post('/api/requests/:id/approve', (req, res) => {
  const all = loadAll();
  const item = all.find(r => r.id === req.params.id.toUpperCase());
  if (!item) return res.status(404).json({ error: 'الطلب مش موجود' });
  if (item.status === 'approved') return res.status(409).json({ error: 'الطلب مختوم خلاص' });

  const b = req.body || {};
  const approver = {
    party: item.requester.party === 'a' ? 'b' : 'a',
    name: clean(b.approver && b.approver.name, 60),
    signature: cleanSignature(b.approver && b.approver.signature)
  };
  if (!approver.name) return res.status(400).json({ error: 'اكتب اسمك' });
  if (!approver.signature) return res.status(400).json({ error: 'لازم توقّع الأول' });

  const p = cleanPermit(b.permit);
  item.permit = {
    day: p.day || item.permit.day,
    dd: p.dd || item.permit.dd,
    mm: p.mm || item.permit.mm,
    year: '2027',
    fromTime: p.fromTime || item.permit.fromTime,
    toTime: p.toTime || item.permit.toTime,
    reason: p.reason || item.permit.reason
  };
  item.approver = approver;
  item.status = 'approved';
  item.sealedAt = new Date().toISOString();
  saveAll(all);
  res.json({ ok: true, item });
});

app.post('/api/requests/:id/reject', (req, res) => {
  const all = loadAll();
  const item = all.find(r => r.id === req.params.id.toUpperCase());
  if (!item) return res.status(404).json({ error: 'الطلب مش موجود' });
  item.status = 'rejected';
  item.rejectNote = clean(req.body && req.body.note, 200);
  saveAll(all);
  res.json({ ok: true, item });
});

// روابط قديمة تتحول للصفحة الواحدة
app.get('/admin', (req, res) => res.redirect('/#list'));
app.get('/r/:id', (req, res) => res.redirect('/?req=' + encodeURIComponent(req.params.id)));

app.listen(PORT, () => {
  console.log('');
  console.log('  تصريح خروج من المنزل شغّال على:  http://localhost:' + PORT);
  console.log('');
});

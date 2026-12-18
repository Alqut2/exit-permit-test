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

// صفحات ثابتة
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.get('/r/:id', (req, res) => res.sendFile(path.join(__dirname, 'public', 'result.html')));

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
  let s = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) s += alphabet[bytes[i] % alphabet.length];
  return s;
}

function clean(v, max = 300) {
  if (typeof v !== 'string') return '';
  return v.replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanSignature(v) {
  if (typeof v !== 'string') return '';
  if (!v.startsWith('data:image/png;base64,')) return '';
  if (v.length > 900000) return '';
  return v;
}

// ---------- طلباتها ----------

app.post('/api/requests', (req, res) => {
  const b = req.body || {};
  const her = { name: clean(b.her && b.her.name, 60), signature: cleanSignature(b.her && b.her.signature) };
  if (!her.name) return res.status(400).json({ error: 'اكتب اسمك الأول' });
  if (!her.signature) return res.status(400).json({ error: 'لازم توقّع الأول' });

  const permit = {
    day: clean(b.permit && b.permit.day, 20),
    dd: clean(b.permit && b.permit.dd, 2),
    mm: clean(b.permit && b.permit.mm, 2),
    year: '2027',
    fromTime: clean(b.permit && b.permit.fromTime, 20),
    toTime: clean(b.permit && b.permit.toTime, 20),
    reason: clean(b.permit && b.permit.reason, 600)
  };
  if (!permit.reason) return res.status(400).json({ error: 'اكتب سبب الخروج' });

  const all = loadAll();
  const item = {
    id: makeId(),
    createdAt: new Date().toISOString(),
    status: 'pending',
    her,
    him: { name: '', signature: '' },
    permit,
    sealedAt: null,
    rejectNote: ''
  };
  all.unshift(item);
  saveAll(all);
  res.json({ ok: true, id: item.id });
});

app.get('/api/requests', (req, res) => {
  const all = loadAll();
  res.json(all);
});

app.get('/api/requests/:id', (req, res) => {
  const item = loadAll().find(r => r.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'الطلب مش موجود' });
  res.json(item);
});

// ---------- موافقته ----------

app.post('/api/requests/:id/approve', (req, res) => {
  const all = loadAll();
  const item = all.find(r => r.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'الطلب مش موجود' });
  if (item.status === 'approved') return res.status(409).json({ error: 'الطلب مختوم خلاص' });

  const b = req.body || {};
  const him = { name: clean(b.him && b.him.name, 60), signature: cleanSignature(b.him && b.him.signature) };
  if (!him.name) return res.status(400).json({ error: 'اكتب اسمك' });
  if (!him.signature) return res.status(400).json({ error: 'لازم توقّع الأول' });

  const p = b.permit || {};
  item.permit = {
    day: clean(p.day, 20) || item.permit.day,
    dd: clean(p.dd, 2) || item.permit.dd,
    mm: clean(p.mm, 2) || item.permit.mm,
    year: '2027',
    fromTime: clean(p.fromTime, 20) || item.permit.fromTime,
    toTime: clean(p.toTime, 20) || item.permit.toTime,
    reason: clean(p.reason, 600) || item.permit.reason
  };
  item.him = him;
  item.status = 'approved';
  item.sealedAt = new Date().toISOString();
  saveAll(all);
  res.json({ ok: true, item });
});

app.post('/api/requests/:id/reject', (req, res) => {
  const all = loadAll();
  const item = all.find(r => r.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'الطلب مش موجود' });
  item.status = 'rejected';
  item.rejectNote = clean(req.body && req.body.note, 200);
  saveAll(all);
  res.json({ ok: true, item });
});

app.listen(PORT, () => {
  console.log('');
  console.log('  تصريح خروج من المنزل شغّال على:  http://localhost:' + PORT);
  console.log('  صفحتها هي:                        http://localhost:' + PORT + '/');
  console.log('  صفحته هو (الطلبات):               http://localhost:' + PORT + '/admin');
  console.log('');
});

// تصريح خروج من المنزل — صفحة واحدة لكل حاجة، بطرفين (أنا / الطرف التاني)
const K_PARTY = 'exit-permit:party';      // 'a' | 'b'
const K_NAMES = 'exit-permit:names';      // {a, b}
const K_MINE = 'exit-permit:mine';        // آخر أرقام الطلبات على الجهاز

const DEFAULT_NAMES = { a: 'عبد الله', b: 'سلمى' };

let reqPad = null;
let apprPad = null;
let current = null;
let previewTimer = null;
let listTimer = null;

/* ---------- هوية الطرف ---------- */

function names() {
  try {
    const n = JSON.parse(localStorage.getItem(K_NAMES) || 'null');
    return { a: (n && n.a) || DEFAULT_NAMES.a, b: (n && n.b) || DEFAULT_NAMES.b };
  } catch (e) {
    return { a: DEFAULT_NAMES.a, b: DEFAULT_NAMES.b };
  }
}

function me() {
  return localStorage.getItem(K_PARTY) === 'b' ? 'b' : 'a';
}

function other(p) {
  return p === 'b' ? 'a' : 'b';
}

function myName() {
  return names()[me()];
}

function renderWho() {
  const m = me();
  const n = names();
  document.getElementById('who-name').textContent = n[m];
  document.getElementById('home-sub').textContent =
    'انت ' + n[m] + ' — والطرف التاني ' + n[other(m)] + '.';
}

function toggleWho() {
  localStorage.setItem(K_PARTY, other(me()));
  renderWho();
  if (!document.getElementById('list-screen').classList.contains('hidden')) loadList();
  if (current) openDetail(current);
}

function editNames() {
  const n = names();
  const a = prompt('اسم الطرف الأول:', n.a);
  if (a === null) return;
  const b = prompt('اسم الطرف التاني:', n.b);
  if (b === null) return;
  localStorage.setItem(K_NAMES, JSON.stringify({ a: (a || n.a).trim() || n.a, b: (b || n.b).trim() || n.b }));
  renderWho();
  if (!document.getElementById('list-screen').classList.contains('hidden')) loadList();
}

/* ---------- أدوات ---------- */

function showScreen(id) {
  ['home-screen', 'form-screen', 'sent-screen', 'approvals-screen', 'list-screen', 'detail-screen']
    .forEach((s) => {
      const el = document.getElementById(s);
      if (el) el.classList.toggle('hidden', s !== id);
    });
  if (id === 'form-screen' && reqPad) setTimeout(() => reqPad.resize(), 60);
  if (id === 'detail-screen' && apprPad) setTimeout(() => apprPad.resize(), 60);
  if (id === 'list-screen') loadList();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function pillFor(status) {
  if (status === 'approved') return '<span class="pill ok">مختوم ✓</span>';
  if (status === 'rejected') return '<span class="pill no">مرفوض</span>';
  return '<span class="pill">بانتظار الموافقة</span>';
}

function timeAgo(iso) {
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diff < 60) return 'دلوقتي';
  if (diff < 3600) return Math.floor(diff / 60) + ' دقيقة';
  if (diff < 86400) return Math.floor(diff / 3600) + ' ساعة';
  return Math.floor(diff / 86400) + ' يوم';
}

function versionText(req) {
  return req.version === 'B'
    ? 'تصريح خروج صديقي — هو اللي خارج'
    : 'تصريح خروج صديقتي — هي اللي خارجة';
}

function summaryHtml(req) {
  const p = req.permit || {};
  const bits = [];
  if (p.day) bits.push('يوم ' + escapeHtml(p.day));
  if (p.dd || p.mm) bits.push((p.dd || '..') + ' / ' + (p.mm || '..'));
  if (p.fromTime) bits.push('الساعة ' + escapeHtml(p.fromTime));
  if (p.toTime) bits.push('لحد ' + escapeHtml(p.toTime));
  return (bits.length ? bits.join(' • ') + '<br>' : '') +
    '<b>' + escapeHtml(req.requester.name) + '</b> ' + (req.version === 'B' ? 'خارج' : 'خارجة') +
    ' — <b>السبب:</b> ' + escapeHtml(p.reason || '');
}

function mine() {
  try { return JSON.parse(localStorage.getItem(K_MINE) || '[]'); } catch (e) { return []; }
}

function addMine(id) {
  const list = mine().filter((x) => x !== id);
  list.unshift(id);
  localStorage.setItem(K_MINE, JSON.stringify(list.slice(0, 10)));
}

/* ---------- إرسال طلب ---------- */

function startRequest() {
  const m = me();
  document.getElementById('form-title').textContent = m === 'b' ? 'تصريح خروج صديقتي' : 'تصريح خروج صديقي';
  document.getElementById('form-sub').textContent = m === 'b'
    ? 'هي اللي خارجة — وهو اللي هيوافق ويختم'
    : 'هو اللي خارج — وهي اللي هتوافق وتختم';
  document.getElementById('req-name').value = names()[m];
  document.getElementById('reason').placeholder = m === 'b' ? 'رايحة فين وليه' : 'رايح فين وليه';
  document.getElementById('form-error').style.display = 'none';
  showScreen('form-screen');
}

/* ---------- عرض الموافقة ---------- */

async function openCheck(code) {
  // لو جاي من لينك أو بعد الإرسال برقم طلب: افتح الطلب نفسه
  if (code) {
    try {
      const res = await fetch('/api/requests/' + encodeURIComponent(String(code).toUpperCase()));
      if (res.ok) return openDetail(await res.json());
    } catch (e) { /* نكمل */ }
  }
  return openApprovals();
}

function shortStatus(status) {
  if (status === 'approved') return 'موافقة';
  if (status === 'rejected') return 'رفض';
  return 'انتظار';
}

function shortPill(status) {
  const cls = status === 'approved' ? 'pill ok' : (status === 'rejected' ? 'pill no' : 'pill');
  return '<span class="' + cls + '">' + shortStatus(status) + '</span>';
}

async function openApprovals() {
  showScreen('approvals-screen');
  const topBox = document.getElementById('ap-top');
  const memWrap = document.getElementById('ap-memories-wrap');
  const memBox = document.getElementById('ap-memories');
  const empty = document.getElementById('ap-empty');

  topBox.innerHTML = '';
  memBox.innerHTML = '';
  memWrap.classList.add('hidden');

  let list = [];
  try {
    const res = await fetch('/api/requests');
    const all = await res.json();
    list = all.filter((r) => r.requester.party === me());
  } catch (e) { /* نكمل */ }

  document.getElementById('ap-count').textContent = list.length + ' طلب';

  if (!list.length) {
    empty.style.display = 'block';
    return;
  }
  empty.style.display = 'none';

  const latest = list[0];
  const older = list.slice(1);
  const canOpen = latest.status === 'approved';

  let hint = '';
  if (latest.status === 'pending') hint = 'مستني موافقة ' + names()[other(me())] + '. الحالة بتتحدّث لوحدها.';
  else if (latest.status === 'rejected') hint = 'تم رفض طلب الخروج.' + (latest.rejectNote ? ' ' + latest.rejectNote : '');
  else hint = 'دوس على الطلب تشوف العقد المختوم وتنزّل الصورة.';

  topBox.innerHTML = `
    <div class="ap-top-card${canOpen ? ' tappable' : ''}" data-id="${latest.id}">
      <div class="ap-top-head">
        <span class="ap-top-title">آخر طلب</span>
        ${shortPill(latest.status)}
      </div>
      <div class="ap-top-reason">${escapeHtml(latest.permit.reason || '')}</div>
      <div class="ap-top-meta">
        <span dir="ltr">#${latest.id}</span>
        <span>${escapeHtml(latest.requester.name)}</span>
        ${latest.permit.day ? '<span>' + escapeHtml(latest.permit.day) + '</span>' : ''}
        ${(latest.permit.dd || latest.permit.mm) ? '<span>' + escapeHtml(latest.permit.dd || '..') + ' / ' + escapeHtml(latest.permit.mm || '..') + '</span>' : ''}
        ${latest.permit.fromTime ? '<span>الساعة ' + escapeHtml(latest.permit.fromTime) + '</span>' : ''}
      </div>
      <p class="ap-top-hint">${escapeHtml(hint)}</p>
    </div>`;

  if (canOpen) {
    topBox.querySelector('.ap-top-card').addEventListener('click', () => openDetail(latest));
  }

  if (older.length) {
    memWrap.classList.remove('hidden');
    memBox.innerHTML = older.map((r) => `
      <div class="history-row${r.status === 'approved' ? ' tappable' : ''}" data-id="${r.id}">
        <div class="history-main">
          <span class="history-what">${escapeHtml(r.permit.reason || '')}</span>
          <span class="history-meta">${timeAgo(r.createdAt)}${r.permit.day ? ' • ' + escapeHtml(r.permit.day) : ''} • <span dir="ltr">#${r.id}</span></span>
        </div>
        ${shortPill(r.status)}
      </div>`).join('');
    memBox.querySelectorAll('.history-row').forEach((el) => {
      const r = older.find((x) => x.id === el.dataset.id);
      if (!r || r.status !== 'approved') return;
      el.addEventListener('click', () => openDetail(r));
    });
  }
}

/* ---------- عرض الطلبات ---------- */

function cardHtml(r) {
  return `
    <div class="req-card" data-id="${r.id}">
      <div class="top">
        <span class="who">${escapeHtml(r.requester.name)}</span>
        ${pillFor(r.status)}
      </div>
      <div class="why">${escapeHtml(r.permit.reason || '')}</div>
      <div class="meta">
        <span dir="ltr">#${r.id}</span>
        <span>${r.version === 'B' ? 'صديقي' : 'صديقتي'}</span>
        <span>${timeAgo(r.createdAt)}</span>
        ${r.permit.fromTime ? '<span>الساعة ' + escapeHtml(r.permit.fromTime) + '</span>' : ''}
      </div>
    </div>`;
}

async function loadList() {
  const res = await fetch('/api/requests');
  const all = await res.json();
  const m = me();
  const inbox = all.filter((r) => r.requester.party !== m && r.status === 'pending');
  const sent = all.filter((r) => r.requester.party === m);

  document.getElementById('count-pill').textContent = all.length + ' طلب';
  document.getElementById('inbox-count').textContent = inbox.length;
  document.getElementById('sent-count').textContent = sent.length;

  const inboxBox = document.getElementById('inbox-list');
  const sentBox = document.getElementById('sent-list');

  inboxBox.innerHTML = inbox.length
    ? inbox.map(cardHtml).join('')
    : '<p class="empty small">مفيش طلبات مستنية موافقتك دلوقتي.</p>';

  sentBox.innerHTML = sent.length
    ? sent.map(cardHtml).join('')
    : '<p class="empty small">انت ما بعتّش طلبات لسه.</p>';

  [inboxBox, sentBox].forEach((box) => {
    box.querySelectorAll('.req-card').forEach((el) => {
      el.addEventListener('click', async () => {
        const r2 = await fetch('/api/requests/' + el.dataset.id);
        if (r2.ok) openDetail(await r2.json());
      });
    });
  });
}

/* ---------- تفاصيل / موافقة ---------- */

function collect() {
  return {
    approver: { name: document.getElementById('d-name').value, signature: apprPad.toDataURL() },
    permit: {
      day: document.getElementById('d-day').value,
      dd: document.getElementById('d-dd').value,
      mm: document.getElementById('d-mm').value,
      year: '2027',
      fromTime: document.getElementById('d-from').value,
      toTime: document.getElementById('d-to').value,
      reason: document.getElementById('d-reason').value
    }
  };
}

function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(async () => {
    if (!current) return;
    const data = {
      version: current.version,
      requester: current.requester,
      approver: document.getElementById('approve-card').classList.contains('hidden')
        ? current.approver
        : collect().approver,
      permit: document.getElementById('approve-card').classList.contains('hidden')
        ? current.permit
        : collect().permit
    };
    await Contract.drawContract(document.getElementById('contract-canvas'), data, { sealed: current.status === 'approved' });
  }, 220);
}

async function openDetail(req) {
  current = req;
  const m = me();
  const sealed = req.status === 'approved';
  const isMine = req.requester.party === m;
  const canApprove = !isMine && req.status === 'pending';

  document.getElementById('d-status-wrap').innerHTML = pillFor(req.status);
  document.getElementById('d-id-approve').textContent = '#' + req.id;

  const approveCard = document.getElementById('approve-card');
  const statusCard = document.getElementById('status-card');
  approveCard.classList.toggle('hidden', !canApprove);
  statusCard.classList.toggle('hidden', canApprove);

  document.getElementById('download-row').classList.toggle('hidden', !sealed);

  if (canApprove) {
    document.getElementById('d-who').textContent = versionText(req) + ' — ' + req.requester.name + ' بعت الطلب، ودورك انت توافق وتختم.';
    document.getElementById('d-summary').innerHTML = summaryHtml(req);
    document.getElementById('d-day').value = req.permit.day || '';
    document.getElementById('d-dd').value = req.permit.dd || '';
    document.getElementById('d-mm').value = req.permit.mm || '';
    document.getElementById('d-from').value = req.permit.fromTime || '';
    document.getElementById('d-reason').value = req.permit.reason || '';
    document.getElementById('d-to').value = req.permit.toTime || '';
    document.getElementById('d-name').value = names()[m];
    document.getElementById('d-name-label').textContent = 'اسمك انت (الموقّع)';
    apprPad.clear();
  } else {
    document.getElementById('st-title').textContent = isMine ? 'طلبك' : 'الطلب';
    document.getElementById('st-line').innerHTML = escapeHtml(versionText(req)) + ' — <span dir="ltr">#' + escapeHtml(req.id) + '</span>';
    document.getElementById('st-summary').innerHTML = summaryHtml(req);
    let note = '';
    if (req.status === 'approved') note = 'تمت الموافقة والختم. الصورة تحت جاهزة للتنزيل.';
    else if (req.status === 'rejected') note = 'تم رفض طلب الخروج.' + (req.rejectNote ? ' ' + req.rejectNote : '');
    else note = isMine
      ? 'مستني موافقة ' + names()[other(m)] + '. الصفحة بتتحدّث لوحدها.'
      : 'الطلب لسه بانتظار موافقة ' + names()[other(req.requester.party)] + '.';
    document.getElementById('st-note').textContent = note;
    document.getElementById('history-wrap').classList.toggle('hidden', !isMine);
    if (isMine) renderHistory(req.id);
  }

  showScreen('detail-screen');
  await Contract.drawContract(document.getElementById('contract-canvas'), req, { sealed });

  if (!sealed && !canApprove) startPolling();
  else stopPolling();
}

let pollTimer = null;
function startPolling() {
  stopPolling();
  pollTimer = setInterval(async () => {
    if (!current) return stopPolling();
    const res = await fetch('/api/requests/' + current.id);
    if (res.ok) {
      const fresh = await res.json();
      if (fresh.status !== current.status) openDetail(fresh);
    }
  }, 5000);
}
function stopPolling() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}

async function renderHistory(activeId) {
  const box = document.getElementById('history-list');
  try {
    const res = await fetch('/api/requests');
    const all = await res.json();
    const list = all.filter((r) => r.requester.party === me());
    if (!list.length) {
      box.innerHTML = '<p class="empty small">مفيش طلبات.</p>';
      return;
    }
    box.innerHTML = list.map((r) => `
      <div class="history-row${r.id === activeId ? ' active' : ''}" data-id="${r.id}">
        <div class="history-main">
          <span class="history-what">${escapeHtml(r.permit.reason || '')}</span>
          <span class="history-meta">${timeAgo(r.createdAt)}${r.permit.day ? ' • ' + escapeHtml(r.permit.day) : ''} • <span dir="ltr">#${r.id}</span></span>
        </div>
        ${pillFor(r.status)}
      </div>`).join('');
    box.querySelectorAll('.history-row').forEach((el) => {
      el.addEventListener('click', async () => {
        const r2 = await fetch('/api/requests/' + el.dataset.id);
        if (r2.ok) openDetail(await r2.json());
      });
    });
  } catch (e) {
    box.innerHTML = '<p class="empty small">مش قادر أجيب الطلبات.</p>';
  }
}

function backFromDetail() {
  current = null;
  stopPolling();
  openApprovals();
}

/* ---------- تشغيل ---------- */

document.addEventListener('DOMContentLoaded', () => {
  reqPad = SignaturePad(document.getElementById('req-sign'), document.getElementById('req-sign-hint'));
  apprPad = SignaturePad(document.getElementById('appr-sign'), document.getElementById('appr-sign-hint'));

  renderWho();
  document.getElementById('who-toggle').addEventListener('click', toggleWho);
  document.getElementById('who-edit').addEventListener('click', editNames);

  document.getElementById('clear-req-sign').addEventListener('click', () => reqPad.clear());
  document.getElementById('clear-appr-sign').addEventListener('click', () => {
    apprPad.clear();
    schedulePreview();
  });

  ['d-day', 'd-dd', 'd-mm', 'd-from', 'd-reason', 'd-to'].forEach((f) => {
    document.getElementById(f).addEventListener('input', schedulePreview);
  });
  window.addEventListener('mouseup', schedulePreview);
  window.addEventListener('touchend', schedulePreview);

  document.getElementById('request-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = document.getElementById('form-error');
    err.style.display = 'none';

    if (reqPad.isEmpty()) {
      err.textContent = 'لازم توقّع في الخانة الأول';
      err.style.display = 'block';
      return;
    }

    const payload = {
      party: me(),
      requester: {
        name: document.getElementById('req-name').value,
        signature: reqPad.toDataURL()
      },
      permit: {
        day: document.getElementById('day').value,
        dd: document.getElementById('dd').value,
        mm: document.getElementById('mm').value,
        fromTime: document.getElementById('from-time').value,
        toTime: document.getElementById('to-time').value,
        reason: document.getElementById('reason').value
      }
    };

    const btn = document.getElementById('submit-btn');
    btn.disabled = true;
    btn.textContent = 'بيتبعت...';

    try {
      const res = await fetch('/api/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'حصلت مشكلة');

      addMine(data.id);
      document.getElementById('sent-id').textContent = data.id;
      document.getElementById('sent-hint').innerHTML =
        'دور ' + names()[other(me())] + ' دلوقتي: بدّل الطرف من فوق، أو ابعتله الرقم ' + data.id + '.';
      document.getElementById('sent-check-btn').onclick = () => openCheck(data.id);
      showScreen('sent-screen');
      document.getElementById('request-form').reset();
      reqPad.clear();
    } catch (ex) {
      err.textContent = ex.message || 'حصلت مشكلة، جرّب تاني';
      err.style.display = 'block';
    } finally {
      btn.disabled = false;
      btn.textContent = 'إرسال الطلب';
    }
  });

  document.getElementById('approve-btn').addEventListener('click', async () => {
    const err = document.getElementById('d-error');
    err.style.display = 'none';
    if (!current) return;
    if (!document.getElementById('d-name').value.trim()) {
      err.textContent = 'اكتب اسمك الأول';
      err.style.display = 'block';
      return;
    }
    if (apprPad.isEmpty()) {
      err.textContent = 'لازم توقّع قبل الختم';
      err.style.display = 'block';
      return;
    }
    const btn = document.getElementById('approve-btn');
    btn.disabled = true;
    btn.textContent = 'بيتختم...';
    try {
      const res = await fetch('/api/requests/' + encodeURIComponent(current.id) + '/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(collect())
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || 'حصلت مشكلة');
      await openDetail(out.item);
    } catch (ex) {
      err.textContent = ex.message;
      err.style.display = 'block';
      btn.disabled = false;
      btn.textContent = 'اختم وابعت';
    }
  });

  document.getElementById('reject-btn').addEventListener('click', async () => {
    if (!current) return;
    const note = prompt('سبب الرفض (اختياري):', 'مفيش خروج النهاردة');
    if (note === null) return;
    const res = await fetch('/api/requests/' + encodeURIComponent(current.id) + '/reject', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note })
    });
    const out = await res.json();
    if (res.ok) openDetail(out.item);
  });

  document.getElementById('download-btn').addEventListener('click', () => {
    const canvas = document.getElementById('contract-canvas');
    canvas.toBlob((blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'تصريح-خروج-' + (current ? current.id : '') + '.png';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }, 'image/png');
  });

  const params = new URLSearchParams(window.location.search);
  const reqCode = params.get('req');
  if (reqCode) openCheck(reqCode);
  else if (window.location.hash === '#list') showScreen('list-screen');

  listTimer = setInterval(() => {
    if (!document.getElementById('list-screen').classList.contains('hidden')) loadList();
  }, 6000);
});

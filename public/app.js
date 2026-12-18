// تصريح خروج من المنزل — صفحة واحدة لكل حاجة
const LAST_KEY = 'exit-permit:mine';
let reqPad = null;
let apprPad = null;
let currentVersion = 'A';
let current = null;
let previewTimer = null;
let listTimer = null;

/* ---------- أدوات ---------- */

function showScreen(id) {
  ['home-screen', 'gender-screen', 'form-screen', 'sent-screen', 'check-screen', 'list-screen', 'detail-screen']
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

function whoText(req) {
  return req.version === 'B'
    ? 'هو اللي خارج — وهي اللي بتوافق وتختم'
    : 'هي اللي خارجة — وهو اللي بيوافق ويختم';
}

function mine() {
  try { return JSON.parse(localStorage.getItem(LAST_KEY) || '[]'); } catch (e) { return []; }
}

function addMine(id) {
  const list = mine().filter((x) => x !== id);
  list.unshift(id);
  localStorage.setItem(LAST_KEY, JSON.stringify(list.slice(0, 8)));
}

/* ---------- إرسال طلب ---------- */

function startRequest() {
  showScreen('gender-screen');
}

function chooseGender(gender) {
  currentVersion = gender === 'male' ? 'B' : 'A';
  document.getElementById('form-title').textContent =
    currentVersion === 'B' ? 'تصريح خروج صديقي' : 'تصريح خروج صديقتي';
  document.getElementById('form-sub').textContent =
    currentVersion === 'B'
      ? 'هو اللي خارج — وهي اللي هتوافق وتختم'
      : 'هي اللي خارجة — وهو اللي هيوافق ويختم';
  document.getElementById('req-name').placeholder =
    currentVersion === 'B' ? 'اسمه' : 'اسمها';
  document.getElementById('reason').placeholder =
    currentVersion === 'B' ? 'رايح فين وليه' : 'رايحة فين وليه';
  document.getElementById('form-error').style.display = 'none';
  showScreen('form-screen');
}

/* ---------- عرض الموافقة ---------- */

function openCheck(code) {
  showScreen('check-screen');
  const input = document.getElementById('check-code');
  document.getElementById('check-error').style.display = 'none';
  renderChips();
  if (code) {
    input.value = code;
    runCheck();
  } else {
    input.value = '';
    input.focus();
  }
}

function renderChips() {
  const box = document.getElementById('recent-chips');
  const list = mine();
  if (!list.length) {
    box.innerHTML = '<span class="note" style="color:#c79aa8">مفيش طلبات محفوظة على الجهاز ده.</span>';
    return;
  }
  box.innerHTML = list.map((id) => `<button type="button" class="chip" data-id="${id}">#${id}</button>`).join('');
  box.querySelectorAll('.chip').forEach((b) => {
    b.addEventListener('click', () => {
      document.getElementById('check-code').value = b.dataset.id;
      runCheck();
    });
  });
}

async function runCheck() {
  const code = document.getElementById('check-code').value.trim().toUpperCase();
  const err = document.getElementById('check-error');
  err.style.display = 'none';
  if (!code) {
    err.textContent = 'اكتب رقم الطلب';
    err.style.display = 'block';
    return;
  }
  const res = await fetch('/api/requests/' + encodeURIComponent(code));
  if (!res.ok) {
    err.textContent = 'مفيش طلب بالرقم ده';
    err.style.display = 'block';
    return;
  }
  const req = await res.json();
  openDetail(req);
}

/* ---------- عرض الطلبات ---------- */

async function loadList() {
  const res = await fetch('/api/requests');
  const all = await res.json();
  document.getElementById('count-pill').textContent = all.length + ' طلب';
  const list = document.getElementById('list');
  if (!all.length) {
    list.innerHTML = '<div class="card narrow"><p class="empty">مفيش طلبات لسه.<br>أول طلب هيظهر هنا على طول.</p></div>';
    return;
  }
  list.innerHTML = all.map((r) => `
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
    </div>`).join('');
  list.querySelectorAll('.req-card').forEach((el) => {
    el.addEventListener('click', async () => {
      const res2 = await fetch('/api/requests/' + el.dataset.id);
      if (res2.ok) openDetail(await res2.json());
    });
  });
}

/* ---------- تفاصيل / موافقة ---------- */

function collect() {
  return {
    requester: { name: document.getElementById('d-req').value, signature: current.requester.signature },
    approver: { name: document.getElementById('d-name').value, signature: apprPad.toDataURL() },
    permit: {
      day: document.getElementById('d-day').value,
      dd: document.getElementById('d-dd').value,
      mm: document.getElementById('d-mm').value,
      year: '2027',
      fromTime: document.getElementById('d-from').value,
      toTime: document.getElementById('d-to').value,
      reason: document.getElementById('d-reason').value
    },
    version: current.version
  };
}

function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(async () => {
    if (!current) return;
    const data = collect();
    data.version = current.version;
    await Contract.drawContract(document.getElementById('contract-canvas'), data, { sealed: current.status === 'approved' });
  }, 220);
}

async function openDetail(req) {
  current = req;
  const sealed = req.status === 'approved';

  document.getElementById('d-id').textContent = '#' + req.id;
  document.getElementById('d-id').setAttribute('dir', 'ltr');
  document.getElementById('d-status-wrap').innerHTML = pillFor(req.status);
  document.getElementById('d-who').textContent = whoText(req);

  document.getElementById('d-req').value = req.requester.name || '';
  document.getElementById('d-day').value = req.permit.day || '';
  document.getElementById('d-dd').value = req.permit.dd || '';
  document.getElementById('d-mm').value = req.permit.mm || '';
  document.getElementById('d-from').value = req.permit.fromTime || '';
  document.getElementById('d-reason').value = req.permit.reason || '';
  document.getElementById('d-to').value = req.permit.toTime || '';
  document.getElementById('d-name').value = req.approver.name || '';

  const approverLabel = document.getElementById('d-name').previousElementSibling;
  approverLabel.textContent = req.version === 'B' ? 'اسمها (الموقّعة)' : 'اسمه (الموقّع)';
  document.getElementById('d-name').placeholder = req.version === 'B' ? 'اسمها' : 'اسمه';

  document.getElementById('approve-btn').disabled = sealed || req.status === 'rejected';
  document.getElementById('reject-btn').disabled = sealed || req.status === 'rejected';
  document.getElementById('approve-btn').textContent = sealed ? 'مختوم خلاص ✓' : 'اختم وابعت';
  document.getElementById('download-row').classList.toggle('hidden', !sealed);

  apprPad.clear();
  showScreen('detail-screen');
  await Contract.drawContract(document.getElementById('contract-canvas'), req, { sealed });
}

function backFromDetail() {
  current = null;
  showScreen('list-screen');
}

/* ---------- تشغيل ---------- */

document.addEventListener('DOMContentLoaded', () => {
  reqPad = SignaturePad(document.getElementById('req-sign'), document.getElementById('req-sign-hint'));
  apprPad = SignaturePad(document.getElementById('appr-sign'), document.getElementById('appr-sign-hint'));

  document.getElementById('clear-req-sign').addEventListener('click', () => reqPad.clear());
  document.getElementById('clear-appr-sign').addEventListener('click', () => {
    apprPad.clear();
    schedulePreview();
  });

  ['d-req', 'd-day', 'd-dd', 'd-mm', 'd-from', 'd-reason', 'd-to', 'd-name'].forEach((f) => {
    document.getElementById(f).addEventListener('input', schedulePreview);
  });
  window.addEventListener('mouseup', schedulePreview);
  window.addEventListener('touchend', schedulePreview);

  document.getElementById('check-btn').addEventListener('click', runCheck);
  document.getElementById('check-code').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); runCheck(); }
  });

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
      version: currentVersion,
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
        (currentVersion === 'B'
          ? 'هو اللي خارج، وهي اللي هتوافق وتختم.<br>'
          : 'هي اللي خارجة، وهو اللي هيوافق ويختم.<br>') +
        'ابعت الرقم ده للطرف التاني، أو افتح «عرض الطلبات» من أي جهاز.';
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
      const data = collect();
      const res = await fetch('/api/requests/' + encodeURIComponent(current.id) + '/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || 'حصلت مشكلة');
      current = out.item;
      document.getElementById('d-status-wrap').innerHTML = pillFor(current.status);
      btn.textContent = 'مختوم خلاص ✓';
      document.getElementById('download-row').classList.remove('hidden');
      await Contract.drawContract(document.getElementById('contract-canvas'), current, { sealed: true });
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
    if (res.ok) {
      current = out.item;
      document.getElementById('d-status-wrap').innerHTML = pillFor(current.status);
      document.getElementById('approve-btn').disabled = true;
      document.getElementById('reject-btn').disabled = true;
    }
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

  // فتح مباشر: /?req=CODE أو /#list
  const params = new URLSearchParams(window.location.search);
  const reqCode = params.get('req');
  if (reqCode) {
    openCheck(reqCode);
  } else if (window.location.hash === '#list') {
    showScreen('list-screen');
  }

  listTimer = setInterval(() => {
    if (!document.getElementById('list-screen').classList.contains('hidden')) loadList();
  }, 6000);
});

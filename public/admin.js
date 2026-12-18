let listTimer = null;
let current = null;
let hisPad = null;
let previewTimer = null;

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

async function loadList() {
  const res = await fetch('/api/requests');
  const all = await res.json();
  const list = document.getElementById('list');
  document.getElementById('count-pill').textContent = all.length + ' طلب';

  if (!all.length) {
    list.innerHTML = '<div class="card narrow"><p class="empty">مفيش طلبات لسه.<br>لما تبعتلك طلب، هتلاقيه هنا.</p></div>';
    return;
  }

  list.innerHTML = all.map((r) => `
    <div class="req-card" data-id="${r.id}">
      <div class="top">
        <span class="who">${escapeHtml(r.her.name)}</span>
        ${pillFor(r.status)}
      </div>
      <div class="why">${escapeHtml(r.permit.reason || '')}</div>
      <div class="meta">
        <span>#${r.id}</span>
        <span>${timeAgo(r.createdAt)}</span>
        ${r.permit.fromTime ? '<span>الساعة ' + escapeHtml(r.permit.fromTime) + '</span>' : ''}
      </div>
    </div>`).join('');

  list.querySelectorAll('.req-card').forEach((el) => {
    el.addEventListener('click', () => openDetail(el.dataset.id));
  });
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function collect() {
  return {
    her: { name: document.getElementById('d-her').value, signature: current.her.signature },
    him: { name: document.getElementById('d-his').value, signature: hisPad.toDataURL() },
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

function schedulePreview(sealed) {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(async () => {
    if (!current) return;
    const data = collect();
    await Contract.drawContract(document.getElementById('preview-canvas'), data, { sealed: !!sealed });
  }, 220);
}

async function openDetail(id) {
  const res = await fetch('/api/requests/' + encodeURIComponent(id));
  if (!res.ok) return;
  current = await res.json();

  document.getElementById('list-screen').classList.add('hidden');
  document.getElementById('detail-screen').classList.remove('hidden');

  document.getElementById('d-id').textContent = '#' + current.id;
  document.getElementById('d-status-wrap').innerHTML = pillFor(current.status);

  document.getElementById('d-her').value = current.her.name || '';
  document.getElementById('d-day').value = current.permit.day || '';
  document.getElementById('d-dd').value = current.permit.dd || '';
  document.getElementById('d-mm').value = current.permit.mm || '';
  document.getElementById('d-from').value = current.permit.fromTime || '';
  document.getElementById('d-reason').value = current.permit.reason || '';
  document.getElementById('d-to').value = current.permit.toTime || '';
  document.getElementById('d-his').value = current.him.name || '';

  const sealed = current.status === 'approved';
  document.getElementById('approve-btn').disabled = sealed;
  document.getElementById('reject-btn').disabled = sealed || current.status === 'rejected';
  document.getElementById('approve-btn').textContent = sealed ? 'مختوم خلاص ✓' : 'اختم وابعت';

  hisPad.clear();
  await Contract.drawContract(document.getElementById('preview-canvas'), current, { sealed });
}

function backToList() {
  current = null;
  document.getElementById('detail-screen').classList.add('hidden');
  document.getElementById('list-screen').classList.remove('hidden');
  loadList();
}

document.addEventListener('DOMContentLoaded', () => {
  hisPad = SignaturePad(document.getElementById('his-sign'), document.getElementById('his-sign-hint'));
  document.getElementById('clear-his-sign').addEventListener('click', () => {
    hisPad.clear();
    schedulePreview(current && current.status === 'approved');
  });

  ['d-her', 'd-day', 'd-dd', 'd-mm', 'd-from', 'd-reason', 'd-to', 'd-his'].forEach((f) => {
    document.getElementById(f).addEventListener('input', () => schedulePreview(current && current.status === 'approved'));
  });
  window.addEventListener('mouseup', () => schedulePreview(current && current.status === 'approved'));
  window.addEventListener('touchend', () => schedulePreview(current && current.status === 'approved'));

  document.getElementById('refresh-btn').addEventListener('click', loadList);

  document.getElementById('approve-btn').addEventListener('click', async () => {
    const err = document.getElementById('d-error');
    err.style.display = 'none';
    if (!current) return;
    if (!document.getElementById('d-his').value.trim()) {
      err.textContent = 'اكتب اسمك الأول';
      err.style.display = 'block';
      return;
    }
    if (hisPad.isEmpty()) {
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
      await Contract.drawContract(document.getElementById('preview-canvas'), current, { sealed: true });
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
      document.getElementById('reject-btn').disabled = true;
      document.getElementById('approve-btn').disabled = true;
    }
  });

  loadList();
  listTimer = setInterval(() => {
    if (!document.getElementById('list-screen').classList.contains('hidden')) loadList();
  }, 5000);
});

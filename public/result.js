const id = window.location.pathname.split('/').filter(Boolean).pop();
let timer = null;

function screen(name) {
  ['loading-screen', 'pending-screen', 'rejected-screen', 'missing-screen', 'approved-screen'].forEach((s) => {
    const el = document.getElementById(s);
    if (el) el.classList.toggle('hidden', s !== name);
  });
}

function summary(req) {
  const p = req.permit || {};
  const bits = [];
  if (p.day) bits.push('يوم ' + p.day);
  if (p.dd || p.mm) bits.push((p.dd || '..') + ' / ' + (p.mm || '..'));
  if (p.fromTime) bits.push('الساعة ' + p.fromTime);
  if (p.toTime) bits.push('لحد ' + p.toTime);
  const line = bits.join(' • ');
  return (line ? line + '<br>' : '') + '<b>السبب:</b> ' + (p.reason || '');
}

async function load() {
  if (!id) { screen('missing-screen'); return; }
  try {
    const res = await fetch('/api/requests/' + encodeURIComponent(id));
    if (res.status === 404) { screen('missing-screen'); return; }
    const req = await res.json();

    if (req.status === 'approved') {
      if (timer) { clearInterval(timer); timer = null; }
      document.getElementById('step-2').classList.add('on');
      document.getElementById('step-3').classList.add('on');
      screen('approved-screen');
      const canvas = document.getElementById('contract-canvas');
      if (!canvas.dataset.done) {
        await Contract.drawContract(canvas, req, { sealed: true });
        canvas.dataset.done = '1';
      }
      return;
    }

    if (req.status === 'rejected') {
      if (timer) { clearInterval(timer); timer = null; }
      document.getElementById('rej-note').textContent = req.rejectNote || 'مفيش خروج النهاردة.';
      screen('rejected-screen');
      return;
    }

    document.getElementById('p-id').textContent = req.id;
    document.getElementById('p-summary').innerHTML = summary(req);
    screen('pending-screen');
  } catch (e) {
    screen('missing-screen');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  load();
  timer = setInterval(load, 4000);

  document.getElementById('download-btn').addEventListener('click', () => {
    const canvas = document.getElementById('contract-canvas');
    canvas.toBlob((blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'تصريح-خروج-' + id + '.png';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }, 'image/png');
  });
});

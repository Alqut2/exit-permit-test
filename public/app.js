const LAST_KEY = 'exit-permit:last-request';

function showScreen(id) {
  ['home-screen', 'form-screen', 'sent-screen'].forEach((s) => {
    const el = document.getElementById(s);
    if (el) el.classList.toggle('hidden', s !== id);
  });
  if (id === 'form-screen' && herPad) setTimeout(() => herPad.resize(), 60);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

let herPad = null;

document.addEventListener('DOMContentLoaded', () => {
  herPad = SignaturePad(document.getElementById('her-sign'), document.getElementById('her-sign-hint'));

  document.getElementById('clear-her-sign').addEventListener('click', () => herPad.clear());

  const last = localStorage.getItem(LAST_KEY);
  if (last) {
    const btn = document.getElementById('last-request-btn');
    btn.classList.remove('hidden');
    btn.addEventListener('click', () => { window.location.href = '/r/' + last; });
  }

  document.getElementById('request-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = document.getElementById('form-error');
    err.style.display = 'none';

    if (herPad.isEmpty()) {
      err.textContent = 'لازم توقّعي في الخانة الأول';
      err.style.display = 'block';
      return;
    }

    const payload = {
      her: {
        name: document.getElementById('her-name').value,
        signature: herPad.toDataURL()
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
      localStorage.setItem(LAST_KEY, data.id);
      document.getElementById('sent-id').textContent = data.id;
      document.getElementById('sent-link').onclick = () => { window.location.href = '/r/' + data.id; };
      showScreen('sent-screen');
    } catch (ex) {
      err.textContent = ex.message || 'حصلت مشكلة، جربي تاني';
      err.style.display = 'block';
    } finally {
      btn.disabled = false;
      btn.textContent = 'إرسال الطلب';
    }
  });
});

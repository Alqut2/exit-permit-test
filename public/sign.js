// لوحة توقيع بسيطة (بالماوس أو بالإصبع)
// التوقيع بيتخزن كنقط، فالرسم بيتعاد على أي مقاس من غير ما يضيع.
(function () {
  const EXPORT_W = 900;
  const EXPORT_H = 380;

  function SignaturePad(canvas, hintEl) {
    const ctx = canvas.getContext('2d');
    let drawing = false;
    let strokes = [];        // [[{x,y}, ...], ...] بنسب من 0 لـ 1
    let current = null;
    let dpr = 1;

    function size() {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 3);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      redraw();
    }

    function redraw() {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      paint(ctx, canvas.width, canvas.height, strokes);
    }

    function paint(c, w, h, list) {
      c.lineWidth = Math.max(2, (w / 900) * 4.2);
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.strokeStyle = '#b60e3d';
      list.forEach((pts) => {
        if (pts.length === 1) {
          const p = pts[0];
          c.beginPath();
          c.arc(p.x * w, p.y * h, c.lineWidth / 2, 0, Math.PI * 2);
          c.fillStyle = '#b60e3d';
          c.fill();
          return;
        }
        c.beginPath();
        pts.forEach((p, i) => {
          const x = p.x * w, y = p.y * h;
          if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
        });
        c.stroke();
      });
    }

    function pos(e) {
      const rect = canvas.getBoundingClientRect();
      const t = e.touches ? e.touches[0] : e;
      return {
        x: Math.min(1, Math.max(0, (t.clientX - rect.left) / rect.width)),
        y: Math.min(1, Math.max(0, (t.clientY - rect.top) / rect.height))
      };
    }

    function start(e) {
      e.preventDefault();
      drawing = true;
      current = [pos(e)];
      strokes.push(current);
      if (hintEl) hintEl.classList.add('hide');
      redraw();
    }

    function move(e) {
      if (!drawing || !current) return;
      e.preventDefault();
      current.push(pos(e));
      redraw();
    }

    function end() {
      drawing = false;
      current = null;
    }

    function clear() {
      strokes = [];
      current = null;
      redraw();
      if (hintEl) hintEl.classList.remove('hide');
    }

    function toDataURL() {
      if (!strokes.length) return '';
      const out = document.createElement('canvas');
      out.width = EXPORT_W;
      out.height = EXPORT_H;
      paint(out.getContext('2d'), EXPORT_W, EXPORT_H, strokes);
      return out.toDataURL('image/png');
    }

    if (window.ResizeObserver) {
      new ResizeObserver(size).observe(canvas);
    }
    window.addEventListener('resize', size);

    canvas.addEventListener('mousedown', start);
    canvas.addEventListener('mousemove', move);
    window.addEventListener('mouseup', end);
    canvas.addEventListener('touchstart', start, { passive: false });
    canvas.addEventListener('touchmove', move, { passive: false });
    canvas.addEventListener('touchend', end);
    canvas.addEventListener('touchcancel', end);

    size();

    return {
      isEmpty: () => strokes.length === 0,
      clear,
      resize: size,
      toDataURL
    };
  }

  window.SignaturePad = SignaturePad;
})();

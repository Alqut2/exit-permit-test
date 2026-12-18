// رسم العقد على كانفس — نفس شكل نسخة الـ PDF بالحرف، وبينزل صورة PNG
// نسختين: A (هي اللي خارجة، هو اللي بيوافق ويختم) و B (هو اللي خارج، هي اللي بتوافق وتختم)
(function () {
  const PT_W = 595.28;
  const PT_H = 841.89;
  const PX_W = 1240;
  const PX_H = Math.round(PX_W * (PT_H / PT_W));

  const C = {
    paper: '#fffdf7',
    frame: '#d81b60',
    gold: '#b08d3f',
    ink: '#3a2b30',
    soft: '#8a6a72',
    value: '#a3123f',
    noteBg: '#fff5f7',
    noteInk: '#7a5c63',
    footer: '#b09a92'
  };

  const COMMON = {
    header1: 'السلطة العليا وأمن الشات',
    header2: 'قسم تصاريح الخروج المنزلي',
    formNo: 'نموذج رقم 35 و 2 ، نسخة هزار',
    title: 'تصريح خروج من المنزل',
    signerPre: 'أنا الموقّع أدناه',
    dayPre: 'من المنزل يوم',
    dateMid: 'الموافق',
    monthWord: 'شهر',
    yearWord: 'سنة 2027',
    timePre: 'في الساعة',
    reasonPre: 'وذلك للسبب التالي:',
    endPre: 'على أن ينتهي التصريح في الساعة',
    note1: 'ملاحظة من إدارة أمن الشات: هذا التصريح صادر بغرض الهزار فقط، ولا يُعتد به أمام أي جهة رسمية،',
    note2: 'ولا يُستخدم إلا في الخلافات الصغيرة بين الأصحاب وفي حدود الضحك.',
    sigFemale: 'توقيع الصديقة',
    sigMale: 'توقيع الصديق',
    footer: 'صادر عن السلطة العليا وأمن الشات ، كل الحقوق محفوظة للهزار 2027'
  };

  const VERSIONS = {
    A: {
      subtitle: 'خاص بالصديق ، ساري داخل حدود البيت وخارجه',
      signerTag: 'الصديق',
      friendLine: 'أقرّ وأوافق موافقةً تامة على خروج صديقتي السيدة',
      tail: 'وتلتزم بالعودة قبل انتهاء المدة، وأي تجاوز للمدة يُحال تلقائياً إلى محكمة الشات العليا.',
      friendIsFemale: true
    },
    B: {
      subtitle: 'خاص بالصديقة ، ساري داخل حدود البيت وخارجه',
      signerTag: 'الصديقة',
      friendLine: 'أقرّ وأوافق موافقةً تامة على خروج صديقي السيد',
      tail: 'ويلتزم بالعودة قبل انتهاء المدة، وأي تجاوز للمدة يُحال تلقائياً إلى محكمة الشات العليا.',
      friendIsFemale: false
    }
  };

  function loadImage(src) {
    return new Promise((resolve) => {
      if (!src) return resolve(null);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  async function ensureFonts() {
    if (!document.fonts || !document.fonts.load) return;
    try {
      await Promise.all([
        document.fonts.load('400 20px Cairo'),
        document.fonts.load('700 20px Cairo'),
        document.fonts.load('900 20px Cairo')
      ]);
      await document.fonts.ready;
    } catch (e) { /* نكمل بخط النظام */ }
  }

  function clip(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    let t = text;
    while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
    return t + '…';
  }

  function wrap(ctx, text, maxW, maxLines) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > maxW && line) {
        lines.push(line);
        line = w;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
    if (maxLines && lines.length > maxLines) {
      const kept = lines.slice(0, maxLines);
      kept[maxLines - 1] = clip(ctx, kept[maxLines - 1] + ' ' + lines.slice(maxLines).join(' '), maxW);
      return kept;
    }
    return lines;
  }

  async function drawContract(canvas, req, opts) {
    const sealed = !!(opts && opts.sealed);
    const v = VERSIONS[req.version === 'B' ? 'B' : 'A'];

    canvas.width = PX_W;
    canvas.height = PX_H;
    const ctx = canvas.getContext('2d');
    const s = PX_W / PT_W;
    ctx.direction = 'rtl';
    ctx.textBaseline = 'alphabetic';

    await ensureFonts();

    const requester = req.requester || {};
    const approver = req.approver || {};
    const [seal, requesterSig, approverSig] = await Promise.all([
      loadImage('/seal.png'),
      loadImage(requester.signature),
      loadImage(approver.signature)
    ]);

    const p = req.permit || {};
    const X = (pt) => pt * s;
    const Y = (pt) => pt * s;
    const font = (weight, sizePt) => `${weight} ${sizePt * s}px Cairo, "Segoe UI", Tahoma, sans-serif`;

    ctx.fillStyle = C.paper;
    ctx.fillRect(0, 0, PX_W, PX_H);

    ctx.strokeStyle = C.frame;
    ctx.lineWidth = 2.2 * s;
    ctx.strokeRect(X(28), Y(28), X(PT_W - 56), Y(PT_H - 56));
    ctx.lineWidth = 0.8 * s;
    ctx.strokeRect(X(34), Y(34), X(PT_W - 68), Y(PT_H - 68));

    ctx.strokeStyle = C.gold;
    ctx.lineWidth = 1.6 * s;
    [[44, 44, 1, 1], [PT_W - 44, 44, -1, 1], [44, PT_H - 44, 1, -1], [PT_W - 44, PT_H - 44, -1, -1]]
      .forEach(([x, y, dx, dy]) => {
        ctx.beginPath();
        ctx.moveTo(X(x), Y(y));
        ctx.lineTo(X(x + 18 * dx), Y(y));
        ctx.moveTo(X(x), Y(y));
        ctx.lineTo(X(x), Y(y + 18 * dy));
        ctx.stroke();
      });

    const cx = PT_W / 2, cy = 95;
    ctx.strokeStyle = C.gold;
    ctx.lineWidth = 1.8 * s;
    ctx.beginPath();
    ctx.arc(X(cx), Y(cy), X(26), 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = C.frame;
    ctx.textAlign = 'center';
    ctx.font = font(700, 8);
    ctx.fillText('أمن', X(cx), Y(cy + 4));
    ctx.fillText('الشات', X(cx), Y(cy + 15));

    ctx.fillStyle = C.frame;
    ctx.font = font(900, 16);
    ctx.fillText(COMMON.header1, X(cx), Y(141));
    ctx.fillStyle = C.soft;
    ctx.font = font(400, 11);
    ctx.fillText(COMMON.header2, X(cx), Y(158));
    ctx.fillStyle = C.gold;
    ctx.font = font(400, 9.5);
    ctx.fillText(COMMON.formNo, X(cx), Y(173));

    ctx.strokeStyle = C.gold;
    ctx.lineWidth = 1.4 * s;
    [192, 224].forEach((y) => {
      ctx.beginPath();
      ctx.moveTo(X(70), Y(y));
      ctx.lineTo(X(PT_W - 70), Y(y));
      ctx.stroke();
    });

    ctx.fillStyle = C.frame;
    ctx.font = font(900, 21);
    ctx.fillText(COMMON.title, X(cx), Y(214));
    ctx.fillStyle = C.soft;
    ctx.font = font(400, 10);
    ctx.fillText(v.subtitle, X(cx), Y(240));

    const right = PT_W - 78;
    const left = 78;

    function flow(segs, yPt, size) {
      size = size || 12.5;
      let x = right;
      ctx.textAlign = 'right';
      for (const seg of segs) {
        if (seg[0] === 't') {
          const fs = seg[2] || size;
          ctx.font = font(seg[3] ? 900 : 400, fs);
          ctx.fillStyle = C.ink;
          ctx.fillText(seg[1], X(x), Y(yPt));
          x -= ctx.measureText(seg[1]).width / s + 7;
        } else {
          const fs = seg[2] || size;
          const val = seg[1] || '';
          const wMax = seg[3] || 160;
          ctx.font = font(700, fs);
          ctx.fillStyle = val ? C.value : '#e6c3cd';
          const shown = clip(ctx, val || '................', X(wMax));
          ctx.fillText(shown, X(x), Y(yPt));
          const w = ctx.measureText(shown).width / s;
          ctx.strokeStyle = '#e7a9b9';
          ctx.lineWidth = 0.9 * s;
          ctx.beginPath();
          ctx.moveTo(X(x - w), Y(yPt + 3));
          ctx.lineTo(X(x), Y(yPt + 3));
          ctx.stroke();
          x -= w + 9;
        }
      }
      return x;
    }

    let y = 292;
    flow([['t', COMMON.signerPre], ['v', approver.name, 12.5, 200], ['t', v.signerTag, 11.5]], y);
    y += 40;
    flow([['t', v.friendLine, 12], ['v', requester.name, 12, 190]], y);
    y += 40;
    flow([
      ['t', COMMON.dayPre],
      ['v', p.day, 12.5, 95],
      ['t', COMMON.dateMid],
      ['v', p.dd, 12.5, 34],
      ['t', COMMON.monthWord],
      ['v', p.mm, 12.5, 34],
      ['t', COMMON.yearWord]
    ], y);
    y += 38;
    flow([['t', COMMON.timePre], ['v', p.fromTime, 12.5, 90]], y);
    y += 30;

    ctx.textAlign = 'right';
    ctx.fillStyle = C.ink;
    ctx.font = font(900, 12.5);
    ctx.fillText(COMMON.reasonPre, X(right), Y(y));

    const boxTop = y + 10;
    const boxH = 62;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#e0b9c3';
    ctx.lineWidth = 0.9 * s;
    ctx.strokeRect(X(left), Y(boxTop), X(right - left), Y(boxH));
    ctx.font = font(700, 11.5);
    ctx.fillStyle = '#7a1236';
    const reasonLines = wrap(ctx, p.reason || '', X(right - left - 24), 3);
    reasonLines.forEach((ln, i) => {
      ctx.fillText(ln, X(right - 12), Y(boxTop + 20 + i * 16));
    });

    y = boxTop + boxH + 24;
    flow([['t', COMMON.endPre, 11.5], ['v', p.toTime, 12.5, 80]], y);

    y += 22;
    ctx.font = font(400, 11.5);
    ctx.fillStyle = C.ink;
    const tailLines = wrap(ctx, v.tail, X(right - left), 2);
    tailLines.forEach((ln, i) => {
      ctx.fillText(ln, X(right), Y(y + i * 16));
    });
    y += (tailLines.length - 1) * 16;

    const nTop = y + 20;
    const nH = 50;
    ctx.fillStyle = C.noteBg;
    ctx.fillRect(X(left), Y(nTop), X(right - left), Y(nH));
    ctx.strokeStyle = C.gold;
    ctx.lineWidth = 3 * s;
    ctx.beginPath();
    ctx.moveTo(X(right - 4), Y(nTop));
    ctx.lineTo(X(right - 4), Y(nTop + nH));
    ctx.stroke();
    ctx.fillStyle = C.noteInk;
    ctx.font = font(400, 9.6);
    ctx.fillText(COMMON.note1, X(right - 14), Y(nTop + 20));
    ctx.fillText(COMMON.note2, X(right - 14), Y(nTop + 37));

    const sigY = nTop + nH + 46;
    ctx.strokeStyle = '#4a3a3f';
    ctx.lineWidth = 1.2 * s;
    ctx.beginPath();
    ctx.moveTo(X(left), Y(sigY));
    ctx.lineTo(X(left + 180), Y(sigY));
    ctx.moveTo(X(right - 180), Y(sigY));
    ctx.lineTo(X(right), Y(sigY));
    ctx.stroke();

    ctx.fillStyle = C.soft;
    ctx.font = font(400, 11);
    ctx.textAlign = 'center';
    ctx.fillText(COMMON.sigFemale, X(left + 90), Y(sigY + 17));
    ctx.fillText(COMMON.sigMale, X(right - 90), Y(sigY + 17));

    function drawSig(img, cxPt, basePt, maxW, maxH) {
      if (!img) return;
      const ratio = img.width / img.height;
      let w = maxW, h = w / ratio;
      if (h > maxH) { h = maxH; w = h * ratio; }
      ctx.drawImage(img, X(cxPt - w / 2), Y(basePt - h), X(w), Y(h));
    }

    // توقيع اللي خارج على الخط اللي باسمه، وتوقيع اللي بيوافق على التاني
    const femaleSig = v.friendIsFemale ? requesterSig : approverSig;
    const maleSig = v.friendIsFemale ? approverSig : requesterSig;
    drawSig(femaleSig, left + 90, sigY - 4, 150, 46);
    drawSig(maleSig, right - 90, sigY - 4, 150, 46);

    if (sealed && seal) {
      const sealPt = 76;
      ctx.save();
      ctx.translate(X(100), Y(sigY + 60));
      ctx.rotate(-12 * Math.PI / 180);
      ctx.globalAlpha = 0.95;
      ctx.drawImage(seal, X(-sealPt / 2), Y(-sealPt / 2), X(sealPt), Y(sealPt));
      ctx.restore();
    }

    ctx.fillStyle = C.footer;
    ctx.font = font(400, 9);
    ctx.textAlign = 'center';
    ctx.fillText(COMMON.footer, X(cx), Y(PT_H - 50));
  }

  window.Contract = { drawContract, PX_W, PX_H, VERSIONS };
})();

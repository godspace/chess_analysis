/* Автотест для chess_analysis.html (v2).
   Запускается в headless Chrome через _run_selftest_v2.ps1:
   сверяет модель с независимой эталонной реализацией, проверяет симметрию
   белые/чёрные, висящие фигуры, отрисовку чисел и работу контролов. */
(function () {
  'use strict';

  const A = window.__ANALYSIS__;
  const log = [];
  let fails = 0;
  /* Снимок настроек страницы до всех проверок: режим карты по умолчанию и параметры трансляции. */
  let bootMode = '', bootBtn = 'нет', bootFollow = null;
  let bootChannel = '', bootPace = '', bootAuto = null, bootPaceValue = '';

  function check(name, ok, detail) {
    if (!ok) fails++;
    log.push((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : ''));
  }

  /* ================= эталонная модель (написана независимо) ================= */
  const REF_W = [0, 1, 3, 3, 5, 9, 1];
  const REF_ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const REF_DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const REF_ALL = REF_ORTH.concat(REF_DIAG);
  const REF_KN = [[-2, -1], [-1, -2], [1, -2], [2, -1], [2, 1], [1, 2], [-1, 2], [-2, 1]];
  const CH = { p: 1, n: 2, b: 3, r: 4, q: 5, k: 6 };

  function parseFen(fen) {
    const b = new Array(64).fill(0);
    let sq = 0;
    for (const ch of fen) {
      if (ch === '/') continue;
      if (ch >= '1' && ch <= '8') { sq += Number(ch); continue; }
      const t = CH[ch.toLowerCase()];
      if (!t) continue;
      b[sq++] = ch === ch.toLowerCase() ? -t : t;
    }
    return b;
  }

  /* Связки: ближайшая своя фигура на луче от короля, а за ней — слайдер
     соперника, бьющий вдоль того же луча. Ключ — клетка связанной фигуры. */
  function refPins(board) {
    const pin = new Array(64).fill(null);
    const slider = (t, dr, df) =>
      (dr !== 0 && df !== 0 && (t === 3 || t === 5)) ||
      ((dr === 0) !== (df === 0) && (t === 4 || t === 5));
    for (let k = 0; k < 64; k++) {
      const kp = board[k];
      if (!kp || Math.abs(kp) !== 6) continue;
      const white = kp > 0;
      for (const d of REF_ALL) {
        let r = (k >> 3) + d[0], f = (k & 7) + d[1], blocker = -1;
        while (r >= 0 && r < 8 && f >= 0 && f < 8) {
          if (board[r * 8 + f]) { blocker = r * 8 + f; break; }
          r += d[0]; f += d[1];
        }
        if (blocker < 0 || (board[blocker] > 0) !== white) continue;
        let r2 = r + d[0], f2 = f + d[1], pinner = -1;
        while (r2 >= 0 && r2 < 8 && f2 >= 0 && f2 < 8) {
          if (board[r2 * 8 + f2]) { pinner = r2 * 8 + f2; break; }
          r2 += d[0]; f2 += d[1];
        }
        if (pinner < 0 || (board[pinner] > 0) === white) continue;
        if (!slider(Math.abs(board[pinner]), d[0], d[1])) continue;
        pin[blocker] = { dr: d[0], df: d[1], by: pinner };
      }
    }
    return pin;
  }

  function refModel(board, blockMode, countOrigin) {
    const acc = {
      w: new Array(64).fill(0), b: new Array(64).fill(0),
      cw: new Array(64).fill(0), cb: new Array(64).fill(0),
    };
    function add(r, f, white, w) {
      if (r < 0 || r > 7 || f < 0 || f > 7) return false;
      const t = r * 8 + f;
      if (white) { acc.w[t] += w; acc.cw[t]++; } else { acc.b[t] += w; acc.cb[t]++; }
      const occ = board[t];
      if (blockMode === 'none' || occ === 0) return true;
      if (blockMode === 'own') return (occ > 0) !== white;
      return false;                                  // 'all': любая фигура останавливает луч
    }
    const pin = refPins(board);
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = board[r * 8 + f];
        if (!p) continue;
        const white = p > 0, type = Math.abs(p), w = REF_W[type];
        const pn = pin[r * 8 + f];                   // связка: атаки только вдоль луча
        if (type === 1) {
          const rr = r + (white ? -1 : 1);
          if (rr >= 0 && rr < 8) {
            if (f > 0 && (!pn || pn.by === rr * 8 + (f - 1))) add(rr, f - 1, white, w);
            if (f < 7 && (!pn || pn.by === rr * 8 + (f + 1))) add(rr, f + 1, white, w);
          }
        } else if (type === 2) {
          if (!pn) for (const d of REF_KN) add(r + d[0], f + d[1], white, w);
        } else if (type === 6) {
          for (const d of REF_ALL) add(r + d[0], f + d[1], white, w);
        } else {
          const dirs = type === 3 ? REF_DIAG : type === 4 ? REF_ORTH : REF_ALL;
          for (const d of dirs) {
            if (pn && d[0] * pn.df - d[1] * pn.dr !== 0) continue;   // не вдоль линии связки
            let rr = r + d[0], ff = f + d[1];
            while (add(rr, ff, white, w)) { rr += d[0]; ff += d[1]; }
          }
        }
        if (countOrigin && !pn) {
          const t = r * 8 + f;
          if (white) { acc.w[t] += w; acc.cw[t]++; } else { acc.b[t] += w; acc.cb[t]++; }
        }
      }
    }
    return acc;
  }

  /* ================= помощники страницы ================= */
  const sqn = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3));
  const $ = (id) => document.getElementById(id);

  function cmpAll(label, fen, blockMode, countOrigin) {
    const R = refModel(parseFen(fen), blockMode, countOrigin);
    const got = A.press();
    const gotC = A.counts();
    const bad = [];
    for (let sq = 0; sq < 64; sq++) {
      if (got.w[sq] !== R.w[sq] || got.b[sq] !== R.b[sq] ||
          gotC.w[sq] !== R.cw[sq] || gotC.b[sq] !== R.cb[sq]) {
        bad.push(sqn(sq) + ' page ' + got.w[sq] + '/' + got.b[sq] + ' c' + gotC.w[sq] + '/' + gotC.b[sq] +
          ' vs ref ' + R.w[sq] + '/' + R.b[sq] + ' c' + R.cw[sq] + '/' + R.cb[sq]);
      }
    }
    check(label + ': 64 клетки (давление и число атакующих)', bad.length === 0, bad.slice(0, 4).join(' | '));
    return R;
  }

  function cmpSpots(label, spots) {
    const bad = [];
    for (const name in spots) {
      const got = A.at(name);
      const want = spots[name];
      if (got.w !== want[0] || got.b !== want[1]) {
        bad.push(name + ': page ' + got.w + '/' + got.b + ' vs расчёт ' + want[0] + '/' + want[1]);
      }
    }
    check(label, bad.length === 0, bad.join(' | '));
  }

  function setSel(id, value) {
    const el = $(id);
    el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function setChk(id, checked) {
    const el = $(id);
    el.checked = checked;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function cellCenter(sq) {
    const g = A.geom('A');
    const rect = $('cvA').getBoundingClientRect();
    const kx = rect.width / g.size, ky = rect.height / g.size;
    let r = sq >> 3, f = sq & 7;
    if (g.hflip) { r = 7 - r; f = 7 - f; }
    return {
      x: rect.left + (g.margin + f * g.cell + g.cell / 2) * kx,
      y: rect.top + (g.margin + r * g.cell + g.cell / 2) * ky,
    };
  }

  function pev(sq, type) {
    const p = cellCenter(sq);
    $('cvA').dispatchEvent(new PointerEvent(type, {
      clientX: p.x, clientY: p.y, bubbles: true, cancelable: true,
      pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1,
    }));
  }

  function cellOfPoint(x, y, g) {
    let f = Math.floor((x - g.margin) / g.cell);
    let r = Math.floor((y - g.margin) / g.cell);
    if (f < 0 || f > 7 || r < 0 || r > 7) return -1;
    if (g.hflip) { f = 7 - f; r = 7 - r; }
    return (r << 3) | f;
  }

  function captureNumbers(fn) {
    const proto = CanvasRenderingContext2D.prototype;
    const orig = proto.fillText;
    const drawn = [];
    proto.fillText = function (t, x, y) {
      if (typeof t === 'string' && /^-?\d+$/.test(t)) {
        drawn.push({ n: Number(t), x: x, y: y, align: this.textAlign, base: this.textBaseline });
      }
      return orig.apply(this, arguments);
    };
    try { fn(); } finally { proto.fillText = orig; }
    return drawn;
  }

  /* Канва отдаёт цвет нормализованным («rgba(74, 138, 255, 0.95)»), поэтому
     сравниваем только числа каналов. */
  function rgbKey(s) {
    const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(String(s));
    return m ? m[1] + ',' + m[2] + ',' + m[3] : String(s);
  }

  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1';
  const MIDDLE = 'r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP2BPPP/R1BQ1RK1 w - - 0 1';
  const ENDGAME = '8/5pk1/8/6P1/3K4/8/8/R7 w - - 0 1';
  const ATTACK = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w - - 0 1';
  const HANGING = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b - - 0 1';
  const BATTERY = '6k1/5ppp/8/8/6Q1/8/5PPP/6RK w - - 0 1';
  const EMPTY = '8/8/8/8/8/8/8/8 w - - 0 1';

  function run() {
    /* ---------- 1. страница поднялась ---------- */
    check('api версии 2', A && A.version === 2, String(A && A.version));
    check('канвас A получил размер', $('cvA').width > 0 && $('cvA').height > 0,
      $('cvA').width + 'x' + $('cvA').height);
    check('панель: время пересчёта заполнено', /\d/.test($('perfTime').textContent), $('perfTime').textContent);
    check('панель: число обращений > 0', Number($('perfOps').textContent) > 0, $('perfOps').textContent);

    /* ---------- 1b. SEO, иконки, превью и счётчик ---------- */
    const head = document.head;
    const canon = head.querySelector('link[rel="canonical"]');
    check('SEO: canonical на боевой адрес',
      !!canon && canon.href === 'https://godspace.github.io/chess_analysis/chess_analysis.html',
      canon && canon.href);
    const descMeta = head.querySelector('meta[name="description"]');
    const keyMeta = head.querySelector('meta[name="keywords"]');
    check('SEO: описание 120+ символов и ключевые слова',
      !!descMeta && descMeta.content.length > 120 && !!keyMeta && keyMeta.content.length > 40,
      descMeta ? descMeta.content.length + ' символов описания' : 'нет');
    const og = (p) => { const m = head.querySelector('meta[property="' + p + '"]'); return m ? m.content : ''; };
    check('SEO: og:image — своё превью 1200×630 в png',
      /og-preview\.png$/.test(og('og:image')) && og('og:image:width') === '1200' &&
      og('og:image:height') === '630' && og('og:image:type') === 'image/png', og('og:image'));
    const twCard = head.querySelector('meta[name="twitter:card"]');
    const twImg = head.querySelector('meta[name="twitter:image"]');
    check('SEO: Twitter — summary_large_image с тем же превью',
      !!twCard && twCard.content === 'summary_large_image' && !!twImg && /og-preview\.png$/.test(twImg.content),
      twCard && twCard.content);
    check('SEO: hreflang ru и x-default',
      !!head.querySelector('link[hreflang="ru"]') && !!head.querySelector('link[hreflang="x-default"]'));
    check('SEO: иконки ico/png/svg, apple-touch и манифест',
      !!head.querySelector('link[rel="icon"][href="favicon.ico"]') &&
      !!head.querySelector('link[rel="icon"][href="favicon-32.png"]') &&
      !!head.querySelector('link[rel="icon"][href="favicon.svg"]') &&
      !!head.querySelector('link[rel="apple-touch-icon"]') &&
      !!head.querySelector('link[rel="manifest"][href="site.webmanifest"]'));
    let ld = null;
    try { ld = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent); } catch (e) { ld = null; }
    check('SEO: JSON-LD разбирается и это WebApplication',
      !!ld && ld['@type'] === 'WebApplication' && /Карта контроля/.test(ld.name) &&
      Array.isArray(ld.featureList) && ld.featureList.length >= 10,
      ld ? ld['@type'] + ' · возможностей ' + (ld.featureList || []).length : 'не разобрался');
    const ymScript = Array.prototype.slice.call(document.scripts)
      .filter((s) => /mc\.yandex\.ru\/metrika/.test(s.src || ''))[0];
    check('Метрика: счётчик 114827735 подключён',
      !!ymScript && /id=114827735/.test(ymScript.src) && typeof window.ym === 'function',
      ymScript ? ymScript.src : 'нет тега');
    const noScriptText = Array.prototype.map.call(document.querySelectorAll('noscript'),
      (n) => n.textContent || '').join('\n');
    check('Метрика: пиксель-фолбэк для браузера без JS',
      /mc\.yandex\.ru\/watch\/114827735/.test(noScriptText), noScriptText ? 'в noscript' : 'нет');

    /* Режим по умолчанию — «Перевес» (проверка в разделе 17), автоследование — выключено.
       Снимок берём до всех действий, дальше набор идёт в «Стороне», как писались старые проверки. */
    bootMode = A.mode() + ' / ' + A.view().view + ' / ' + A.geom('A').heat;
    bootBtn = (document.querySelector('#viewSeg button.on') || { dataset: {} }).dataset.view || 'нет';
    bootFollow = !!$('liveFollow').checked;
    bootChannel = $('liveChannel').value;
    bootPace = A.live.pace();
    bootPaceValue = $('livePace').value;
    bootAuto = { checked: !!$('liveAuto').checked, ...A.live.auto() };
    A.setMode('side');

    /* ---------- 2. начальная позиция ---------- */
    A.setFen(START);
    A.setOptions({ blockMode: 'all', skipOrigin: true, metric: 'weight' });
    const Rstart = cmpAll('старт', START, 'all', false);
    cmpSpots('старт: ручной расчёт', {
      d2: [16, 0], e3: [2, 0], a3: [4, 0], b1: [5, 0], c1: [9, 0],
      c6: [0, 5], a6: [0, 4], e4: [0, 0], a1: [0, 0],
    });

    /* ---------- 3. остальные позиции ---------- */
    A.setFen(MIDDLE); cmpAll('миддлгейм', MIDDLE, 'all', false);
    A.setFen(ENDGAME); cmpAll('эндшпиль', ENDGAME, 'all', false);
    A.setFen(ATTACK); cmpAll('атака на короля', ATTACK, 'all', false);
    A.setFen(HANGING); cmpAll('висящие фигуры', HANGING, 'all', false);
    A.setFen(BATTERY); cmpAll('батарея', BATTERY, 'all', false);
    A.setFen(EMPTY);
    const zero = A.press();
    check('пустая доска: нули', zero.w.every((v) => v === 0) && zero.b.every((v) => v === 0),
      JSON.stringify(A.summary()));

    /* ---------- 4. правила луча ---------- */
    A.setFen(START);
    setSel('blockMode', 'none');
    cmpAll('луч насквозь', START, 'none', false);
    setSel('blockMode', 'own');
    cmpAll('свои блокируют, чужие нет', START, 'own', false);
    setSel('blockMode', 'all');
    setChk('skipOrigin', false);
    cmpAll('считаем клетку под самой фигурой', START, 'all', true);
    setChk('skipOrigin', true);
    A.setFen(HANGING);
    setSel('blockMode', 'own');
    cmpAll('висящие: свои блокируют', HANGING, 'own', false);
    setSel('blockMode', 'all');
    A.setFen(START);

    /* ---------- 5. метрика «число атакующих» ---------- */
    setSel('metric', 'count');
    const Rc = refModel(parseFen(START), 'all', false);
    const maxCnt = Math.max.apply(null, Rc.cw.concat(Rc.cb));
    check('count: максимум в панели', Number($('perfMax').textContent) === maxCnt,
      $('perfMax').textContent + ' vs ' + maxCnt);
    setSel('metric', 'weight');
    /* ---------- 6. v1-алгоритм даёт тот же результат ---------- */
    {
      const now = A.press();
      const leg = A.legacy();
      let diff = 0;
      for (let sq = 0; sq < 64; sq++) {
        if (leg.w[sq] !== now.w[sq] || leg.b[sq] !== now.b[sq]) diff++;
      }
      check('v1-алгоритм = v2 (давление по 64 клеткам)', diff === 0, 'расхождений: ' + diff);
    }

    /* ---------- 7. сторона анализа: переворот доски = смена стороны ---------- */
    A.setFen(MIDDLE);
    const sumBefore = A.summary();
    A.setSide(1);
    check('сторона «белые»: heat=white, доска не перевёрнута',
      A.geom('A').heat === 'white' && A.geom('A').hflip === false,
      A.geom('A').heat + '/' + A.geom('A').hflip);
    check('сторона «белые»: подпись доски', $('whoA').textContent.indexOf('Белые') === 0, $('whoA').textContent);
    check('смена стороны не меняет расчёт', JSON.stringify(sumBefore) === JSON.stringify(A.summary()), '');
    A.setSide(-1);
    check('сторона «чёрные»: heat=black, доска перевёрнута',
      A.geom('A').heat === 'black' && A.geom('A').hflip === true,
      A.geom('A').heat + '/' + A.geom('A').hflip);
    check('сторона «чёрные»: подпись доски', $('whoA').textContent.indexOf('Чёрные') === 0, $('whoA').textContent);
    check('в разметке ровно одна доска', $('cardB') === null && $('cvB') === null);
    A.setSide(1);

    /* ---------- 8. симметрия белые/чёрные ---------- */
    const mirrorBad = (label) => {
      const base = A.press();
      A.mirror();
      const mir = A.press();
      const bad = [];
      for (let sq = 0; sq < 64; sq++) {
        const m = ((7 - (sq >> 3)) << 3) | (sq & 7);
        if (mir.w[m] !== base.b[sq] || mir.b[m] !== base.w[sq]) bad.push(sqn(sq));
      }
      check('симметрия: отражение + обмен цветов (' + label + ')', bad.length === 0, bad.slice(0, 5).join(','));
    };
    A.setFen(MIDDLE);
    A.setOptions({ blockMode: 'all', skipOrigin: true });
    mirrorBad('all');
    A.setFen(HANGING);
    A.setOptions({ blockMode: 'own' });
    mirrorBad('own');
    A.setOptions({ blockMode: 'all', skipOrigin: true });

    /* ---------- 9. висящие фигуры, слабые поля, король ---------- */
    const SQ = (name) => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]);
    A.setFen(HANGING);
    const s = A.summary();
    check('висящие: ферзь h5 у белых', s.hungW.indexOf('h5') >= 0, s.hungW.join(','));
    check('висящие: пешка e4 у белых', s.hungW.indexOf('e4') >= 0, s.hungW.join(','));
    check('висящие: у чёрных пусто', s.hungB.length === 0, s.hungB.join(','));
    check('король белых на e1', s.kingWhite.sq === SQ('e1'), String(s.kingWhite.sq));
    check('давление на короля = давление на его клетку',
      s.kingWhite.press === A.at('e1').b && s.kingBlack.press === A.at('e8').w,
      s.kingWhite.press + ' / ' + s.kingBlack.press);
    check('слабые поля белых: бьют чёрные и никто не защищает',
      s.weakW.length > 0 && s.weakW.every((n) => {
        const a = A.attackers(n);
        return a.black.length > 0 && a.white.length === 0;
      }), s.weakW.slice(0, 6).join(','));
    check('слабые поля чёрных: зеркально',
      s.weakB.length > 0 && s.weakB.every((n) => {
        const a = A.attackers(n);
        return a.white.length > 0 && a.black.length === 0;
      }), s.weakB.slice(0, 6).join(','));
    check('итоги в панели: давление выбранной стороны',
      $('sumSide').textContent === String(s.sumW), $('sumSide').textContent + ' vs ' + s.sumW);
    A.setSide(-1);
    check('итоги в панели: переключение на чёрных',
      $('sumSide').textContent === String(s.sumB), $('sumSide').textContent + ' vs ' + s.sumB);
    A.setSide(1);
    check('вердикт содержит контроль клеток', /контроль клеток/.test($('verdict').textContent),
      $('verdict').textContent.slice(0, 80));
    /* списки кликабельны */
    const li = $('hung').querySelector('li[data-sq]');
    check('список висящих фигур заполнен', !!li, $('hung').textContent.replace(/\s+/g, ' ').trim());
    if (li) {
      li.click();
      check('клик по списку выделяет клетку', $('selName').textContent === li.textContent.replace(/^.*?([a-h][1-8]).*$/, '$1'),
        $('selName').textContent + ' / ' + li.textContent);
    }
    /* ---------- 10. карточка клетки ---------- */
    const boxD2 = A.select('d2');
    const htmlD2 = $('selBox').innerHTML;
    check('карточка клетки: имя', $('selName').textContent === 'd2', $('selName').textContent);
    const atD2 = A.at('d2');
    check('карточка клетки: давление совпадает с моделью',
      htmlD2.indexOf('data-s="' + atD2.w + '"') >= 0,
      atD2.w + ' :: ' + boxD2.replace(/\s+/g, ' ').trim().slice(0, 70));

    /* ---------- 11. подсказка при наведении ---------- */
    const canStart = A.setFen(START);
    A.setSide(1);
    /* Табличка у курсора по умолчанию выключена: она закрывает поле. */
    pev(SQ('d2'), 'pointermove');
    check('подсказка: по умолчанию не всплывает у курсора',
      !$('tipA').classList.contains('show') && $('tipFollow').checked === false,
      $('tipA').className + ' / галочка ' + $('tipFollow').checked);
    setChk('tipFollow', true);
    pev(SQ('d2'), 'pointermove');
    check('подсказка показана', $('tipA').classList.contains('show'), $('tipA').className);
    check('подсказка: давление выбранной стороны 16',
      /data-s="16"/.test($('tipA').innerHTML) && /у соперника/.test($('tipA').textContent),
      $('tipA').innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70));
    A.setSide(-1);
    pev(SQ('d7'), 'pointermove');
    check('подсказка на стороне чёрных: давление 16', /data-s="16"/.test($('tipA').innerHTML),
      $('tipA').innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70));
    A.setSide(1);
    /* Снятая галочка убирает табличку сразу, не дожидаясь ухода курсора. */
    setChk('tipFollow', false);
    check('подсказка: снятие галочки убирает табличку',
      !$('tipA').classList.contains('show'), $('tipA').className);

    /* ---------- 12. перетаскивание, отмена, удаление ---------- */
    pev(SQ('e2'), 'pointerdown');
    pev(SQ('e4'), 'pointermove');
    pev(SQ('e4'), 'pointerup');
    check('перетаскивание e2→e4', A.fen() === 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w - - 0 1', A.fen());
    cmpAll('после e2→e4', 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR', 'all', false);
    check('кнопка «отменить» активна', $('undo').disabled === false, String($('undo').disabled));
    A.undo();
    check('отмена вернула старт', A.fen() === canStart, A.fen());
    A.redo();
    check('повтор вернул ход', A.fen().split(' ')[0].indexOf('4P3') > 0, A.fen());
    A.undo();
    const cp = cellCenter(SQ('e2'));
    $('cvA').dispatchEvent(new MouseEvent('contextmenu', {
      clientX: cp.x, clientY: cp.y, bubbles: true, cancelable: true, button: 2,
    }));
    check('правый клик убирает фигуру',
      A.fen().split(' ')[0].split('/')[6] === 'PPPP1PPP', A.fen().split(' ')[0]);
    A.undo();
    check('отмена вернула фигуру', A.fen() === canStart, A.fen());

    /* ---------- 13. числа на канвасе ---------- */
    A.setSide(1);
    const gA = A.geom('A');
    const Rnum = refModel(parseFen(START), 'all', false);
    const drawnWhite = captureNumbers(() => A.setSide(1));
    const mapW = new Map();
    for (const d of drawnWhite) {
      if (d.x < gA.margin || d.y < gA.margin) continue;
      const k = cellOfPoint(d.x, d.y, gA);
      if (k >= 0) mapW.set(k, d.n);
    }
    const badNum = [];
    for (let sq = 0; sq < 64; sq++) {
      const got = mapW.has(sq) ? mapW.get(sq) : 0;
      if (got !== Rnum.w[sq]) badNum.push(sqn(sq) + ': ' + got + ' vs ' + Rnum.w[sq]);
    }
    check('числа на доске (сторона «белые») = давление белых', badNum.length === 0, badNum.slice(0, 5).join(' | '));

    A.setSide(-1);
    const gB = A.geom('A');
    check('сторона «чёрные»: доска перевёрнута для чисел', gB.hflip === true && gA.hflip === false,
      gA.hflip + '/' + gB.hflip);
    const drawnBlack = captureNumbers(() => A.setSide(-1));
    const mapB = new Map();
    for (const d of drawnBlack) {
      if (d.x < gB.margin || d.y < gB.margin) continue;
      const k = cellOfPoint(d.x, d.y, gB);
      if (k >= 0) mapB.set(k, d.n);
    }
    const badNumB = [];
    for (let sq = 0; sq < 64; sq++) {
      const got = mapB.has(sq) ? mapB.get(sq) : 0;
      if (got !== Rnum.b[sq]) badNumB.push(sqn(sq) + ': ' + got + ' vs ' + Rnum.b[sq]);
    }
    check('числа на доске (сторона «чёрные») = давление чёрных', badNumB.length === 0, badNumB.slice(0, 5).join(' | '));
    A.setSide(1);

    /* ---------- 13b. цвет заливки (пиксели канваса) ---------- */
    const pixelAt = (sq, fx, fy, g) => {
      let r = sq >> 3, f = sq & 7;
      if (g.hflip) { r = 7 - r; f = 7 - f; }
      const x = (g.margin + f * g.cell + g.cell * fx) * g.dpr;
      const y = (g.margin + r * g.cell + g.cell * fy) * g.dpr;
      const px = $('cvA').getContext('2d').getImageData(Math.round(x), Math.round(y), 1, 1).data;
      return { r: px[0], g: px[1], b: px[2] };
    };
    setChk('numbers', false);
    A.setFen(EMPTY);
    A.setSide(1);
    const gC = A.geom('A');
    const baseD4 = pixelAt(SQ('d4'), 0.7, 0.8, gC);
    const baseA1 = pixelAt(SQ('a1'), 0.7, 0.8, gC);
    A.setFen('8/8/8/3Q4/8/8/8/8 w - - 0 1');
    const pW = pixelAt(SQ('d4'), 0.7, 0.8, gC);
    check('белое давление — синяя заливка', pW.b > pW.r + 20, JSON.stringify(pW));
    const pNone = pixelAt(SQ('a1'), 0.7, 0.8, gC);
    check('клетка без давления не залита',
      pNone.r === baseA1.r && pNone.g === baseA1.g && pNone.b === baseA1.b,
      JSON.stringify(pNone) + ' vs ' + JSON.stringify(baseA1));
    A.setFen('8/8/8/3q4/8/8/8/8 w - - 0 1');
    A.setSide(-1);
    const gC2 = A.geom('A');
    const pB = pixelAt(SQ('d4'), 0.7, 0.8, gC2);
    check('чёрное давление — красная заливка', pB.r > pB.b + 20, JSON.stringify(pB));
    /* на стороне чёрных карта белых не рисуется: клетка под давлением белого ферзя чистая */
    A.setFen('8/8/8/3Q4/8/8/8/8 w - - 0 1');
    const pWhiteOnBlack = pixelAt(SQ('d4'), 0.7, 0.8, gC2);
    check('на стороне чёрных заливка белых не рисуется',
      pWhiteOnBlack.r === baseD4.r && pWhiteOnBlack.b === baseD4.b,
      JSON.stringify(pWhiteOnBlack) + ' vs ' + JSON.stringify(baseD4));
    A.setSide(1);
    setChk('numbers', true);
    A.setFen(START);
    cmpAll('после пиксельных проб', START, 'all', false);

    /* ---------- 13c. двойное покрытие: прострел на поле, которое бьёт блокер ---------- */
    const xrOf = (fen, block) => {
      A.setFen(fen);
      if (block) setSel('blockMode', block);
      return A.xray();
    };
    {
      const x = xrOf('4k3/8/8/8/8/8/4P3/3QK3 w - - 0 1', 'all');
      check('двойное покрытие: ферзь d1 через свою пешку e2 накрывает f3',
        x.w[SQ('f3')] === 9, 'f3=' + x.w[SQ('f3')]);
      check('двойное покрытие: g4 и h5 не считаются (дальше блокера)',
        x.w[SQ('g4')] === 0 && x.w[SQ('h5')] === 0, 'g4=' + x.w[SQ('g4')] + ' h5=' + x.w[SQ('h5')]);
      check('двойное покрытие не трогает основное давление', A.at('f3').w === 1, 'f3=' + A.at('f3').w);
      check('двойное покрытие попало в панель', /двойное покрытие: \d+ клет/.test($('xrayNote').textContent),
        $('xrayNote').textContent);
      const xo = xrOf('4k3/8/8/8/8/8/4P3/3QK3 w - - 0 1', 'own');
      check('двойное покрытие работает и при правиле «только свои»', xo.w[SQ('f3')] === 9, 'f3=' + xo.w[SQ('f3')]);
      const xa = xrOf('4k3/8/8/8/8/8/4P3/3QK3 w - - 0 1', 'none');
      check('при луче «насквозь» слой выключен', xa.w.every((v) => v === 0) && xa.b.every((v) => v === 0), '');
    }
    {
      const x = xrOf('4k3/8/8/8/8/8/3R4/3QK3 w - - 0 1', 'all');
      check('двойное покрытие: батарея Q+R по вертикали — только d3', x.w[SQ('d3')] === 9 && x.w[SQ('d4')] === 0,
        'd3=' + x.w[SQ('d3')] + ' d4=' + x.w[SQ('d4')]);
    }
    {
      const x = xrOf('4k3/8/8/8/8/n7/8/R3K3 w - - 0 1', 'all');
      check('конь на луче не считается прикрывающим блокером', x.w[SQ('a4')] === 0, 'a4=' + x.w[SQ('a4')]);
    }
    {
      const x = xrOf('R7/8/8/8/8/8/8/4K3 w - - 0 1', 'all');
      check('пустая линия не даёт двойного покрытия', x.w.every((v) => v === 0),
        'idx=' + JSON.stringify(x.w.map((v, i) => (v ? sqn(i) + ':' + v : null)).filter(Boolean)));
    }
    {
      /* ладья a1 закрыта своим королём на e1: король сам бьёт f1, значит ладья его дублирует */
      const x = xrOf('4k3/8/8/8/8/8/8/R3K3 w - - 0 1', 'all');
      check('блокер-король: ладья a1 добавляет контроль f1 и только его',
        x.w[SQ('f1')] === 5 && x.w[SQ('g1')] === 0, 'f1=' + x.w[SQ('f1')] + ' g1=' + x.w[SQ('g1')]);
    }
    {
      /* слой +N независим от чекбокса «Числа в клетках» */
      setChk('numbers', false);
      setChk('showXray', true);
      check('подсказка доски сообщает о слое +N', $('hintA').textContent.indexOf('+N') > 0, $('hintA').textContent);
      const seenX = [];
      const protoX = CanvasRenderingContext2D.prototype;
      const origX = protoX.fillText;
      protoX.fillText = function (t, x, y) {
        if (typeof t === 'string') seenX.push({ t: t, x: x, y: y });
        return origX.apply(this, arguments);
      };
      try { A.setFen('4k3/8/8/8/8/8/4P3/3QK3 w - - 0 1'); } finally { protoX.fillText = origX; }
      const gX = A.geom('A');
      const inCells = seenX.filter((d) => cellOfPoint(d.x, d.y, gX) >= 0);
      const plus = inCells.filter((d) => /^\+\d+$/.test(d.t));
      const digits = inCells.filter((d) => /^\d+$/.test(d.t));
      const xm = A.xray();
      const got = plus.map((d) => sqn(cellOfPoint(d.x, d.y, gX)) + ':' + d.t).sort().join(',');
      const want = [];
      for (let sq = 0; sq < 64; sq++) if (xm.w[sq]) want.push(sqn(sq) + ':+' + xm.w[sq]);
      check('слой +N рисуется при выключенных числах давления и совпадает с моделью',
        got === want.sort().join(',') && got.indexOf('f3:+9') >= 0, 'got=' + got + ' want=' + want.join(','));
      check('при выключенных числах в клетках нет цифр давления', digits.length === 0,
        JSON.stringify(digits));
      setChk('showXray', false);
      setChk('numbers', true);
      check('подсказка доски без слоя +N', $('hintA').textContent.indexOf('+N') < 0, $('hintA').textContent);
    }
    setSel('blockMode', 'all');
    A.setFen(START);

    /* ---------- 14. выгрузка, бенчмарк, ошибки ввода ---------- */
    $('csvBtn').click();
    check('CSV: сообщение в панели', $('fenMsg').textContent.indexOf('CSV') >= 0, $('fenMsg').textContent);

    $('benchBoth').click();
    const bo = $('benchOut').textContent;
    check('v1 против v2: есть ускорение', /ускорение ×\d/.test(bo), bo);
    check('v1 против v2: расхождений нет', /расхождений на 64 клетках: 0/.test(bo), bo);
    $('benchV2').click();
    check('стресс-тест v2 отработал', /мс\/пересчёт/.test($('benchOut').textContent), $('benchOut').textContent);

    $('fen').value = 'не fen';
    $('fenLoad').click();
    check('плохой FEN: сообщение', $('fenMsg').textContent.indexOf('Не разобрал') >= 0, $('fenMsg').textContent);
    check('плохой FEN: позиция не изменилась', A.fen() === canStart, A.fen());

    $('turnBtn').click();
    check('переключатель хода', A.fen().indexOf(' b ') > 0, A.fen());
    $('turnBtn').click();
    check('переключатель хода обратно', A.fen().indexOf(' w ') > 0, A.fen());

    $('flip').click();
    check('переворот: сторона чёрных и доска перевёрнута',
      A.view().side === -1 && A.geom('A').hflip === true && A.geom('A').heat === 'black',
      A.view().side + '/' + A.geom('A').hflip + '/' + A.geom('A').heat);
    $('flip').click();
    check('переворот обратно', A.view().side === 1 && A.geom('A').hflip === false,
      A.view().side + '/' + A.geom('A').hflip);

    setSel('blockMode', 'all');
    setChk('skipOrigin', true);

    /* ---------- 15. ссылка на позицию (адрес #fen~ход) ---------- */
    const fenHash = '8/8/8/8/8/8/4K3/4k3 b - - 0 1';
    A.setFen(fenHash);
    const link = A.hash();
    check('ссылка: позиция закодирована', link === '8_8_8_8_8_8_4K3_4k3~b', link);
    check('ссылка: попала в адрес страницы', String(location.hash) === '#' + link, String(location.hash));
    const back = A.applyHash('rnbqkbnr_pppppppp_8_8_8_8_PPPPPPPP_RNBQKBNR~w');
    check('ссылка: позиция восстановлена из адреса', back === START, String(back));
    cmpAll('ссылка: пересчёт после восстановления', START, 'all', false);
    check('ссылка: битый адрес отвергнут', A.applyHash('чепуха') === null);
    check('ссылка: позиция при битом адресе цела', A.fen() === START, A.fen());
    A.setFen(START);

    /* ---------- 17. режим «Перевес» (белые − чёрные) ---------- */
    {
      const sg = (v) => (v > 0 ? '+' + v : String(v));
      const netOf = (fen, opts) => {
        if (opts) A.setOptions(opts);
        A.setFen(fen);
        const o = A.options();
        const R = refModel(parseFen(fen), o.blockMode, !o.skipOrigin);
        const got = A.net();
        const bad = [];
        for (let sq = 0; sq < 64; sq++) {
          const want = R.w[sq] - R.b[sq];
          if (got[sq] !== want) bad.push(sqn(sq) + ': ' + got[sq] + ' vs ' + want);
        }
        return { R: R, got: got, bad: bad };
      };

      check('перевес: включён по умолчанию', bootMode === 'net / net / net', bootMode);
      check('перевес: при старте подсвечена кнопка «Перевес»', bootBtn === 'net', bootBtn);

      A.setMode('net');
      check('перевес: API включает режим (heat=net)', A.geom('A').heat === 'net' && A.view().view === 'net',
        A.geom('A').heat + ' / ' + A.view().view);

      let n = netOf(START);
      check('перевес = давление белых − чёрных (старт)', n.bad.length === 0, n.bad.slice(0, 4).join(' | '));
      n = netOf(MIDDLE);
      check('перевес = давление белых − чёрных (миддлгейм)', n.bad.length === 0, n.bad.slice(0, 4).join(' | '));
      n = netOf(ENDGAME);
      check('перевес = давление белых − чёрных (эндшпиль)', n.bad.length === 0, n.bad.slice(0, 4).join(' | '));
      const acc = n.got.reduce((s, v) => s + v, 0);
      const sN0 = A.summary();
      check('перевес: сумма по 64 клеткам = sumW − sumB', acc === sN0.sumW - sN0.sumB,
        acc + ' vs ' + (sN0.sumW - sN0.sumB));

      n = netOf(HANGING, { blockMode: 'own' });
      check('перевес: правило луча «только свои» учтено', n.bad.length === 0, n.bad.slice(0, 4).join(' | '));
      A.setOptions({ blockMode: 'all' });
      n = netOf(START, { skipOrigin: false });
      check('перевес: клетка под самой фигурой учтена', n.bad.length === 0, n.bad.slice(0, 4).join(' | '));
      A.setOptions({ skipOrigin: true });

      setSel('metric', 'count');
      check('перевес: переключение метрики не сбрасывает режим',
        A.mode() === 'net' && A.geom('A').heat === 'net', A.mode() + ' / ' + A.geom('A').heat);
      const Rcnt = refModel(parseFen(MIDDLE), 'all', false);
      A.setFen(MIDDLE);
      const gotCnt = A.net();
      const badCnt = [];
      for (let sq = 0; sq < 64; sq++) {
        const want = Rcnt.cw[sq] - Rcnt.cb[sq];
        if (gotCnt[sq] !== want) badCnt.push(sqn(sq) + ': ' + gotCnt[sq] + ' vs ' + want);
      }
      check('перевес в метрике «число атакующих»', badCnt.length === 0, badCnt.slice(0, 4).join(' | '));
      setSel('metric', 'weight');
      /* максимум шкалы, легенда, панель производительности */
      A.setFen(MIDDLE);
      const Rmax = refModel(parseFen(MIDDLE), 'all', false);
      let maxNet = 0;
      for (let sq = 0; sq < 64; sq++) maxNet = Math.max(maxNet, Math.abs(Rmax.w[sq] - Rmax.b[sq]));
      check('перевес: максимум шкалы = max|белые − чёрные|', A.maxes().net === maxNet,
        A.maxes().net + ' vs ' + maxNet);
      check('перевес: шкала подписана −max … +max',
        $('legendMin').textContent === '−' + maxNet && $('legendMax').textContent === '+' + maxNet,
        $('legendMin').textContent + ' … ' + $('legendMax').textContent);
      check('перевес: расходящийся градиент в легенде', $('rampBox').className === 'ramp n', $('rampBox').className);
      check('перевес: «максимум» на панели = шкала', $('perfMax').textContent === String(maxNet), $('perfMax').textContent);
      setChk('autoMax', false);
      check('перевес без авто-масштаба: фиксированная шкала 12',
        A.maxes().scale === 12 && $('legendMax').textContent === '+12',
        A.maxes().scale + ' / ' + $('legendMax').textContent);
      setChk('autoMax', true);
      /* числа в клетках — со знаком */
      A.setSide(1);
      const gN = A.geom('A');
      const drawnNet = [];
      const protoN = CanvasRenderingContext2D.prototype;
      const origN = protoN.fillText;
      protoN.fillText = function (t, x, y) {
        if (typeof t === 'string' && /^[+-]?\d+$/.test(t)) drawnNet.push({ t: t, x: x, y: y });
        return origN.apply(this, arguments);
      };
      try { A.setFen(MIDDLE); } finally { protoN.fillText = origN; }
      const mapN = new Map();
      for (const d of drawnNet) {
        if (d.x < gN.margin || d.y < gN.margin) continue;
        const k = cellOfPoint(d.x, d.y, gN);
        if (k >= 0) mapN.set(k, d.t);
      }
      const badSign = [];
      let plusCnt = 0, minusCnt = 0;
      for (let sq = 0; sq < 64; sq++) {
        const v = Rmax.w[sq] - Rmax.b[sq];
        if (v > 0) plusCnt++;
        if (v < 0) minusCnt++;
        const want = v === 0 ? '' : sg(v);
        const have = mapN.has(sq) ? mapN.get(sq) : '';
        if (have !== want) badSign.push(sqn(sq) + ' «' + have + '» вместо «' + want + '»');
      }
      check('перевес: числа в клетках со знаком (+/−)', badSign.length === 0, badSign.slice(0, 5).join(' | '));
      check('перевес: в позиции есть и плюсы, и минусы', plusCnt > 0 && minusCnt > 0, plusCnt + '/' + minusCnt);
      /* заливка: синий — белые, красный — чёрные, нейтраль — без заливки */
      setChk('numbers', false);
      A.setFen(EMPTY);
      const gP = A.geom('A');
      const baseE5 = pixelAt(SQ('e5'), 0.75, 0.8, gP);
      const baseA1 = pixelAt(SQ('a1'), 0.75, 0.8, gP);
      A.setFen('8/8/8/3Q4/8/8/8/8 w - - 0 1');
      const pPos = pixelAt(SQ('e5'), 0.75, 0.8, gP);
      check('перевес белых — синяя заливка', pPos.b > pPos.r + 20, JSON.stringify(pPos));
      const pZero = pixelAt(SQ('a1'), 0.75, 0.8, gP);
      check('перевес: клетка с нулевой разницей не залита',
        pZero.r === baseA1.r && pZero.g === baseA1.g && pZero.b === baseA1.b,
        JSON.stringify(pZero) + ' vs ' + JSON.stringify(baseA1));
      A.setFen('8/8/8/3q4/8/8/8/8 w - - 0 1');
      const pNeg = pixelAt(SQ('e5'), 0.75, 0.8, gP);
      check('перевес чёрных — красная заливка', pNeg.r > pNeg.b + 20, JSON.stringify(pNeg));
      A.setMode('side');
      const pQuiet = pixelAt(SQ('e5'), 0.75, 0.8, A.geom('A'));
      check('возврат в «Сторону»: чужое давление не рисуется',
        pQuiet.r === baseE5.r && pQuiet.g === baseE5.g && pQuiet.b === baseE5.b,
        JSON.stringify(pQuiet) + ' vs ' + JSON.stringify(baseE5));
      A.setMode('net');
      const pBack = pixelAt(SQ('e5'), 0.75, 0.8, A.geom('A'));
      check('перевес: повторное включение снова даёт разницу', pBack.r > pBack.b + 20, JSON.stringify(pBack));
      setChk('numbers', true);
      /* итоги — знаковая разница; списки остаются по выбранной стороне */
      A.setMode('net');
      A.setFen(MIDDLE);
      const sN = A.summary();
      const dSum = sN.sumW - sN.sumB, dCtl = sN.ctlW - sN.ctlB, dCtr = sN.ctrW - sN.ctrB;
      const dKing = sN.kingBlack.press - sN.kingWhite.press;
      check('перевес: заголовок итогов', /перевес/.test($('sideName').textContent), $('sideName').textContent);
      check('перевес: карточка давления = разница', $('sumSide').textContent === sg(dSum),
        $('sumSide').textContent + ' vs ' + sg(dSum));
      check('перевес: контроль клеток = разница', $('ctlSide').textContent === sg(dCtl),
        $('ctlSide').textContent + ' vs ' + sg(dCtl));
      check('перевес: центр = разница', $('ctrSide').textContent === sg(dCtr),
        $('ctrSide').textContent + ' vs ' + sg(dCtr));
      check('перевес: давление на короля = разница', $('kingSide').textContent === sg(dKing),
        $('kingSide').textContent + ' vs ' + sg(dKing));
      check('перевес: вердикт в терминах разницы',
        /перевес/.test($('verdict').textContent) && /контроль клеток/.test($('verdict').textContent),
        $('verdict').textContent.slice(0, 90));
      check('перевес: подпись «из 64» заменена', $('ctlOutOf').textContent !== 'из 64', $('ctlOutOf').textContent);
      const sumText = $('sumSide').textContent;
      A.setSide(-1);
      check('перевес: разница не зависит от выбранной стороны', $('sumSide').textContent === sumText,
        sumText + ' → ' + $('sumSide').textContent);
      check('переворот не сбрасывает режим перевеса',
        A.mode() === 'net' && A.geom('A').heat === 'net' && A.geom('A').hflip === true,
        A.mode() + '/' + A.geom('A').heat + '/' + A.geom('A').hflip);
      A.setSide(1);
      A.setFen(START);
      setChk('tipFollow', true);              // табличка у курсора по умолчанию скрыта
      pev(SQ('d2'), 'pointermove');
      check('перевес: в подсказке клетки есть строка «перевес»', /data-net="/.test($('tipA').innerHTML),
        $('tipA').innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90));
      setChk('tipFollow', false);
      check('перевес: слой «двойное покрытие» заблокирован и не упомянут',
        $('showXray').disabled === true && $('hintA').textContent.indexOf('+N') < 0,
        $('showXray').disabled + ' / ' + $('hintA').textContent);

      /* кнопки режима в шапке */
      const bNet = document.querySelector('#viewSeg button[data-view="net"]');
      const bSide = document.querySelector('#viewSeg button[data-view="side"]');
      check('перевес: кнопки «Сторона» и «Перевес» на месте',
        !!bNet && !!bSide && /Перевес/.test(bNet.textContent), bNet ? bNet.textContent : 'нет кнопки');
      bSide.click();
      check('кнопка «Сторона» возвращает карту по стороне',
        A.mode() === 'side' && A.geom('A').heat === 'white' && $('rampBox').className === 'ramp w',
        A.mode() + ' / ' + A.geom('A').heat + ' / ' + $('rampBox').className);
      check('кнопка «Сторона»: слой +N снова доступен', $('showXray').disabled === false,
        String($('showXray').disabled));
      check('кнопка «Сторона»: легенда 0 … max',
        $('legendMin').textContent === '0' && $('legendMax').textContent === String(A.maxes().scale),
        $('legendMin').textContent + ' … ' + $('legendMax').textContent);
      bNet.click();
      check('кнопка «Перевес» включает режим и подсвечивается',
        A.mode() === 'net' && bNet.classList.contains('on') && !bSide.classList.contains('on'),
        A.mode() + ' / ' + bNet.className + ' / ' + bSide.className);
      check('перевес: подпись доски', /Перевес/.test($('whoA').textContent), $('whoA').textContent);
      check('перевес: подсказка про цвета', /синий — давят белые/.test($('hintA').textContent),
        $('hintA').textContent);

      /* режим входит в options()/setOptions() */
      bSide.click();
      A.setOptions({ view: 'net' });
      check('перевес: режим сохраняется в options()',
        A.options().view === 'net' && A.geom('A').heat === 'net', A.options().view + ' / ' + A.geom('A').heat);
      A.setOptions({ view: 'side' });
      check('режим возвращается через options()', A.mode() === 'side' && A.geom('A').heat === 'white',
        A.mode() + ' / ' + A.geom('A').heat);

      A.setOptions({ blockMode: 'all', skipOrigin: true, metric: 'weight' });
      setChk('numbers', true);
      A.setMode('side');
      A.setSide(1);
      A.setFen(START);
      cmpAll('после проверок перевеса', START, 'all', false);
    }

    /* ---------- 18. фигуры под боем: кольца цветом атакующего и стрелки угроз ---------- */
    {
      /* Перехват Canvas API: какие дуги реально обводятся, каким цветом и толщиной. */
      const arcStrokes = (fn) => {
        const proto = CanvasRenderingContext2D.prototype;
        const oBegin = proto.beginPath, oArc = proto.arc, oStroke = proto.stroke;
        const out = [];
        let cur = null;
        proto.beginPath = function () { cur = null; return oBegin.apply(this, arguments); };
        proto.arc = function (x, y, r) { cur = { x: x, y: y, r: r }; return oArc.apply(this, arguments); };
        proto.stroke = function () {
          if (cur) out.push({ x: cur.x, y: cur.y, r: cur.r, color: rgbKey(this.strokeStyle), width: this.lineWidth });
          cur = null;
          return oStroke.apply(this, arguments);
        };
        try { fn(); } finally { proto.beginPath = oBegin; proto.arc = oArc; proto.stroke = oStroke; }
        return out;
      };
      /* Перехват линий: пунктир от атакующих фигур и постоянные стрелки угроз. */
      const lineStrokes = (fn) => {
        const proto = CanvasRenderingContext2D.prototype;
        const oBegin = proto.beginPath, oMove = proto.moveTo, oLine = proto.lineTo;
        const oStroke = proto.stroke, oDash = proto.setLineDash;
        const out = [];
        let hasLine = false, dash = [], p0 = null, p1 = null;
        proto.beginPath = function () { hasLine = false; p0 = p1 = null; return oBegin.apply(this, arguments); };
        proto.moveTo = function (x, y) { p0 = { x: x, y: y }; return oMove.apply(this, arguments); };
        proto.lineTo = function (x, y) { hasLine = true; p1 = { x: x, y: y }; return oLine.apply(this, arguments); };
        proto.setLineDash = function (d) { dash = (d || []).slice(); return oDash.apply(this, arguments); };
        proto.stroke = function () {
          if (hasLine) {
            out.push({ color: rgbKey(this.strokeStyle), width: this.lineWidth, dash: dash.slice(), p0: p0, p1: p1 });
          }
          hasLine = false;
          return oStroke.apply(this, arguments);
        };
        try { fn(); } finally {
          proto.beginPath = oBegin; proto.moveTo = oMove; proto.lineTo = oLine;
          proto.stroke = oStroke; proto.setLineDash = oDash;
        }
        return out;
      };
      const BLUE = '74,138,255', RED = '255,84,92';
      const ringAt = (list, name) => list.filter((d) => cellOfPoint(d.x, d.y, A.geom('A')) === SQ(name));

      A.setSide(1);
      /* «Ключевое поле» рисует уголки тем же пером (moveTo/lineTo) и цветом
         давящей стороны, поэтому на время перехвата линий его выключаем —
         иначе уголки попадут в счёт стрелок. */
      setChk('keySq', false);
      A.setFen(HANGING);
      $('cvA').dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));   // снять наведение
      const press = A.press();
      const fenBoard = parseFen(HANGING);
      const wantBlue = [], wantRed = [];
      for (let i = 0; i < 64; i++) {
        const p = fenBoard[i];
        if (!p) continue;
        if (p > 0 && press.b[i] > 0) wantRed.push(sqn(i));    // белая фигура, бьют чёрные
        if (p < 0 && press.w[i] > 0) wantBlue.push(sqn(i));   // чёрная фигура, бьют белые
      }
      setChk('numbers', false);                                // числа не мешают счёту дуг
      const rings = arcStrokes(() => setChk('rings', true));
      const blue = rings.filter((d) => d.color === BLUE).map((d) => sqn(cellOfPoint(d.x, d.y, A.geom('A')))).sort();
      const red = rings.filter((d) => d.color === RED).map((d) => sqn(cellOfPoint(d.x, d.y, A.geom('A')))).sort();
      check('обводка: чёрные фигуры под боем обведены синим (бьют белые)',
        blue.join(',') === wantBlue.sort().join(','), blue.join(',') + ' vs ' + wantBlue.join(','));
      check('обводка: белые фигуры под боем обведены красным (бьют чёрные)',
        red.join(',') === wantRed.sort().join(','), red.join(',') + ' vs ' + wantRed.join(','));
      check('обводка: в одной позиции видны оба цвета',
        blue.length > 0 && red.length > 0, 'синих ' + blue.length + ', красных ' + red.length);
      check('обводка: кольца только вокруг фигур, не вокруг пустых клеток',
        rings.length === wantBlue.length + wantRed.length, rings.length + ' vs ' + (wantBlue.length + wantRed.length));

      const cellPx = A.geom('A').cell;
      const thickW = Math.max(2, cellPx * 0.075), thinW = Math.max(2, cellPx * 0.038);
      const h5 = ringAt(rings, 'h5');
      check('обводка: висящий ферзь h5 — толстое красное кольцо',
        h5.length === 1 && h5[0].color === RED && Math.abs(h5[0].width - thickW) < 0.51,
        JSON.stringify(h5) + ' ожидали толщину ' + thickW.toFixed(2));
      const f7 = ringAt(rings, 'f7');
      check('обводка: прикрытая пешка f7 — тонкое синее кольцо',
        f7.length === 1 && f7[0].color === BLUE && Math.abs(f7[0].width - thinW) < 0.51,
        JSON.stringify(f7) + ' ожидали толщину ' + thinW.toFixed(2));
      check('обводка: у висящей фигуры кольцо толще, чем у прикрытой',
        h5.length === 1 && f7.length === 1 && h5[0].width > f7[0].width + 1,
        (h5[0] || {}).width + ' vs ' + (f7[0] || {}).width);
      const hungH = $('hung').textContent.replace(/\s+/g, ' ');
      check('список «Висят под боем»: ферзь h5 и пешка e4 помечены «не защищена»',
        /h5/.test(hungH) && /e4/.test(hungH) && /не защищена/.test(hungH), hungH);

      /* Постоянные стрелки угроз: кто бьёт висящие фигуры — видно без наведения. */
      const colorCount = (list, c) => list.filter((d) => d.color === c).length;
      check('стрелки: в позиции висят только ферзь h5 и пешка e4, обеих бьёт конь f6',
        A.threats().map((t) => t.from + '>' + t.to + '/' + t.side).join(',') === 'f6>h5/black,f6>e4/black',
        JSON.stringify(A.threats()));
      check('стрелки: прикрытая пешка f7 стрелку не получает',
        A.threats().every((t) => t.to !== 'f7'), JSON.stringify(A.threats()));

      $('cvA').dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));
      const staticLines = lineStrokes(() => pev(SQ('d3'), 'pointermove'));   // d3 пустая — линии только постоянные
      check('стрелки: видны без наведения — две красные (бьют чёрные)',
        colorCount(staticLines, RED) === 2 && colorCount(staticLines, BLUE) === 0,
        JSON.stringify(staticLines.map((d) => d.color)));
      check('стрелки: пунктирные, а не сплошные',
        staticLines.filter((d) => d.color === RED).every((d) => d.dash.length > 0),
        JSON.stringify(staticLines.map((d) => d.dash.length)));

      /* Галочка выключает слой целиком: и кольца, и стрелки. */
      const off = arcStrokes(() => setChk('rings', false));
      check('обводка: галочка «Обводить фигуры под боем» выключает кольца',
        off.every((d) => d.color !== BLUE && d.color !== RED), 'дуг: ' + off.length);
      const offLines = lineStrokes(() => pev(SQ('d3'), 'pointermove'));
      check('обводка: галочка выключает и стрелки угроз',
        colorCount(offLines, RED) === 0 && colorCount(offLines, BLUE) === 0,
        JSON.stringify(offLines.map((d) => d.color)));
      setChk('rings', true);

      /* Наведение: пунктир от тех, кто бьёт клетку; свои защитники не рисуются. */
      const hoverH5 = lineStrokes(() => pev(SQ('h5'), 'pointermove'));
      check('обводка: наведение на ферзя h5 добавляет удар чёрных пунктиром',
        colorCount(hoverH5, RED) > colorCount(staticLines, RED),
        colorCount(staticLines, RED) + ' -> ' + colorCount(hoverH5, RED));
      const hoverF7 = lineStrokes(() => pev(SQ('f7'), 'pointermove'));
      check('обводка: наведение на пешку f7 добавляет удар белых',
        colorCount(hoverF7, BLUE) > colorCount(staticLines, BLUE),
        colorCount(staticLines, BLUE) + ' -> ' + colorCount(hoverF7, BLUE));
      check('обводка: свои защитники в линии не попадают',
        colorCount(hoverF7, RED) === colorCount(staticLines, RED),
        colorCount(staticLines, RED) + ' -> ' + colorCount(hoverF7, RED));

      /* Прикрытая, но бьёт более дешёвая — тоже «висит»: толстое кольцо, стрелка,
         и в списке назван конкретный атакующий (глиф, клетка, вес). */
      A.setFen('4k3/8/2n5/8/3Q4/2P5/8/4K3 w - - 0 1');
      const cheapRings = arcStrokes(() => setChk('rings', true));
      const d4 = ringAt(cheapRings, 'd4');
      check('стрелки: прикрытый ферзь d4 под конём c6 всё равно висит',
        A.hanging('d4') === true, String(A.hanging('d4')));
      check('обводка: прикрытая, но бьёт более дешёвая — кольцо толстое',
        d4.length === 1 && Math.abs(d4[0].width - thickW) < 0.51,
        JSON.stringify(d4) + ' ожидали толщину ' + thickW.toFixed(2));
      check('стрелки: одна стрелка от коня c6 к ферзю d4',
        A.threats().length === 1 && A.threats()[0].from === 'c6' &&
        A.threats()[0].to === 'd4' && A.threats()[0].side === 'black',
        JSON.stringify(A.threats()));
      const hungText = $('hung').textContent.replace(/\s+/g, ' ');
      check('список «Висят под боем»: назван атакующий, а не только вес',
        /c6/.test(hungText) && /·3/.test(hungText), hungText);
      check('список «Висят под боем»: прикрытую фигуру не зовёт «не защищена»',
        /не защищена/.test(hungText) === false, hungText);

      $('cvA').dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));
      setChk('rings', true);
      setChk('numbers', true);
      setChk('keySq', true);
      A.setFen(START);
    }

    /* ---------- 19. связки и оценка размена (SEE-lite) ---------- */
    {
      A.setMode('side');
      A.setSide(1);
      A.setOptions({ blockMode: 'all', skipOrigin: true, metric: 'weight' });
      /* Перехват рамок: слой связок рисует strokeRect, кольца — дуги. */
      const rects = (fn) => {
        const proto = CanvasRenderingContext2D.prototype;
        const o = proto.strokeRect;
        const out = [];
        proto.strokeRect = function (x, y, w, h) {
          out.push({ x: x, y: y, w: w, h: h, color: rgbKey(this.strokeStyle) });
          return o.apply(this, arguments);
        };
        try { fn(); } finally { proto.strokeRect = o; }
        return out;
      };
      const VIOLET = '178,140,255';

      /* Конь e2 — единственный блокер между королём e1 и ладьёй e8. */
      const PIN_N = 'k3r3/8/8/8/8/8/4N3/4K3 w - - 0 1';
      A.setFen(PIN_N);
      const pins = A.pinned();
      check('связки: конь e2 связан ладьёй e8',
        pins.length === 1 && pins[0].sq === 'e2' && pins[0].by === 'e8', JSON.stringify(pins));
      check('связки: атаки связанного коня не считаются',
        A.at('c3').w === 0 && A.at('d4').w === 0 && A.at('g3').w === 0 && A.at('f4').w === 0,
        [A.at('c3').w, A.at('d4').w, A.at('g3').w, A.at('f4').w].join('/'));
      cmpAll('связки: конь e2 совпадает с эталоном', PIN_N, 'all', false);

      setChk('rings', true);
      const pr = rects(() => A.setFen(PIN_N));
      const frames = pr.filter((d) => d.color === VIOLET);
      check('связки: на доске пунктирная рамка вокруг связанного коня',
        frames.length === 1 && cellOfPoint(frames[0].x + frames[0].w / 2, frames[0].y + frames[0].h / 2,
          A.geom('A')) === SQ('e2'),
        JSON.stringify(frames) + ' ожидали клетку e2');
      const pinText = $('pinned').textContent.replace(/\s+/g, ' ');
      check('связки: список «Связки» называет связывающую фигуру',
        /e2/.test(pinText) && /e8/.test(pinText) && /связка/.test(pinText), pinText);

      /* Связанная ладья бьёт только вдоль линии связки. */
      const PIN_R = 'k2r4/8/8/8/8/8/3R4/3K4 w - - 0 1';
      A.setFen(PIN_R);
      check('связки: связанная ладья бьёт только вдоль линии связки',
        A.at('d5').w === 5 && A.at('d1').w === 5 && A.at('h2').w === 0 && A.at('a2').w === 0,
        [A.at('d5').w, A.at('d1').w, A.at('h2').w, A.at('a2').w].join('/'));
      cmpAll('связки: связанная ладья совпадает с эталоном', PIN_R, 'all', false);

      /* Защита связанной фигурой не считается: слон c3 остаётся без защиты. */
      const PIN_DEF = 'k3r3/8/8/8/1p6/2B5/4N3/4K3 w - - 0 1';
      A.setFen(PIN_DEF);
      check('связки: связанный конь не защищает слона c3',
        A.attackers('c3').white.length === 0, JSON.stringify(A.attackers('c3')));
      check('связки: слон c3 висит — защиты от связанного коня нет',
        A.hanging('c3') === true && A.seeLoss('c3') === 3,
        A.hanging('c3') + ' / −' + A.seeLoss('c3'));

      /* Король не «дешёвый атакующий»: прикрытый королём конь не висит. */
      A.setFen('8/8/8/4k3/3N4/4K3/8/8 w - - 0 1');
      check('размен: прикрытый королём конь не висит от чужого короля',
        A.hanging('d4') === false && A.seeLoss('d4') === 0,
        A.hanging('d4') + ' / ' + A.seeLoss('d4'));

      /* Размен в два хода: ладью бьют пешкой, пешку отыгрывают — теряем 4, не 5. */
      A.setFen('k7/8/4p3/3p4/4R3/5P2/8/7K w - - 0 1');
      check('размен: ладья e4 под пешкой d5 теряет 4, а не всю ладью',
        A.hanging('e4') === true && A.seeLoss('e4') === 4, '−' + A.seeLoss('e4'));
      const seeText = $('hung').textContent.replace(/\s+/g, ' ');
      check('размен: список «Висят под боем» показывает величину потери',
        /−4/.test(seeText) && /e4/.test(seeText), seeText);

      /* Равный размен висящим не считается: 1 − 1 = 0. */
      A.setFen('k7/8/8/3p4/4P3/5P2/8/7K w - - 0 1');
      check('размен: равный размен (пешка за пешку) не висит',
        A.hanging('e4') === false && A.seeLoss('e4') === 0, '−' + A.seeLoss('e4'));
      check('размен: удар по незащищённой пешке по-прежнему виден',
        A.hanging('d5') === true && A.seeLoss('d5') === 1, '−' + A.seeLoss('d5'));

      /* Случайные позиции (детерминированный ГПСЧ). Движок и эталонная модель
         обязаны совпасть по всем 64 клеткам: именно это ловит расхождение
         в правилах связок — руками все комбинации лучей не перебрать. */
      const LET = ['', 'p', 'n', 'b', 'r', 'q', 'k'];
      const fenOf = (b) => {
        let s = '';
        for (let r = 0; r < 8; r++) {
          let gap = 0;
          for (let f = 0; f < 8; f++) {
            const p = b[(r << 3) | f];
            if (!p) { gap++; continue; }
            if (gap) { s += gap; gap = 0; }
            s += p > 0 ? LET[p].toUpperCase() : LET[-p];
          }
          if (gap) s += gap;
          if (r < 7) s += '/';
        }
        return s + ' w - - 0 1';
      };
      let seed = 20241207;
      const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
      const badRnd = [];
      for (let it = 0; it < 40; it++) {
        const b = new Array(64).fill(0);
        b[rnd(64)] = 6;                                   // белый король
        let kb = rnd(64);
        while (b[kb]) kb = rnd(64);
        b[kb] = -6;                                       // чёрный король
        const pieces = 4 + rnd(7);
        for (let i = 0; i < pieces; i++) {
          const to = rnd(64);
          if (b[to]) continue;
          const t = 1 + rnd(5);
          b[to] = rnd(2) ? t : -t;
        }
        const fen = fenOf(b);
        A.setFen(fen);
        const R = refModel(parseFen(fen), 'all', false);
        const got = A.press();
        for (let sq2 = 0; sq2 < 64; sq2++) {
          if (got.w[sq2] !== R.w[sq2] || got.b[sq2] !== R.b[sq2]) {
            badRnd.push(fen + ' ' + sqn(sq2) + ': ' + got.w[sq2] + '/' + got.b[sq2] + ' vs ' + R.w[sq2] + '/' + R.b[sq2]);
          }
        }
      }
      check('связки: 40 случайных позиций сходятся с эталоном', badRnd.length === 0, badRnd.slice(0, 3).join(' | '));

      A.setOptions({ blockMode: 'all', skipOrigin: true });
      A.setFen(START);
    }
  }

  /* ================= 16. LIVE: Lichess (офлайн, сеть подменена) ================= */
  const idx = (n) => ((8 - Number(n[1])) << 3) | 'abcdefgh'.indexOf(n[0]);
  const enc = (s) => new TextEncoder().encode(s);
  const tick = (n) => {
    let p = Promise.resolve();
    for (let i = 0; i < (n || 1); i++) p = p.then(() => {});
    return p;
  };

  /* Заглушка fetch: отдаёт NDJSON кусками. hang=true — поток не закрывается. */
  function stubFetch(chunks, opts) {
    const cfg = opts || {};
    const orig = window.fetch;
    window.fetch = function () {
      if (cfg.status && cfg.status !== 200) {
        return Promise.resolve({
          ok: false, status: cfg.status, body: null,
          text: () => Promise.resolve(''), json: () => Promise.resolve({}),
        });
      }
      let i = 0;
      return Promise.resolve({
        ok: true, status: 200,
        body: {
          getReader() {
            return {
              read() {
                if (i < chunks.length) return Promise.resolve({ value: enc(chunks[i++]), done: false });
                if (cfg.hang) return new Promise(() => {});
                if (i === chunks.length) { i++; return Promise.resolve({ done: true, value: undefined }); }
                return new Promise(() => {});
              },
            };
          },
        },
        text: () => Promise.resolve(chunks.join('')),
        json: () => Promise.resolve({}),
      });
    };
    return { restore() { window.fetch = orig; } };
  }

  /* Заглушка по маршрутам: JSON для REST и «вечный» поток для стрима. */
  function stubRoutes(map, opts) {
    const cfg = opts || {};
    const orig = window.fetch;
    const calls = [];
    window.fetch = function (url, init) {
      const u = String(url);
      calls.push({
        method: (init && init.method) || 'GET',
        url: u,
        auth: init && init.headers ? init.headers.Authorization || '' : '',
      });
      for (const key in map) {
        if (u.indexOf(key) < 0) continue;
        /* Число в карте — «ответить таким кодом» (например, 403 без прав). */
        if (typeof map[key] === 'number') {
          return Promise.resolve({
            ok: false, status: map[key], body: null,
            text: () => Promise.resolve(''), json: () => Promise.resolve({}),
          });
        }
        if (map[key] === 'stream') {
          const chunks = cfg.chunks || [];
          let i = 0;
          return Promise.resolve({
            ok: true, status: 200,
            body: { getReader() { return { read() {
              if (i < chunks.length) return Promise.resolve({ value: enc(chunks[i++]), done: false });
              return new Promise(() => {});
            } }; } },
            text: () => Promise.resolve(chunks.join('')), json: () => Promise.resolve({}),
          });
        }
        return Promise.resolve({
          ok: true, status: 200, body: null,
          text: () => Promise.resolve(JSON.stringify(map[key])),
          json: () => Promise.resolve(map[key]),
        });
      }
      return Promise.resolve({
        ok: false, status: 404, body: null,
        text: () => Promise.resolve(''), json: () => Promise.resolve({}),
      });
    };
    return { calls, restore() { window.fetch = orig; } };
  }

  /* Настоящий формат TV-потока: событие помечено полем "t", данные — в "d". */
  const REAL_TV_FEED = [
    { t: 'featured', d: {
      id: 'mxB2MMGe', orientation: 'white',
      players: [
        { color: 'white', user: { name: 'Ucitelot', title: 'GM', id: 'ucitelot' }, rating: 2588, seconds: 182 },
        { color: 'black', user: { name: 'purpleblitz', id: 'purpleblitz' }, rating: 2378, seconds: 182 },
      ],
      fen: '6k1/6p1/6pp/1p6/1R6/7P/3n1KP1/8 w - - 0 45',
    } },
    { t: 'fen', d: { fen: '6k1/6p1/6pp/1R6/8/7P/3n1KP1/8 b - - 0 45', lm: 'b4b5', wc: 69, bc: 13 } },
    { t: 'fen', d: { fen: '6k1/6p1/6pp/1R6/4n3/7P/5KP1/8 w - - 1 46', lm: 'd2e4', wc: 69, bc: 13 } },
  ].map((e) => JSON.stringify(e)).join('\n') + '\n';

  /* Заглушка «сеть легла»: fetch падает так же, как браузер при обрыве. */
  function stubReject(err) {
    const orig = window.fetch;
    const fake = err || new TypeError('Failed to fetch');
    window.fetch = function () { return Promise.reject(fake); };
    return { restore() { window.fetch = orig; } };
  }

  const TV_FEED = [
    { type: 'featured', d: {
      id: 'AbCdEfGh', orientation: 'white', variant: { key: 'standard' }, speed: 'blitz', perf: 'blitz',
      players: [{ user: { name: 'AlphaHeads' }, rating: 2150, color: 'white' },
        { user: { name: 'BetaTester' }, rating: 2100, color: 'black' }],
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    } },
    { type: 'fen', d: { fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', lm: 'e2e4', wc: 180, bc: 180 } },
    { type: 'fen', d: { fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1', lm: 'e7e5', wc: 175, bc: 177 } },
    { type: 'fen', d: { fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2', lm: 'g1f3', wc: 172, bc: 175 } },
  ].map((e) => JSON.stringify(e)).join('\n') + '\n';

  const AFTER_NF3 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b - - 0 1';

  async function runLive() {
    /* ---------- 16.1 вкладка Live ---------- */
    const liveTab = document.querySelector('.tab[data-tab="live"]');
    check('Live: вкладка и панель на месте', !!liveTab && !!$('pane-live') && !!$('liveStatus'));
    if (liveTab) {
      liveTab.click();
      check('Live: вкладка открывает панель', $('pane-live').classList.contains('on'));
      document.querySelector('.tab[data-tab="analysis"]').click();
      check('Live: возврат на «Анализ»', $('pane-analysis').classList.contains('on'));
    }
    check('Live: автоследование за стороной выключено по умолчанию',
      bootFollow === false && A.live.state().follow === false,
      bootFollow + ' / ' + A.live.state().follow);

    /* ---------- 16.1a трансляция при открытии: настройки по умолчанию ---------- */
    check('Live: канал по умолчанию — rapid',
      bootChannel === 'rapid' && bootAuto.channel === 'rapid', bootChannel);
    check('Live: темп по умолчанию «не спеша» 0.9 с',
      bootPace === 900 && bootPaceValue === '900', bootPace + ' / ' + bootPaceValue);
    check('Live: галочка «включать при открытии» включена',
      bootAuto.checked === true && bootAuto.pref === true,
      String(bootAuto.checked) + ' / ' + String(bootAuto.pref));
    check('Live: в самотесте автозапуск выключен флагом страницы',
      bootAuto.want === false && /флаг/.test(bootAuto.why), bootAuto.why);
    check('Live: баннер трансляции в разметке есть и скрыт',
      !!$('onboard') && $('onboard').hidden === true && !!$('onboardNow') && !!$('onboardChan'),
      String(!!$('onboard')));
    check('Live: кнопки баннера на месте',
      !!$('onboardKeep') && !!$('onboardLive') && !!$('liveAuto'));
    /* Дальше темп держим нулевым: иначе ходы копятся в очереди показа и
       проверки «позиция применилась сразу» смотрят на старый кадр. */
    setSel('livePace', '0');
    A.live.setPace(0);

    /* ---------- 16.2 ходы UCI ---------- */
    let r = A.applyUci(START, 'e2e4');
    check('UCI: e2e4 → позиция', r && r.fen === 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b - - 0 1', r && r.fen);
    check('UCI: последний ход e2e4', r && r.last && r.last.from === idx('e2') && r.last.to === idx('e4'),
      r && JSON.stringify(r.last));
    r = A.applyUci('r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1', 'e1g1');
    check('UCI: рокировка e1g1', r && r.fen === 'r3k2r/8/8/8/8/8/8/R4RK1 b - - 0 1', r && r.fen);
    r = A.applyUci('r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1', 'e1c1');
    check('UCI: рокировка e1c1', r && r.fen === 'r3k2r/8/8/8/8/8/8/2KR3R b - - 0 1', r && r.fen);
    r = A.applyUci('r3k2r/8/8/8/8/8/8/R3K2R b - - 0 1', 'e8h8');
    check('UCI: Chess960-запись e8h8 у чёрных', r && r.fen === 'r4rk1/8/8/8/8/8/8/R3K2R w - - 0 1', r && r.fen);
    r = A.applyUci('4k3/8/8/3pP3/8/8/8/4K3 w - - 0 1', 'e5d6');
    check('UCI: взятие на проходе e5d6', r && r.fen === '4k3/8/3P4/8/8/8/8/4K3 b - - 0 1', r && r.fen);
    r = A.applyUci('4k3/2P5/8/8/8/8/8/4K3 w - - 0 1', 'c7c8q');
    check('UCI: превращение c7c8q', r && r.fen === '2Q1k3/8/8/8/8/8/8/4K3 b - - 0 1', r && r.fen);
    check('UCI: ход с пустой клетки отвергнут', A.applyUci(START, 'e4e5') === null);
    check('UCI: мусор отвергнут', A.applyUci(START, 'zz9') === null);
    check('UCI: разбор не трогает доску страницы', A.fen() === START, A.fen());

    /* ---------- 16.3 поток TV: куски режутся посреди строки ---------- */
    A.live.resetBuf();
    A.live.setRetryBase(1000000);
    const histBefore = A.historyLen();
    let stub = stubFetch([TV_FEED.slice(0, 47), TV_FEED.slice(47, 213), TV_FEED.slice(213)], { hang: true });
    try {
      setSel('liveMode', 'tv');
      setSel('liveChannel', 'blitz');
      setChk('liveFollow', true);          // автоследование теперь по умолчанию выключено
      A.live.start('tv');
      await tick(60);
    } finally { stub.restore(); }

    let st = A.live.state();
    check('Live TV: соединение активно', st.active === true && st.status === 'open',
      JSON.stringify({ active: st.active, status: st.status, note: st.note }));
    check('Live TV: URL — TV-канал blitz', st.url === 'https://lichess.org/api/tv/blitz/feed', st.url);
    check('Live TV: последний fen применён', A.fen() === AFTER_NF3, A.fen());
    check('Live TV: последний ход g1f3',
      !!A.view().lastMove && A.view().lastMove.from === 'g1' && A.view().lastMove.to === 'f3',
      JSON.stringify(A.view().lastMove));
    check('Live TV: доска повернулась за стороной', A.view().side === -1 && A.geom('A').hflip === true,
      A.view().side + '/' + A.geom('A').hflip);
    check('Live TV: автоследование включено галочкой', A.live.state().follow === true, String(A.live.state().follow));
    check('Live TV: в статусе имена игроков', /TV · blitz · AlphaHeads/.test(st.note) && /BetaTester/.test(st.note), st.note);
    check('Live TV: позиция не пишется в историю', A.historyLen() === histBefore,
      histBefore + ' → ' + A.historyLen());
    check('Live TV: адрес страницы не менялся', String(location.hash).indexOf('RNBQKB1R') < 0, String(location.hash));
    check('Live TV: события попали в журнал', st.log.length > 0 && /g1→f3/.test(st.log[0]), st.log[0]);

    /* ---------- 16.3b режим «Перевес» во время потока ---------- */
    A.setMode('net');
    check('Live TV + перевес: карта переключилась', A.geom('A').heat === 'net', A.geom('A').heat);
    check('Live TV + перевес: позиция из потока цела', A.fen() === AFTER_NF3, A.fen());
    const netSum = A.net().reduce((s, v) => s + v, 0);
    const sumLive = A.summary();
    check('Live TV + перевес: сумма разниц = sumW − sumB', netSum === sumLive.sumW - sumLive.sumB,
      netSum + ' vs ' + (sumLive.sumW - sumLive.sumB));
    A.setMode('side');
    check('Live TV: возврат в режим «сторона»',
      A.geom('A').heat === (A.view().side === -1 ? 'black' : 'white'), A.geom('A').heat);

    /* ---------- 16.4 пока идёт поток, доска только для чтения ---------- */
    const lockedFen = A.fen();
    pev(idx('d2'), 'pointerdown');
    pev(idx('d4'), 'pointermove');
    pev(idx('d4'), 'pointerup');
    check('Live: перетаскивание не меняет позицию', A.fen() === lockedFen, A.fen());
    check('Live: перетаскивание не выключает синхронизацию', A.live.state().active === true);
    $('cvA').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
    check('Live: правый клик не убирает фигуру', A.fen() === lockedFen, A.fen());

    A.live.stop('тест');
    st = A.live.state();
    check('Live: «Отключиться» гасит поток', st.active === false && st.status === 'idle', st.status + ' / ' + st.note);
    check('Live: кнопки вернулись в исходное состояние',
      $('liveConnect').disabled === false && $('liveStop').disabled === true &&
      $('liveConnect').textContent === 'Подключиться',
      $('liveConnect').disabled + '/' + $('liveStop').disabled + '/' + $('liveConnect').textContent);
    const beforeMove = A.fen();
    A.move('b1', 'c3');
    check('Live: после остановки доска снова редактируется',
      A.fen() !== beforeMove && /2N2N2/.test(A.fen()), A.fen());
    A.setFen(START);

    /* ---------- 16.4a автоследование: по умолчанию выключено, галочка включает ---------- */
    const tvPos = (fen, lm) => JSON.stringify({ t: 'fen', d: { fen: fen, lm: lm, wc: 60, bc: 55 } }) + '\n';
    A.live.setPace(0);
    A.live.resetBuf();
    A.setSide(1);
    setChk('liveFollow', false);
    A.live.feed(tvPos('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b - - 0 1', 'e2e4'));
    check('Live: без галочки доска не поворачивается за ходом',
      A.view().side === 1 && A.geom('A').hflip === false, A.view().side + '/' + A.geom('A').hflip);
    check('Live: без галочки позиция всё равно обновляется',
      A.fen() === 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b - - 0 1', A.fen());
    setChk('liveFollow', true);
    A.live.resetBuf();
    A.live.feed(tvPos('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b - - 0 1', 'g1f3'));
    check('Live: с галочкой сторона следует за ходом',
      A.view().side === -1 && A.geom('A').hflip === true, A.view().side + '/' + A.geom('A').hflip);
    setChk('liveFollow', false);
    A.setSide(1);
    A.live.resetBuf();
    A.setFen(START);

    /* ---------- 16.4b настоящий формат TV-потока: поле "t" вместо "type" ---------- */
    A.live.resetBuf();
    stub = stubFetch([REAL_TV_FEED], { hang: true });
    try {
      setSel('liveMode', 'tv');
      setSel('liveChannel', 'blitz');
      A.live.start('tv');
      await tick(60);
    } finally { stub.restore(); }
    st = A.live.state();
    check('Live TV: события с полем "t" разбираются',
      st.active === true && st.status === 'open' && st.log.length > 0, st.status + ' / ' + st.note);
    check('Live TV: настоящий featured дал позицию и id партии',
      A.fen() === '6k1/6p1/6pp/1R6/4n3/7P/5KP1/8 w - - 0 1' && st.gameId === 'mxB2MMGe',
      A.fen() + ' / ' + st.gameId);
    check('Live TV: в статусе игроки из "t"-события',
      /TV · blitz · Ucitelot 2588 — purpleblitz 2378/.test(st.note), st.note);
    check('Live TV: часы из настоящего события', /1:09 \/ 0:13/.test(st.note), st.note);
    check('Live TV: последний ход из настоящего события',
      !!A.view().lastMove && A.view().lastMove.from === 'd2' && A.view().lastMove.to === 'e4',
      JSON.stringify(A.view().lastMove));
    A.live.stop('тест');

    /* ---------- 16.4c пустой канал: 404 → следующий канал, а не ошибка ---------- */
    A.live.resetBuf();
    const origFetch404 = window.fetch;
    const tvCalls = [];
    window.fetch = function (url) {
      tvCalls.push(String(url));
      if (tvCalls.length === 1) {                  // первый запрос — пустой rapid
        return Promise.resolve({
          ok: false, status: 404, body: null,
          text: () => Promise.resolve(''), json: () => Promise.resolve({}),
        });
      }
      let k = 0;
      return Promise.resolve({
        ok: true, status: 200,
        body: { getReader() { return { read() {
          if (k === 0) { k++; return Promise.resolve({ value: enc(TV_FEED), done: false }); }
          return new Promise(() => {});
        } }; } },
        text: () => Promise.resolve(TV_FEED), json: () => Promise.resolve({}),
      });
    };
    try {
      setSel('liveMode', 'tv');
      setSel('liveChannel', 'rapid');
      A.live.start('tv');
      await tick(80);
    } finally { window.fetch = origFetch404; }
    st = A.live.state();
    check('Live TV: 404 в канале → берётся следующий канал',
      tvCalls.length >= 2 && /tv\/rapid\/feed$/.test(tvCalls[0]) && /tv\/classical\/feed$/.test(tvCalls[1]),
      tvCalls.join(' → '));
    check('Live TV: после смены канала поток открыт',
      st.active === true && st.channel === 'classical' && st.status === 'open',
      st.channel + ' / ' + st.status + ' / ' + st.note);
    check('Live TV: баннер показывает канал, с которого идёт поток',
      $('onboard').hidden === false && $('onboardChan').textContent === 'classical',
      $('onboardChan').textContent);
    A.live.stop('тест');

    A.live.resetBuf();
    stub = stubFetch([TV_FEED], {});
    try { await A.live.start('tv'); } finally { stub.restore(); }
    st = A.live.state();
    check('Live: закрытый поток уходит в переподключение',
      st.active === true && st.status === 'wait' && /переподключение/.test(st.note) && st.retries === 1,
      st.status + ' / ' + st.note + ' / ' + st.retries);
    A.live.stop('тест');

    stub = stubFetch([], { status: 429 });
    A.live.setRetryBase(1000000);
    try { await A.live.start('tv'); } finally { stub.restore(); }
    st = A.live.state();
    check('Live: 429 → пауза 60 с и понятное сообщение',
      st.status === 'wait' && /429/.test(st.note) && /60 с/.test(st.note), st.status + ' / ' + st.note);
    A.live.stop('тест');

    A.live.setToken('badtoken123');
    stub = stubFetch([], { status: 401 });
    try { await A.live.start('game'); } finally { stub.restore(); }
    st = A.live.state();
    check('Live: 401 → сообщение о токене, поток не открыт',
      st.active === false && st.status === 'error' && /401/.test(st.note), st.status + ' / ' + st.note);
    check('Live: токен не попадает в адрес страницы', String(location.hash).indexOf('badtoken') < 0, String(location.hash));
    A.live.setToken('');

    /* ---------- 16.6 Board API: gameFull и gameState ---------- */
    A.live.resetBuf();
    A.live.feed(JSON.stringify({
      type: 'gameFull', initialFen: 'startpos', variant: { key: 'standard' },
      white: { id: 'AlphaHeads', name: 'AlphaHeads' }, black: { id: 'BetaTester', aiLevel: 2 },
      state: { moves: 'e2e4 e7e5 g1f3 b8c6', status: 'started', wtime: 600000, btime: 595000 },
    }) + '\n');
    check('Live: gameFull разыгран по ходам',
      A.fen() === 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w - - 0 1', A.fen());
    check('Live: часы попали в статус', /10:00 \/ 9:55/.test(A.live.state().note), A.live.state().note);
    A.live.feed(JSON.stringify({
      type: 'gameState', moves: 'e2e4 e7e5 g1f3 b8c6 f1b5', status: 'started',
      wtime: 590000, btime: 580000, turn: 'black',
    }) + '\n');
    check('Live: gameState без fen доигран по ходам',
      A.fen() === 'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b - - 0 1', A.fen());
    check('Live: в статусе ход чёрных', /ход чёрных/.test(A.live.state().note), A.live.state().note);

    /* ---------- 16.7 вариант не из стандартных шахмат ---------- */
    A.live.feed(JSON.stringify({
      type: 'gameFull', initialFen: 'startpos', variant: { key: 'crazyhouse' },
      state: { moves: '', status: 'started' },
    }) + '\n');
    st = A.live.state();
    check('Live: вариант crazyhouse отвергнут',
      st.active === false && st.status === 'error' && /crazyhouse/.test(st.note), st.status + ' / ' + st.note);

    /* ---------- 16.8 ручной ввод выключает синхронизацию ---------- */
    A.live.resetBuf();
    stub = stubFetch([TV_FEED], { hang: true });
    try { A.live.start('tv'); await tick(60); } finally { stub.restore(); }
    check('Live: поток снова активен', A.live.state().active === true);
    $('fenLoad').click();
    st = A.live.state();
    check('Live: загрузка FEN руками выключает синхронизацию',
      st.active === false && /ручной ввод/.test(st.note), st.status + ' / ' + st.note);

    /* ---------- 16.9 своя партия с компьютером: создание и поток ---------- */
    A.live.resetBuf();
    A.live.setToken('tok123');
    const routes = stubRoutes({
      '/api/account/playing': { nowPlaying: [] },
      '/api/account': { username: 'AlphaHeads', id: 'alphaheads' },
      '/api/challenge/ai': { id: 'AiGaMe12', player: 'white', fen: 'startpos' },
      '/api/board/game/stream/': 'stream',
    }, { chunks: [JSON.stringify({
      type: 'gameFull', initialFen: 'startpos', variant: { key: 'standard' },
      white: { id: 'alphaheads', name: 'AlphaHeads' }, black: { id: 'stockfish', name: 'Stockfish level 3', aiLevel: 3 },
      state: { moves: 'e2e4 e7e5', status: 'started', wtime: 600000, btime: 600000 },
    }) + '\n'] });
    try {
      setSel('liveMode', 'ai');
      setSel('liveAiLevel', '3');
      setSel('liveColor', 'white');
      A.live.start('ai');
      await tick(90);
    } finally { routes.restore(); }
    st = A.live.state();
    check('Live AI: партия создана через challenge/ai', st.gameId === 'AiGaMe12', st.gameId);
    check('Live AI: цвет из ответа Lichess', st.color === 'white', String(st.color));
    check('Live AI: аккаунт подтверждён токеном', st.me === 'AlphaHeads', st.me);
    check('Live AI: поток партии открыт по Board API',
      st.active === true && st.url === 'https://lichess.org/api/board/game/stream/AiGaMe12' && st.kind === 'board',
      st.active + ' / ' + st.url + ' / ' + st.kind);
    check('Live AI: позиция из gameFull', A.fen() === 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w - - 0 1', A.fen());
    check('Live AI: POST на challenge/ai', routes.calls.some((c) => c.method === 'POST' && c.url.indexOf('/api/challenge/ai') > 0),
      JSON.stringify(routes.calls.map((c) => c.method + ' ' + c.url)));
    check('Live AI: токен уходит в Authorization',
      routes.calls.some((c) => c.auth === 'Bearer tok123'), JSON.stringify(routes.calls.map((c) => c.auth)));
    /* Ссылка на партию: игра идёт на lichess.org, карта только читает поток. */
    const linkBox = $('liveGameLink');
    const linkA = linkBox ? linkBox.querySelector('a') : null;
    check('Live AI: ссылка на партию ведёт на lichess.org',
      !!linkA && linkA.getAttribute('href') === 'https://lichess.org/AiGaMe12' &&
      linkA.getAttribute('rel') === 'noopener',
      linkA ? linkA.getAttribute('href') : 'ссылки нет');
    check('Live AI: ссылка видна под статусом',
      !!linkBox && linkBox.hidden === false && /партия:/.test(linkBox.textContent || ''),
      linkBox ? ('hidden=' + linkBox.hidden + ' «' + linkBox.textContent + '»') : 'нет блока');
    A.live.stop('тест');
    A.live.setToken('');
    setSel('liveMode', 'tv');
    check('Live: в режиме TV ссылки на партию нет',
      !!linkBox && linkBox.hidden === true, linkBox ? 'hidden=' + linkBox.hidden : 'нет блока');
    /* Ручной ввод id: ссылка появляется сразу, мусор её не создаёт. */
    setSel('liveMode', 'game');
    const idField = $('liveGameId');
    const typeId = (v) => { idField.value = v; idField.dispatchEvent(new Event('input', { bubbles: true })); };
    typeId('Zz9Qw8Er');
    check('Live: id из поля даёт ссылку на партию',
      !!linkBox && linkBox.hidden === false &&
      /lichess\.org\/Zz9Qw8Er/.test((linkBox.querySelector('a') || {}).href || ''),
      linkBox ? 'hidden=' + linkBox.hidden : 'нет блока');
    typeId('zz');
    check('Live: короткий id ссылку не создаёт', !!linkBox && linkBox.hidden === true,
      linkBox ? 'hidden=' + linkBox.hidden : 'нет блока');
    typeId('');
    setSel('liveMode', 'tv');

    /* ---------- 16.9b ход из приложения: Board API принимает UCI ---------- */
    A.live.resetBuf();
    A.live.setToken('tok123');
    const mvRoutes = stubRoutes({
      '/api/account': { username: 'AlphaHeads', id: 'alphaheads' },
      '/api/challenge/ai': { id: 'AiGaMe12', player: 'white' },
      '/api/board/game/stream/': 'stream',
      '/api/board/game/': { ok: true },
    }, { chunks: [JSON.stringify({
      type: 'gameFull', initialFen: 'startpos', variant: { key: 'standard' },
      white: { id: 'alphaheads', name: 'AlphaHeads' },
      black: { id: 'stockfish', name: 'Stockfish level 3', aiLevel: 3 },
      state: { moves: '', status: 'started', wtime: 600000, btime: 600000 },
    }) + '\n'] });
    const movesSent = () => mvRoutes.calls.filter((c) => c.url.indexOf('/move/') > 0)
      .map((c) => c.method + ' ' + c.url.replace('https://lichess.org/api/board/game/', ''));
    try {
      setSel('liveMode', 'ai');
      setSel('liveAiLevel', '3');
      setSel('liveColor', 'white');
      A.live.start('ai');
      await tick(90);
      st = A.live.state();
      check('Live AI: соперник распознан как компьютер', st.vsMachine === true, String(st.vsMachine));
      check('Live AI: свой ход можно перетаскивать', A.live.canMove() === true,
        st.status + ' / ' + st.color + ' / ' + A.view().turn);

      /* Настоящее перетаскивание: pointerdown → pointermove → pointerup на клетках. */
      A.setFen(START);
      pev(idx('e2'), 'pointerdown');
      pev(idx('e4'), 'pointermove');
      pev(idx('e4'), 'pointerup');
      await tick(5);
      check('Live AI: перетаскивание фигуры отправляет ход e2e4',
        movesSent().indexOf('POST AiGaMe12/move/e2e4') >= 0, JSON.stringify(movesSent()));
      check('Live AI: токен уходит в запрос хода',
        mvRoutes.calls.some((c) => c.url.indexOf('/move/') > 0 && c.auth === 'Bearer tok123'),
        JSON.stringify(mvRoutes.calls.filter((c) => c.url.indexOf('/move/') > 0).map((c) => c.auth)));
      check('Live AI: доска ждёт поток, фигура локально не сдвинута', A.fen() === START, A.fen());

      /* Поток вернул ход: позиция обновилась, теперь ход соперника. */
      A.live.feed(JSON.stringify({
        type: 'gameState', moves: 'e2e4', status: 'started', wtime: 600000, btime: 600000, turn: 'black',
      }) + '\n');
      check('Live AI: позиция пришла потоком, а не из drag',
        A.fen() === 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b - - 0 1', A.fen());
      check('Live AI: ход соперника перетаскиванием не отправляется',
        A.live.canMove() === false && (await A.live.move('e7', 'e5')) === 'notmine',
        String(A.live.canMove()));

      /* Превращение: сначала выбор фигуры, потом ход с суффиксом. */
      A.setFen('8/P6k/8/8/8/8/8/K7 w - - 0 1');
      const before = movesSent().length;
      const promoRes = await A.live.move('a7', 'a8');
      check('Live AI: превращение сначала спрашивает фигуру',
        promoRes === 'promo' && movesSent().length === before &&
        !!A.live.state().promo && A.live.state().promo.to === 'a8' && $('livePromo').hidden === false,
        promoRes + ' / ' + JSON.stringify(A.live.state().promo) + ' / hidden=' + $('livePromo').hidden);
      const promoBtn = $('livePromo').querySelector('[data-promo="n"]');
      if (promoBtn) promoBtn.click();
      await tick(5);
      check('Live AI: выбранная фигура уходит суффиксом a7a8n',
        movesSent().indexOf('POST AiGaMe12/move/a7a8n') >= 0 && $('livePromo').hidden === true,
        JSON.stringify(movesSent()) + ' / hidden=' + $('livePromo').hidden);

      /* Партия с человеком: доска остаётся только для чтения. */
      A.live.feed(JSON.stringify({
        type: 'gameFull', initialFen: 'startpos', variant: { key: 'standard' },
        white: { id: 'alphaheads', name: 'AlphaHeads' }, black: { id: 'human1', name: 'human1' },
        state: { moves: '', status: 'started' },
      }) + '\n');
      check('Live: партия с человеком — ходить из приложения нельзя',
        A.live.state().vsMachine === false && A.live.canMove() === false &&
        (await A.live.move('e2', 'e4')) === 'human',
        String(A.live.state().vsMachine) + ' / ' + String(A.live.canMove()));
    } finally { mvRoutes.restore(); }
    A.live.stop('тест');
    A.live.setToken('');
    A.live.resetBuf();
    setSel('liveMode', 'tv');

    /* ---------- 16.9c «Партия по id»: токен обязателен, публичный поток — резерв ---------- */
    /* Без токена нельзя отличить свою живую партию от чужой, поэтому режим
       «Партия по id» токена тоже требует — и до сети дело не доходит. */
    A.live.stop('тест');
    A.live.setToken('');
    A.live.resetBuf();
    setSel('liveMode', 'game');
    $('liveGameId').value = 'Zz9Qw8Er';
    const noTokRoutes = stubRoutes({});
    try {
      A.live.start('game');
      await tick(20);
      st = A.live.state();
    } finally { noTokRoutes.restore(); }
    check('Live по id: без токена не подключается (граница честной игры)',
      st.active === false && st.status === 'error' && /нужен токен/.test(st.note),
      st.active + ' / ' + st.status + ' / ' + st.note);
    check('Live по id: без токена нет ни одного запроса к lichess.org',
      noTokRoutes.calls.length === 0, JSON.stringify(noTokRoutes.calls.map((c) => c.url)));

    /* С токеном, но чужая/архивная партия: 403 от Board API → публичный поток,
       задержка ~3 полухода, ходы недоступны. */
    A.live.setToken('tok123');
    A.live.resetBuf();
    const fbRoutes = stubRoutes({
      '/api/account/playing': { nowPlaying: [] },
      '/api/account': { username: 'AlphaHeads', id: 'alphaheads' },
      '/api/board/game/stream/': 403,
      '/api/stream/game/': 'stream',
    }, { chunks: [JSON.stringify({
      type: 'gameFull', initialFen: 'startpos', variant: { key: 'standard' },
      white: { id: 'other1', name: 'other1' },
      black: { id: 'stockfish', name: 'Stockfish level 8', aiLevel: 8 },
      state: { moves: 'e2e4', status: 'started', wtime: 600000, btime: 600000, turn: 'black' },
    }) + '\n'] });
    try {
      $('liveGameId').value = 'Zz9Qw8Er';
      A.live.start('game');
      await tick(120);
      st = A.live.state();
      check('Live по id: 403 от Board API переводит на публичный поток',
        st.active === true && st.kind === 'public' &&
        st.url === 'https://lichess.org/api/stream/game/Zz9Qw8Er', st.kind + ' / ' + st.url);
      check('Live по id: публичный поток отдаёт позицию партии',
        A.fen() === 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b - - 0 1', A.fen());
      check('Live по id: в статусе сказано про задержку и чтение',
        /публичный поток/.test(st.note) && /задержка 3 полухода/.test(st.note), st.status + ' / ' + st.note);
      check('Live по id: в публичном потоке ход не отправляется',
        A.live.canMove() === false && (await A.live.move('g1', 'f3')) === 'readonly',
        String(A.live.canMove()));
    } finally { fbRoutes.restore(); }
    A.live.stop('тест');
    A.live.setToken('');
    A.live.resetBuf();
    $('liveGameId').value = '';
    setSel('liveMode', 'tv');

    /* ---------- 16.10 обрыв сети: понятная причина и резервный опрос TV ---------- */
    A.live.stop('тест');
    A.live.setToken('');
    A.live.setRetryBase(1000000);
    const netText = A.live.errorText(new TypeError('Failed to fetch'));
    check('Live: «Failed to fetch» переводится на русский',
      /lichess\.org не ответил/.test(netText) && netText.indexOf('Failed to fetch') < 0, netText);
    check('Live: AbortError не выдаётся за обрыв сети',
      A.live.errorText({ name: 'AbortError', message: 'The user aborted a request.' }) === 'запрос прерван',
      A.live.errorText({ name: 'AbortError', message: 'The user aborted a request.' }));
    check('Live: неизвестный сбой сохраняет исходный текст',
      /сеть: boom/.test(A.live.errorText(new Error('boom'))), A.live.errorText(new Error('boom')));

    /* сеть легла: поток не открывается, но приложение не сдаётся и не сыплет английским */
    stub = stubReject(new TypeError('Failed to fetch'));
    try {
      setSel('liveMode', 'tv');
      setSel('liveChannel', 'blitz');
      await A.live.start('tv');
      await tick(30);
    } finally { stub.restore(); }
    st = A.live.state();
    check('Live: обрыв сети → причина по-русски, без «Failed to fetch»',
      /lichess\.org не ответил/.test(st.note) && st.note.indexOf('Failed to fetch') < 0,
      st.status + ' / ' + st.note);
    check('Live TV: при обрыве включается резервный опрос',
      st.active === true && st.polling === true, st.active + '/' + st.polling);
    check('Live TV: статус объясняет про опрос', /опрос/i.test(st.note), st.note);

    /* опрос: короткий снимок потока — первый пакет featured и сразу закрытие */
    const POLL_FEN = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
    const POLL_FEED = [{
      type: 'featured', d: {
        id: 'ZzYyXx99', variant: { key: 'standard' },
        players: [{ user: { name: 'GammaPlayer' }, rating: 2600 },
          { user: { name: 'DeltaPlayer' }, rating: 2550 }],
        fen: POLL_FEN,
      },
    }].map((e) => JSON.stringify(e)).join('\n') + '\n';
    let tvRoutes = stubRoutes({ '/api/tv/': 'stream' }, { chunks: [POLL_FEED] });
    let polled;
    try { polled = await A.live.poll(); } finally { tvRoutes.restore(); }
    st = A.live.state();
    check('Live TV: опрос берёт позицию из первого пакета потока',
      polled === true && A.fen().indexOf('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b') === 0,
      polled + ' / ' + A.fen());
    check('Live TV: опрос запомнил id партии канала', st.gameId === 'ZzYyXx99', st.gameId);
    check('Live TV: в статусе игроки, канал и шаг опроса',
      /TV · blitz · GammaPlayer 2600 — DeltaPlayer 2550/.test(st.note) && /опрос 3 с/.test(st.note), st.note);

    const posLines = (log) => log.filter((l) => l.indexOf('позиция ·') === 0).length;
    const posBefore = posLines(st.log);
    tvRoutes = stubRoutes({ '/api/tv/': 'stream' }, { chunks: [POLL_FEED] });
    try { await A.live.poll(); } finally { tvRoutes.restore(); }
    st = A.live.state();
    check('Live TV: та же позиция не пишется в журнал второй раз',
      posLines(st.log) === posBefore && A.fen().indexOf('RNBQKB1R b') > 0,
      posBefore + ' → ' + posLines(st.log));

    const fenBeforeEmpty = A.fen();
    let emptyRes;
    tvRoutes = stubRoutes({ '/api/tv/': {} });
    try { emptyRes = await A.live.poll(); } finally { tvRoutes.restore(); }
    st = A.live.state();
    check('Live TV: в ответе нет позиции — ждём партию и не трогаем доску',
      emptyRes === false && A.fen() === fenBeforeEmpty && /нет позиции/.test(st.note),
      emptyRes + ' / ' + st.note);

    /* поток восстановился — опрос выключается сам */
    const origFetch = window.fetch;
    let reqs = 0;
    window.fetch = function () {
      reqs++;
      if (reqs === 1) return Promise.reject(new TypeError('Failed to fetch'));
      if (reqs === 2) {                       // снимок опроса: позиции не даём
        return Promise.resolve({
          ok: true, status: 200, body: null,
          text: () => Promise.resolve(''), json: () => Promise.resolve({}),
        });
      }
      let i = 0;                              // переподключённый поток
      return Promise.resolve({
        ok: true, status: 200,
        body: { getReader() { return { read() {
          if (i < 1) { i++; return Promise.resolve({ value: enc(TV_FEED), done: false }); }
          return new Promise(() => {});
        } }; } },
        text: () => Promise.resolve(''), json: () => Promise.resolve({}),
      });
    };
    try {
      await A.live.start('tv');        // первая попытка падает → включается опрос
      A.live.setRetryBase(5);          // liveGo сбрасывает базу на 1000 мс
      A.live.retry();                  // переподключение почти сразу
      await new Promise((res) => setTimeout(res, 60));
      await tick(40);
    } finally {
      window.fetch = origFetch;
      A.live.setRetryBase(1000000);
    }
    st = A.live.state();
    check('Live TV: поток восстановился — опрос выключен',
      st.active === true && st.polling === false && st.status === 'open' && reqs >= 3,
      st.active + '/' + st.polling + '/' + st.status + ' · запросов ' + reqs);
    check('Live TV: поток снова ведёт позицию', A.fen() === AFTER_NF3, A.fen());

    A.live.stop('тест');
    check('Live: остановка гасит и опрос',
      A.live.polling() === false && A.live.state().active === false,
      'polling=' + A.live.polling());

    /* после трёх неудач TV не выключается, а остаётся на опросе */
    stub = stubReject(new TypeError('Failed to fetch'));
    try {
      await A.live.start('tv');
      await tick(20);
      A.live.retry(); A.live.retry(); A.live.retry();
      await tick(20);
    } finally { stub.restore(); }
    st = A.live.state();
    check('Live TV: попытки кончились — синхронизация жива на опросе',
      st.active === true && st.polling === true && st.retries > 3,
      st.active + '/' + st.polling + '/' + st.retries);
    A.live.stop('тест');
    check('Live: опрос не включается при выключенной синхронизации',
      A.live.pollStart() === false && A.live.polling() === false);

    /* диагностика связи кнопкой */
    check('Live: кнопка «Проверить связь» на месте и включена',
      !!$('livePing') && $('livePing').disabled === false, String(!!$('livePing')));
    tvRoutes = stubRoutes({ '/api/tv/channels': { blitz: { user: { name: 'GammaPlayer' }, gameId: 'ZzYyXx99' } } });
    let netOk;
    try { netOk = await A.live.checkNet(); } finally { routes.restore(); }
    st = A.live.state();
    check('Live: «Проверить связь» — lichess.org отвечает',
      netOk === true && /связь есть/.test(st.note) && /связь есть/.test(st.log[0]),
      netOk + ' / ' + st.note);
    stub = stubReject(new TypeError('Failed to fetch'));
    let netBad;
    try {
      $('livePing').click();
      await tick(40);
      netBad = await A.live.checkNet();
    } finally { stub.restore(); }
    st = A.live.state();
    check('Live: «Проверить связь» — нет сети, причина по-русски',
      netBad === false && st.status === 'error' && /связи нет/.test(st.note) &&
      /lichess\.org не ответил/.test(st.note), netBad + ' / ' + st.note);
    check('Live: причина сбоя запоминается', /lichess\.org не ответил/.test(A.live.net()), A.live.net());

    /* ---------- 16.11 последний ход виден и не пролетает ---------- */
    A.live.stop('тест');
    A.live.resetBuf();
    A.live.setPace(0);
    check('Live: селектор темпа на месте с тремя вариантами',
      !!$('livePace') && $('livePace').options.length === 3,
      String(!!$('livePace')) + ' / ' + (($('livePace') || {}).options || []).length);
    check('Live: темп можно вернуть к «как приходит»', A.live.pace() === 0, String(A.live.pace()));
    setSel('livePace', '900');
    check('Live: селектор переключает темп', A.live.pace() === 900, String(A.live.pace()));
    setSel('livePace', '0');
    check('Live: темп возвращается к потоку', A.live.pace() === 0, String(A.live.pace()));

    /* рисование последнего хода: две рамки (откуда и куда) и стрелка поверх фигур */
    const proto2 = CanvasRenderingContext2D.prototype;
    const origRect2 = proto2.strokeRect, origLine2 = proto2.lineTo;
    const P1 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b - - 0 1';
    const P2 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w - - 0 1';
    const P3 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b - - 0 1';
    const tvMove = (fen, lm) => JSON.stringify({ t: 'fen', d: { fen: fen, lm: lm, wc: 60, bc: 55 } }) + '\n';
    const countDraw = (fn) => {
      const n = { rect: 0, line: 0 };
      proto2.strokeRect = function () { n.rect++; return origRect2.apply(this, arguments); };
      proto2.lineTo = function () { n.line++; return origLine2.apply(this, arguments); };
      try { fn(); } finally { proto2.strokeRect = origRect2; proto2.lineTo = origLine2; }
      return n;
    };
    const onDraw = countDraw(() => { A.live.feed(tvMove(P1, 'e2e4')); });
    check('Live: последний ход рисуется двумя клетками', onDraw.rect >= 2, JSON.stringify(onDraw));
    check('Live: откуда и куда соединены стрелкой', onDraw.line >= 2, JSON.stringify(onDraw));
    check('Live: подсветка знает стрелку e2→e4',
      A.view().lastMove.from === 'e2' && A.view().lastMove.to === 'e4', JSON.stringify(A.view().lastMove));
    check('Live: журнал пишет ход стрелкой', /e2→e4/.test(A.live.state().log[0]), A.live.state().log[0]);

    const offDraw = countDraw(() => { setChk('liveLast', false); });
    check('Live: галочка «Подсвечивать последний ход» выключает слой',
      offDraw.line === 0 && offDraw.rect <= onDraw.rect - 2,
      JSON.stringify(offDraw) + ' против ' + JSON.stringify(onDraw));
    setChk('liveLast', true);
    check('Live: подсветка не мешает модели', A.view().lastMove.to === 'e4', JSON.stringify(A.view().lastMove));

    /* темп: первая позиция сразу, следующие ждут и показывается самая свежая */
    A.live.setPace(120);
    A.live.feed(tvMove(P1, 'e2e4'));
    check('Live: первый ход при темпе показывается сразу', A.fen() === P1, A.fen());
    A.live.feed(tvMove(P2, 'e7e5'));
    A.live.feed(tvMove(P3, 'g1f3'));
    check('Live: быстрые ходы встают в очередь',
      A.fen() === P1 && A.live.hold() === 2, A.fen() + ' · очередь ' + A.live.hold());
    await new Promise((res) => setTimeout(res, 220));
    check('Live: доска догоняет поток самым свежим ходом',
      A.fen() === P3 && A.live.hold() === 0, A.fen() + ' · очередь ' + A.live.hold());
    check('Live: подсвечен последний ход из очереди',
      A.view().lastMove.from === 'g1' && A.view().lastMove.to === 'f3', JSON.stringify(A.view().lastMove));
    A.live.setPace(0);
    A.live.feed(tvMove(P1, 'e2e4'));
    check('Live: без темпа ход применяется сразу', A.fen() === P1, A.fen());

    A.live.setPace(120);
    A.live.feed(tvMove(P2, 'e7e5'));
    A.live.feed(tvMove(P3, 'g1f3'));
    A.live.stop('тест');
    check('Live: остановка чистит очередь темпа',
      A.live.hold() === 0 && A.live.state().active === false, 'очередь ' + A.live.hold());
    A.live.setPace(0);

    /* ---------- 16.10 трансляция при открытии: решение и запуск ---------- */
    const autoSave = { flag: window.__CHESS_NO_AUTOLIVE__, paceValue: $('livePace').value };
    window.__CHESS_NO_AUTOLIVE__ = false;
    /* Адрес за прогон успел получить позицию (#…~w) — а она отменяет автозапуск
       по делу. Для проверки самого автозапуска адрес должен быть чистым. */
    location.hash = '';
    A.live.setAuto(true);                 // галочка и запрет вкладки — в исходное
    A.live.stop('тест');
    let autoStub = stubFetch([TV_FEED], { hang: true });
    try {
      A.live.autoStart();
      await tick(60);
    } finally { autoStub.restore(); }
    st = A.live.state();
    check('Автотрансляция: поток TV-канала rapid',
      st.active === true && st.channel === 'rapid' && st.url === 'https://lichess.org/api/tv/rapid/feed',
      st.url);
    check('Автотрансляция: темп 0.9 с применён', A.live.pace() === 900, String(A.live.pace()));
    check('Автотрансляция: баннер показан и подписан',
      A.live.auto().banner === true && $('onboard').hidden === false &&
      $('onboardChan').textContent === 'rapid' && /AlphaHeads/.test($('onboardNow').textContent),
      $('onboardNow').textContent);
    const posBeforeKeep = A.fen();
    $('onboardKeep').click();
    st = A.live.state();
    check('«Разбирать самому»: поток выключен, баннер скрыт',
      st.active === false && $('onboard').hidden === true, st.status);
    check('«Разбирать самому»: позиция осталась на доске', A.fen() === posBeforeKeep, A.fen());
    check('«Разбирать самому»: открыт разбор', $('pane-analysis').classList.contains('on'));
    check('«Разбирать самому»: в этой вкладке трансляция больше не включается',
      A.live.auto().want === false && A.live.auto().tabOff === true, A.live.auto().why);
    A.live.setAuto(true);
    check('Галочка «при открытии» снимает запрет вкладки',
      A.live.auto().tabOff === false && A.live.auto().want === true, A.live.auto().why);
    A.live.setAuto(false);
    check('Снятая галочка отменяет трансляцию',
      A.live.auto().want === false && /галочка/.test(A.live.auto().why), A.live.auto().why);
    A.live.setAuto(true);
    check('Ссылка с позицией отменяет трансляцию', (function () {
      location.hash = '#8_8_8_8_3Q4_8_8_4K2k~b';
      const off = A.live.auto().want === false && /позиция/.test(A.live.auto().why);
      location.hash = '';
      return off && A.live.auto().want === true;
    })(), A.live.auto().why);
    window.__CHESS_NO_AUTOLIVE__ = autoSave.flag;
    $('livePace').value = autoSave.paceValue;
    A.live.setPace(0);
    setSel('livePace', '0');

    /* ---------- вернуть страницу в исходное состояние ---------- */
    A.live.stop('конец теста');
    A.live.resetBuf();
    A.setFen(START);
  }

  /* ================= 17. интерфейс: язык, справка, легенда ================= */
  const CYR = /[А-Яа-яЁё]/;
  const APP_CANON = 'https://godspace.github.io/chess_analysis/chess_analysis.html';
  const canonical = () => {
    const el = document.querySelector('link[rel="canonical"]');
    return el ? el.getAttribute('href') : '';
  };
  const ogUrl = () => {
    const el = document.querySelector('meta[property="og:url"]');
    return el ? el.getAttribute('content') : '';
  };
  const txt = (id) => { const el = $(id); return el ? el.textContent : ''; };
  const tabText = (t) => {
    const el = document.querySelector('.tab[data-tab="' + t + '"]');
    return el ? el.textContent : 'нет';
  };

  function runUi() {
    check('Язык: по умолчанию русский', A.lang() === 'ru' && document.documentElement.lang === 'ru',
      A.lang() + ' / ' + document.documentElement.lang);
    const keys = document.querySelectorAll('[data-i18n],[data-i18n-html]').length;
    check('Язык: разметка размечена для перевода (ключей ≥ 60)', keys >= 60, String(keys));
    const ruTab = tabText('analysis');

    A.setLang('en');
    check('Язык: вкладки переключаются на английский', tabText('analysis') === 'Analysis' && tabText('position') === 'Position',
      tabText('analysis') + ' / ' + tabText('position'));
    check('Язык: <html lang> становится en', document.documentElement.lang === 'en', document.documentElement.lang);
    check('Язык: заголовок страницы переведён', /control map/i.test(document.title), document.title);
    check('Язык: canonical следует за языком', canonical() === APP_CANON + '?lang=en', canonical());
    check('Язык: og:url следует за языком', ogUrl() === APP_CANON + '?lang=en', ogUrl());
    check('Язык: вердикт без кириллицы', !CYR.test(txt('verdict')), txt('verdict').slice(0, 60));
    check('Язык: шапка доски переведена', !CYR.test(txt('whoA')) && /(White|Net)/i.test(txt('whoA')), txt('whoA'));
    check('Язык: пустая клетка подписана по-английски', /Click a square/.test(txt('selBox')), txt('selBox').slice(0, 40));
    A.setLang('ru');
    check('Язык: возврат на русский', tabText('analysis') === ruTab && document.documentElement.lang === 'ru',
      tabText('analysis'));
    check('Язык: canonical возвращается на базовый адрес', canonical() === APP_CANON, canonical());
    check('Язык: og:url возвращается на базовый адрес', ogUrl() === APP_CANON, ogUrl());
    check('Язык: русский текст вернулся', CYR.test(txt('verdict')) && /(Белые|Перевес)/.test(txt('whoA')), txt('whoA'));

    check('Справка: диалог есть и закрыт', !!$('helpDlg') && $('helpDlg').open === false);
    A.help.open();
    check('Справка: открывается', $('helpDlg').open === true);
    A.help.close();
    check('Справка: закрывается', $('helpDlg').open === false);
    $('helpBtn2').click();
    check('Справка: ссылка в строке легенды открывает диалог', $('helpDlg').open === true);
    A.help.close();

    /* «Ключевое поле» включено по умолчанию: четыре чипа слоёв, чип ключевого
       поля и кнопка «как читать». */
    check('Легенда: пять чипов и «как читать»', $('legendChips').querySelectorAll('.chip').length === 6,
      String($('legendChips').querySelectorAll('.chip').length));
    check('Разметка: ссылка на стартовую страницу', !!document.querySelector('footer.foot a[href="index.html"]'));
    check('Разметка: встроенное окно выключено', A.embed() === false);
  }

  /* ================= 18. ключевое поле ================= */
  /* Слой «ключевое поле»: одна клетка на сторону. Он включён по умолчанию,
     поэтому проверяем, что чип и строка панели есть сразу, спокойная позиция
     даёт «точки срыва нет», тактическая — h5/f7, порог keyMin отсекает тихие
     кандидаты, а снятая галочка возвращает доску к прежнему виду. */
  function keyName(white) {
    const k = A.key(white);
    return k ? k.sq + ':' + k.score : '—';
  }

  function runKey() {
    check('Ключевое поле: по умолчанию слой включён',
      $('keySq').checked === true && A.options().keySq === true, String(A.options().keySq));
    const chip = $('chipKey');
    check('Ключевое поле: по умолчанию чип уже в легенде', !!chip, chip ? chip.className : 'нет');
    check('Ключевое поле: по умолчанию строка панели видна', $('keyNote').hidden === false,
      'hidden=' + $('keyNote').hidden);

    A.setFen(START);
    check('Ключевое поле: начальная позиция — кандидатов нет',
      A.key(true) === null && A.key(false) === null, keyName(true) + ' / ' + keyName(false));
    check('Ключевое поле: в спокойной позиции строка честно говорит «нет»',
      /нет/.test($('keyNote').textContent), $('keyNote').textContent);

    /* Тактическая позиция: висит ферзь h5, слабое поле f7 — слой называет их. */
    A.setFen(HANGING);
    check('Ключевое поле: чип подписан «уголки — ключевое поле»',
      !!chip && /ключевое поле/.test(chip.textContent), chip ? chip.textContent.trim() : 'нет');
    const noteText = $('keyNote').textContent;
    check('Ключевое поле: строка панели называет клетки и давление',
      $('keyNote').hidden === false && /h5/.test(noteText) && /f7/.test(noteText) && /давление/.test(noteText),
      noteText);

    /* Тактическая позиция: висит ферзь h5, слабое поле f7. */
    const kw = A.key(true), kb = A.key(false);
    check('Ключевое поле: висящий ферзь — ключ белых h5', !!kw && kw.sq === 'h5', keyName(true));
    check('Ключевое поле: слабое поле — ключ чёрных f7', !!kb && kb.sq === 'f7', keyName(false));
    if (kw) {
      const calc = (kw.stake + 0.5 * kw.load + 1.5 * kw.hole + kw.kzone) * kw.arm / kw.reserve;
      check('Ключевое поле: счёт сходится с формулой (ставка, нагрузка, дыра, плечо, резерв)',
        Math.abs(calc / kw.score - 1) < 0.01, calc.toFixed(2) + ' против ' + kw.score);
      check('Ключевое поле: все части счёта отдаются через API',
        ['sq', 'score', 'load', 'atk', 'def', 'arm', 'stake', 'hole', 'kzone', 'reserve']
          .every((k) => kw[k] !== undefined), Object.keys(kw).length + ' полей');
    }

    /* Спокойные позиции: слой молчит. */
    A.setFen(MIDDLE);
    check('Ключевое поле: спокойный миддлгейм — молчит',
      A.key(true) === null && A.key(false) === null, keyName(true) + ' / ' + keyName(false));
    A.setFen(ENDGAME);
    check('Ключевое поле: простой эндшпиль — молчит',
      A.key(true) === null && A.key(false) === null, keyName(true) + ' / ' + keyName(false));
    A.setFen(ATTACK);
    check('Ключевое поле: позиция «атака на короля» — молчит',
      A.key(true) === null && A.key(false) === null, keyName(true) + ' / ' + keyName(false));

    /* Калибровка порога: при нуле кандидат есть, но он дешевле порога 7. */
    A.setFen(MIDDLE);
    A.setOptions({ keyMin: 0 });
    const soft = A.key(true) || A.key(false);
    A.setOptions({ keyMin: 7 });
    check('Ключевое поле: спокойный кандидат дешевле порога 7',
      !!soft && soft.score < 7 && A.key(true) === null && A.key(false) === null,
      soft ? soft.sq + ':' + soft.score : 'нет кандидата');
    A.setFen(BATTERY);
    A.setOptions({ keyMin: 0 });
    const bat0 = A.key(true) || A.key(false);
    A.setOptions({ keyMin: 7 });
    const bat7 = A.key(true) || A.key(false);
    check('Ключевое поле: слабое поле под батареей проходит порог 7',
      !!bat7 && !!bat0 && bat7.score >= 7, bat7 ? bat7.sq + ':' + bat7.score : 'нет');

    /* Снятая галочка возвращает прежний вид, включённая — снова показывает слой. */
    A.setFen(START);
    setChk('keySq', false);
    check('Ключевое поле: снятая галочка убирает чип', !$('chipKey'),
      $('chipKey') ? 'остался' : 'нет');
    check('Ключевое поле: снятая галочка скрывает строку панели', $('keyNote').hidden === true,
      'hidden=' + $('keyNote').hidden);
    setChk('keySq', true);
    check('Ключевое поле: галочка включает слой обратно',
      A.options().keySq === true && !!$('chipKey') && $('keyNote').hidden === false,
      String(A.options().keySq) + ' / ' + ($('chipKey') ? 'чип' : 'нет'));
    A.setOptions({ keyMin: 7 });
  }

  /* ================= запуск и отчёт ================= */
  let fatal = null;

  function report() {
    const pre = document.createElement('pre');
    pre.id = 'TESTLOG';
    pre.style.cssText = 'white-space:pre-wrap;font:12px monospace;color:#dfe7f3;background:#000;padding:8px';
    pre.textContent = 'TESTS total=' + log.length + ' fails=' + fails +
      (fatal ? '\nEXCEPTION: ' + ((fatal && fatal.stack) || fatal) : '') +
      '\n' + log.join('\n');
    document.body.appendChild(pre);
    document.title = fails === 0 ? 'ALL-PASS' : 'FAIL-' + fails;
    console.log(pre.textContent);
  }

  /* Часть проверок асинхронная (поток fetch), поэтому отчёт строится в .then. */
  Promise.resolve()
    .then(() => {
      if (!A) throw new Error('window.__ANALYSIS__ не найден — скрипт страницы не выполнился');
      run();
      return runLive();
    })
    .then(runUi)
    .then(runKey)
    .catch((err) => {
      fatal = err;
      fails++;
    })
    .then(report);
})();


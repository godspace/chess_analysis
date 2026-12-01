/* Автотест для chess_analysis.html (v2).
   Запускается в headless Chrome через _run_selftest_v2.ps1:
   сверяет модель с независимой эталонной реализацией, проверяет симметрию
   белые/чёрные, висящие фигуры, отрисовку чисел и работу контролов. */
(function () {
  'use strict';

  const A = window.__ANALYSIS__;
  const log = [];
  let fails = 0;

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
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = board[r * 8 + f];
        if (!p) continue;
        const white = p > 0, type = Math.abs(p), w = REF_W[type];
        if (type === 1) {
          const rr = r + (white ? -1 : 1);
          if (rr >= 0 && rr < 8) {
            if (f > 0) add(rr, f - 1, white, w);
            if (f < 7) add(rr, f + 1, white, w);
          }
        } else if (type === 2 || type === 6) {
          for (const d of (type === 2 ? REF_KN : REF_ALL)) add(r + d[0], f + d[1], white, w);
        } else {
          const dirs = type === 3 ? REF_DIAG : type === 4 ? REF_ORTH : REF_ALL;
          for (const d of dirs) {
            let rr = r + d[0], ff = f + d[1];
            while (add(rr, ff, white, w)) { rr += d[0]; ff += d[1]; }
          }
        }
        if (countOrigin) {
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
  }

  /* ================= запуск и отчёт ================= */
  let fatal = null;
  try {
    if (!A) throw new Error('window.__ANALYSIS__ не найден — скрипт страницы не выполнился');
    run();
  } catch (err) {
    fatal = err;
    fails++;
  }

  const pre = document.createElement('pre');
  pre.id = 'TESTLOG';
  pre.style.cssText = 'white-space:pre-wrap;font:12px monospace;color:#dfe7f3;background:#000;padding:8px';
  pre.textContent = 'TESTS total=' + log.length + ' fails=' + fails +
    (fatal ? '\nEXCEPTION: ' + ((fatal && fatal.stack) || fatal) : '') +
    '\n' + log.join('\n');
  document.body.appendChild(pre);
  document.title = fails === 0 ? 'ALL-PASS' : 'FAIL-' + fails;
  console.log(pre.textContent);
})();


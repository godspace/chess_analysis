/* Автотест для chess_heatmap.html: независимая эталонная модель + сверка
   с тем, что страница реально нарисовала/посчитала. Запускается в headless Chrome. */
(function () {
  'use strict';

  const WT = [0, 1, 3, 3, 5, 9, 1];
  const ORTH = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const ALL8 = ORTH.concat(DIAG);
  const KN = [[-2, -1], [-1, -2], [1, -2], [2, -1], [2, 1], [1, 2], [-1, 2], [-2, 1]];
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

  // Эталон: те же правила, но написано иначе (x/y, накопители в объекте).
  function ref(board, blockMode, countOrigin) {
    const hw = new Array(64).fill(0), hb = new Array(64).fill(0);
    const cw = new Array(64).fill(0), cb = new Array(64).fill(0);
    const acc = { hw, hb, cw, cb };
    function add(rr, ff, white, w) {
      if (rr < 0 || rr > 7 || ff < 0 || ff > 7) return false;
      const t = rr * 8 + ff;
      if (white) { hw[t] += w; cw[t]++; } else { hb[t] += w; cb[t]++; }
      const occ = board[t];
      if (blockMode === 'none' || occ === 0) return true;
      if (blockMode === 'own') return (occ > 0) !== white;
      return false;
    }
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = board[r * 8 + f];
        if (!p) continue;
        const white = p > 0, type = Math.abs(p), w = WT[type];
        if (type === 1) {
          const rr = r + (white ? -1 : 1);
          if (rr >= 0 && rr < 8) {
            if (f > 0) add(rr, f - 1, white, w);
            if (f < 7) add(rr, f + 1, white, w);
          }
        } else if (type === 2) {
          for (const d of KN) add(r + d[0], f + d[1], white, w);
        } else if (type === 6) {
          for (const d of ALL8) add(r + d[0], f + d[1], white, w);
        } else {
          const dirs = type === 3 ? DIAG : type === 4 ? ORTH : ALL8;
          for (const d of dirs) {
            let rr = r + d[0], ff = f + d[1];
            while (add(rr, ff, white, w)) { rr += d[0]; ff += d[1]; }
          }
        }
        if (countOrigin) {
          const t = r * 8 + f;
          if (white) { hw[t] += w; cw[t]++; } else { hb[t] += w; cb[t]++; }
        }
      }
    }
    acc.sumW = hw.reduce((a, b) => a + b, 0);
    acc.sumB = hb.reduce((a, b) => a + b, 0);
    acc.cntSum = cw.reduce((a, b) => a + b, 0) + cb.reduce((a, b) => a + b, 0);
    acc.cntMax = Math.max.apply(null, cw.concat(cb));
    acc.sqName = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3));
    return acc;
  }

  const log = [];
  let fails = 0;
  function check(name, ok, detail) {
    if (!ok) fails++;
    log.push((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : ''));
  }

  /* ---------------- доступ к странице ---------------- */
  const cv = document.getElementById('cv');
  const tip = document.getElementById('tip');
  const $ = (id) => document.getElementById(id);

  function geom() {
    const rect = cv.getBoundingClientRect();
    const size = Math.min(rect.width, rect.height);
    const margin = Math.max(14, Math.round(size * 0.045));
    return { rect, margin, cell: (size - margin * 2) / 8 };
  }

  function center(sq) {
    const g = geom();
    const r = sq >> 3, f = sq & 7;
    return {
      x: g.rect.left + g.margin + f * g.cell + g.cell / 2,
      y: g.rect.top + g.margin + r * g.cell + g.cell / 2,
    };
  }

  function pev(sq, type, extra) {
    const p = center(sq);
    const init = {
      clientX: p.x, clientY: p.y, bubbles: true, cancelable: true,
      pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1,
    };
    if (extra) Object.assign(init, extra);
    cv.dispatchEvent(new PointerEvent(type, init));
  }

  function tipVals(sq) {
    pev(sq, 'pointermove');
    const w = /class="w">(\d+)/.exec(tip.innerHTML);
    const b = /class="b">(\d+)/.exec(tip.innerHTML);
    return [w ? Number(w[1]) : -1, b ? Number(b[1]) : -1];
  }

  function readPage() {
    const out = new Array(64);
    for (let sq = 0; sq < 64; sq++) out[sq] = tipVals(sq);
    return out;
  }

  function stats() {
    return {
      time: $('stTime').textContent,
      ops: Number($('stOps').textContent),
      max: Number($('stMax').textContent),
      sum: Number($('stSum').textContent),
    };
  }

  const sqn = (i) => 'abcdefgh'[i & 7] + (8 - (i >> 3));
  const maxOf = (a) => a.reduce((m, v) => (v > m ? v : m), -Infinity);
  const sumOf = (a) => a.reduce((s, v) => s + v, 0);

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
  function preset(name) { document.querySelector('[data-preset="' + name + '"]').click(); }

  /* ---------------- сверки ---------------- */
  function cmpBoard(label, board, blockMode, countOrigin) {
    const R = ref(board, blockMode, countOrigin);
    const S = stats();
    const sums = R.hw.map((v, i) => v + R.hb[i]);
    check(label + ' stSum', S.sum === sumOf(sums), 'page=' + S.sum + ' ref=' + sumOf(sums));
    check(label + ' stMax', S.max === maxOf(sums), 'page=' + S.max + ' ref=' + maxOf(sums));
    const expectedOps = sumOf(R.cw) + sumOf(R.cb);
    check(label + ' stOps', S.ops === expectedOps, 'page=' + S.ops + ' ref=' + expectedOps);
    const page = readPage();
    const bad = [];
    for (let sq = 0; sq < 64; sq++) {
      if (page[sq][0] !== R.hw[sq] || page[sq][1] !== R.hb[sq]) {
        bad.push(sqn(sq) + ': page ' + page[sq][0] + '/' + page[sq][1] +
          ' vs ref ' + R.hw[sq] + '/' + R.hb[sq]);
      }
    }
    check(label + ' 64 клетки', bad.length === 0, bad.slice(0, 5).join(' | '));
    return R;
  }

  function cmpSpots(label, spots) {
    let ok = true;
    const details = [];
    for (const name in spots) {
      const f = 'abcdefgh'.indexOf(name[0]);
      const r = 8 - Number(name[1]);
      const got = tipVals(r * 8 + f);
      const want = spots[name];
      if (got[0] !== want[0] || got[1] !== want[1]) {
        ok = false;
        details.push(name + ': page ' + got[0] + '/' + got[1] + ' vs расчёт ' + want[0] + '/' + want[1]);
      }
    }
    check(label, ok, details.join(' | '));
  }

  /* ---------------- сценарий ---------------- */
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
  const MID = 'r1bqk2r/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP3PPP/R2QKB1R';
  const END = '8/5k2/8/3p4/3P4/8/5K2/8';
  const BAT = '6k1/5ppp/8/8/6Q1/8/5PPP/6RK';

  function run() {
    check('canvas получил размер', cv.width > 0 && cv.height > 0, cv.width + 'x' + cv.height);

    /* 1. Начальная позиция */
    let R = cmpBoard('старт', parseFen(START), 'all', false);
    cmpSpots('старт: ручной расчёт d2=16 e3=2 a3=4 b1=5 c1=9 e6=0/2 a1=0', {
      d2: [16, 0], e3: [2, 0], a3: [4, 0], b1: [5, 0], c1: [9, 0], e6: [0, 2], a1: [0, 0],
    });
    check('старт: время пересчёта заполнено', /\d/.test($('stTime').textContent), $('stTime').textContent);

    /* 2. Пресеты */
    preset('middle');
    cmpBoard('миддлгейм', parseFen(MID), 'all', false);
    preset('endgame');
    cmpBoard('эндшпиль', parseFen(END), 'all', false);
    preset('battery');
    cmpBoard('батарея', parseFen(BAT), 'all', false);
    cmpSpots('батарея: ручной расчёт g2=15 g7=9/1 g3=11', {
      g2: [15, 0], g7: [9, 1], g3: [11, 0],
    });
    preset('empty');
    check('пустая доска: сумма 0', stats().sum === 0 && stats().max === 0, JSON.stringify(stats()));

    /* 3. Модель лучей */
    preset('start');
    setSel('blockMode', 'none');
    cmpBoard('луч насквозь', parseFen(START), 'none', false);
    setSel('blockMode', 'own');
    cmpBoard('свои блокируют, чужие нет', parseFen(START), 'own', false);
    setSel('blockMode', 'all');

    setChk('skipOrigin', false);
    cmpBoard('считаем клетку под фигурой', parseFen(START), 'all', true);
    setChk('skipOrigin', true);

    /* 4. Режимы отображения */
    const bStart = parseFen(START);
    R = ref(bStart, 'all', false);
    setSel('mode', 'net');
    const net = R.hw.map((v, i) => Math.abs(v - R.hb[i]));
    check('net: максимум', Number($('stMax').textContent) === maxOf(net),
      'page=' + $('stMax').textContent + ' ref=' + maxOf(net));
    setSel('mode', 'white');
    check('white: максимум', Number($('stMax').textContent) === maxOf(R.hw),
      'page=' + $('stMax').textContent + ' ref=' + maxOf(R.hw));
    setSel('mode', 'sum');

    setSel('metric', 'count');
    const cnt = R.cw.map((v, i) => v + R.cb[i]);
    check('count: максимум', Number($('stMax').textContent) === maxOf(cnt),
      'page=' + $('stMax').textContent + ' ref=' + maxOf(cnt));
    check('count: сумма', Number($('stSum').textContent) === sumOf(cnt),
      'page=' + $('stSum').textContent + ' ref=' + sumOf(cnt));
    setSel('metric', 'weight');

    /* 5. Нормировка / легенда */
    check('autoMax: легенда = максимум', $('legendMax').textContent === $('stMax').textContent,
      $('legendMax').textContent + ' vs ' + $('stMax').textContent);
    setChk('autoMax', false);
    check('autoMax off: легенда 16', $('legendMax').textContent === '16', $('legendMax').textContent);
    setChk('autoMax', true);
    setChk('numbers', false);
    setChk('numbers', true);
    $('gamma').value = '1.5';
    $('gamma').dispatchEvent(new Event('input', { bubbles: true }));

    /* 6. Перетаскивание e2-e4 и удаление ПКМ */
    const before = stats();
    pev(52, 'pointerdown');
    pev(36, 'pointermove');
    pev(36, 'pointerup');
    const moved = bStart.slice();
    moved[36] = moved[52];
    moved[52] = 0;
    cmpBoard('после e2-e4', moved, 'all', false);
    check('перетаскивание пересчитало карту', stats().sum !== before.sum,
      before.sum + ' -> ' + stats().sum);

    const c36 = center(36);
    cv.dispatchEvent(new MouseEvent('contextmenu', {
      clientX: c36.x, clientY: c36.y, bubbles: true, cancelable: true,
    }));
    const removed = moved.slice();
    removed[36] = 0;
    cmpBoard('после удаления ПКМ на e4', removed, 'all', false);

    /* 7. Стресс-тест */
    $('bench').click();
    check('стресс-тест отработал', /µs/.test($('bench').textContent), $('bench').textContent);

    /* 8. Возврат к старту */
    preset('start');
    check('возврат к старту', stats().sum === sumOf(R.hw.map((v, i) => v + R.hb[i])),
      JSON.stringify(stats()));

    /* 9. Числа на канвасе должны стоять в своих клетках */
    const drawn = [];
    const proto = CanvasRenderingContext2D.prototype;
    const origFillText = proto.fillText;
    proto.fillText = function (t, x, y) {
      if (typeof t === 'string' && /^-?\d+$/.test(t)) drawn.push([Number(t), x, y]);
      return origFillText.apply(this, arguments);
    };
    setSel('mode', 'white');
    drawn.length = 0;
    setSel('mode', 'sum');
    proto.fillText = origFillText;

    const gg = geom();
    const nums = new Map();
    for (const item of drawn) {
      const x = item[1], y = item[2];
      if (x < gg.margin || y < gg.margin) continue;   // подписи координат
      const f = Math.floor((x - gg.margin) / gg.cell);
      const r = Math.floor((y - gg.margin) / gg.cell);
      if (f < 0 || f > 7 || r < 0 || r > 7) continue;
      nums.set(r * 8 + f, item[0]);
    }
    const badNums = [];
    for (let sq = 0; sq < 64; sq++) {
      const want = R.hw[sq] + R.hb[sq];
      const got = nums.has(sq) ? nums.get(sq) : 0;
      if (got !== want) badNums.push(sqn(sq) + ': канвас ' + got + ' vs ' + want);
    }
    check('числа на канвасе совпадают с давлением', badNums.length === 0,
      badNums.slice(0, 6).join(' | '));
  }

  let fatal = null;
  try {
    run();
  } catch (e) {
    fatal = e;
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
})();

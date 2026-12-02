# Собирает chess_analysis.html + _selftest_v2.js во временную страницу и прогоняет
# автотесты в headless Chrome/Edge.
#   Стадия 1 — проверки в песочнице страницы (сравнение с независимой моделью).
#   Стадия 2 — «холодный старт»: страница открывается по ссылке #fen~ход и должна
#               поднять позицию из адреса.
# Отчёт печатается и пишется в _selftest_v2_report.txt.
# Запуск:  powershell -ExecutionPolicy Bypass -File .\_run_selftest_v2.ps1
$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path

$browser = @(
  'C:\Program Files\Google\Chrome\Application\chrome.exe',
  'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
  'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
  'C:\Program Files\Microsoft\Edge\Application\msedge.exe'
) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $browser) { throw 'Chrome или Edge не найден' }

$utf8 = New-Object System.Text.UTF8Encoding($false)
$tmp = $env:TEMP
$userDir = Join-Path $tmp 'chess_analysis_selftest_profile'

function Read-WithRetry([string]$path) {
  for ($i = 0; $i -lt 24; $i++) {
    try { return [System.IO.File]::ReadAllText($path, [System.Text.Encoding]::UTF8) } catch { Start-Sleep -Milliseconds 250 }
  }
  throw "Не удалось прочитать $path"
}

function Invoke-Browser([string]$uri, [string]$outPath, [string]$errPath, [int]$timeoutMs) {
  foreach ($f in @($outPath, $errPath)) { if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f } }
  $chromeArgs = @('--headless=new', '--disable-gpu', '--no-sandbox', '--allow-file-access-from-files',
                  '--no-first-run', '--no-default-browser-check', '--disable-extensions',
                  '--window-size=1280,900', "--user-data-dir=$userDir",
                  '--virtual-time-budget=20000', '--dump-dom', $uri)
  $proc = Start-Process -FilePath $browser -ArgumentList $chromeArgs -PassThru -NoNewWindow `
    -RedirectStandardOutput $outPath -RedirectStandardError $errPath
  if (-not $proc.WaitForExit($timeoutMs)) {
    try { $proc.Kill() } catch { }
    throw "Браузер не завершился за $timeoutMs мс ($uri)"
  }
  Start-Sleep -Milliseconds 400
  return (Read-WithRetry $outPath)
}

function Text-Of($dom, [string]$id) {
  $m = [regex]::Match($dom, 'id="' + $id + '"[^>]*>([\s\S]*?)</pre>')
  if ($m.Success) { return [System.Net.WebUtility]::HtmlDecode($m.Groups[1].Value).Trim() }
  return $null
}

if (Test-Path -LiteralPath $userDir) { Remove-Item -LiteralPath $userDir -Recurse -Force -ErrorAction SilentlyContinue }

$html = [System.IO.File]::ReadAllText("$dir\chess_analysis.html", [System.Text.Encoding]::UTF8)
$js   = [System.IO.File]::ReadAllText("$dir\_selftest_v2.js", [System.Text.Encoding]::UTF8)
$reportPath = Join-Path $dir '_selftest_v2_report.txt'

# ---------------- стадия 1: песочница с тестами ----------------
# Флаг __CHESS_NO_AUTOLIVE__ выключает автозапуск трансляции: тесты не должны
# ходить в сеть за TV-каналом, пока проверяют движок и Live на заглушках.
$noAuto = '<script>window.__CHESS_NO_AUTOLIVE__=true;</script>'
$page = $html.Replace('<head>', '<head>' + $noAuto)
$page = $page.Replace('</body>', "<script>`r`n$js`r`n</script>`r`n</body>")
$pagePath = Join-Path $tmp 'chess_analysis_selftest.html'
$domPath  = Join-Path $tmp 'chess_analysis_selftest_dom.txt'
$errPath  = Join-Path $tmp 'chess_analysis_selftest_err.txt'
[System.IO.File]::WriteAllText($pagePath, $page, $utf8)

$dom = Invoke-Browser ([System.Uri]$pagePath).AbsoluteUri $domPath $errPath 120000
$m = [regex]::Match($dom, 'id="TESTLOG"[^>]*>([\s\S]*?)</pre>')
if (-not $m.Success) {
  $err = ''
  if (Test-Path -LiteralPath $errPath) { $err = Read-WithRetry $errPath }
  [System.IO.File]::WriteAllText($reportPath, "Блок TESTLOG не найден.`r`n$err", $utf8)
  throw 'Блок TESTLOG не найден в выводе браузера'
}
$suite = [System.Net.WebUtility]::HtmlDecode($m.Groups[1].Value).Trim()

# ---------------- стадия 2: холодный старт по ссылке #fen~ход ----------------
$hashFen  = '8/8/8/8/3Q4/8/8/4K2k b - - 0 1'
$hashCode = '8_8_8_8_3Q4_8_8_4K2k~b'
# Флага «без трансляции» здесь нет: страница должна сама понять, что в адресе
# позиция, и не подключаться к TV. Иначе позицию из ссылки затрёт поток.
$probeJs = "<script>(function(){var q=document.getElementById('fen');var p=document.createElement('pre');" +
  "var a=(window.__ANALYSIS__&&window.__ANALYSIS__.live)?window.__ANALYSIS__.live.auto():null;" +
  "p.id='PROBE';p.textContent='fen='+q.value+'~sum='+document.getElementById('sumSide').textContent+" +
  "'~want='+(a&&a.want?1:0)+'~banner='+(a&&a.banner?1:0);" +
  "document.body.appendChild(p);})();</script>`r`n</body>"
$probePath = Join-Path $tmp 'chess_analysis_hashprobe.html'
[System.IO.File]::WriteAllText($probePath, $html.Replace('</body>', $probeJs), $utf8)
$probeDom = Invoke-Browser (([System.Uri]$probePath).AbsoluteUri + '#' + $hashCode) `
  (Join-Path $tmp 'chess_analysis_hashprobe_dom.txt') (Join-Path $tmp 'chess_analysis_hashprobe_err.txt') 60000

# ---------------- стадия 3: ?nolive — страница без трансляции ----------------
$plainJs = "<script>(function(){var q=document.getElementById('fen');var p=document.createElement('pre');" +
  "var a=(window.__ANALYSIS__&&window.__ANALYSIS__.live)?window.__ANALYSIS__.live.auto():null;" +
  "p.id='PROBE';p.textContent='fen='+q.value+'~want='+(a&&a.want?1:0)+'~banner='+(a&&a.banner?1:0);" +
  "document.body.appendChild(p);})();</script>`r`n</body>"
$plainPath = Join-Path $tmp 'chess_analysis_noliveprobe.html'
[System.IO.File]::WriteAllText($plainPath, $html.Replace('</body>', $plainJs), $utf8)
$plainDom = Invoke-Browser (([System.Uri]$plainPath).AbsoluteUri + '?nolive=1') `
  (Join-Path $tmp 'chess_analysis_noliveprobe_dom.txt') (Join-Path $tmp 'chess_analysis_noliveprobe_err.txt') 60000

$cold = New-Object System.Collections.Generic.List[string]
$coldFails = 0
function Cold-Check([string]$name, [bool]$ok, [string]$detail) {
  if ($ok) { $script:cold.Add("PASS $name :: $detail") }
  else { $script:cold.Add("FAIL $name :: $detail"); $script:coldFails++ }
}

$probe = Text-Of $probeDom 'PROBE'
if (-not $probe) {
  Cold-Check 'холодный старт по ссылке: проба отработала' $false 'блок PROBE не найден'
} else {
  $pp = $probe.Split('~')
  Cold-Check 'холодный старт по ссылке: позиция из адреса' ($pp[0] -eq "fen=$hashFen") $pp[0]
  $sw = -1
  if ($pp.Length -ge 2) {
    [void][int]::TryParse($pp[1].Replace('sum=', ''), [ref]$sw)
  }
  Cold-Check 'холодный старт по ссылке: пересчёт не пустой' ($sw -gt 0) "давление $sw"
  Cold-Check 'холодный старт по ссылке: трансляция не включается' ($pp.Length -ge 3 -and $pp[2] -eq 'want=0') $pp[2]
  Cold-Check 'холодный старт по ссылке: баннер трансляции скрыт' ($pp.Length -ge 4 -and $pp[3] -eq 'banner=0') $pp[3]
}

$plain = Text-Of $plainDom 'PROBE'
if (-not $plain) {
  Cold-Check '?nolive: проба отработала' $false 'блок PROBE не найден'
} else {
  $pn = $plain.Split('~')
  Cold-Check '?nolive: страница без трансляции' ($pn.Length -ge 2 -and $pn[1] -eq 'want=0') $pn[1]
  Cold-Check '?nolive: баннер трансляции скрыт' ($pn.Length -ge 3 -and $pn[2] -eq 'banner=0') $pn[2]
  Cold-Check '?nolive: на доске начальная позиция' ($pn[0] -eq 'fen=rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w - - 0 1') $pn[0]
}

# ---------------- стадии 4-8: стартовые страницы, встроенное окно, язык ----------------
# Каждая страница открывается со своим зондом, который печатает <pre id="PROBE">
# строкой «ключ=значение», разделённой «~».
function New-ProbePage([string]$srcFile, [string]$probeJs, [string]$name) {
  $src = [System.IO.File]::ReadAllText($srcFile, [System.Text.Encoding]::UTF8)
  $page = $src.Replace('</body>', $probeJs + "`r`n</body>")
  $path = Join-Path $tmp ('chess_probe_' + $name + '.html')
  [System.IO.File]::WriteAllText($path, $page, $utf8)
  return $path
}

function Get-Probe([string]$pagePath, [string]$query, [string]$name) {
  $dom = Invoke-Browser (([System.Uri]$pagePath).AbsoluteUri + $query) `
    (Join-Path $tmp ('chess_probe_' + $name + '_dom.txt')) (Join-Path $tmp ('chess_probe_' + $name + '_err.txt')) 60000
  $text = Text-Of $dom 'PROBE'
  if (-not $text) { return @() }
  return $text.Split('~')
}

function Val($parts, [string]$key) {
  foreach ($p in $parts) { if ($p.StartsWith($key + '=')) { return $p.Substring($key.Length + 1) } }
  return ''
}

$pages = New-Object System.Collections.Generic.List[string]
$pageFails = 0
function Page-Check([string]$name, [bool]$ok, [string]$detail) {
  if ($ok) { $script:pages.Add("PASS $name :: $detail") }
  else { $script:pages.Add("FAIL $name :: $detail"); $script:pageFails++ }
}

$errTrap = '<script>window.__ERRS__=[];window.addEventListener("error",function(e){window.__ERRS__.push((e.message||"")+" @"+(e.lineno||0));});</script>'

# --- 4. стартовая страница (RU) ---
$landingProbe = @'
<script>
(function () {
  var o = [], h = document.querySelector('h1'), f = document.querySelector('iframe');
  var links = [].map.call(document.querySelectorAll('a[href]'), function (a) { return a.getAttribute('href'); });
  o.push('lang=' + document.documentElement.lang);
  o.push('h1=' + (h ? h.textContent.trim() : 'нет'));
  o.push('h1count=' + document.querySelectorAll('h1').length);
  o.push('frame=' + (f ? f.getAttribute('src') : 'нет'));
  o.push('srcGame=' + links.filter(function (x) { return /src=game/.test(x); }).length);
  o.push('srcAi=' + links.filter(function (x) { return /src=ai/.test(x); }).length);
  o.push('canon=' + ((document.querySelector('link[rel=canonical]') || {}).href || ''));
  o.push('alt=' + [].map.call(document.querySelectorAll('link[rel=alternate]'), function (l) { return l.getAttribute('hreflang'); }).join(','));
  o.push('css=' + (document.querySelector('link[rel=stylesheet][href$="landing.css"]') ? 1 : 0));
  o.push('errs=' + (window.__ERRS__ || []).join(' | '));
  var pre = document.createElement('pre');
  pre.id = 'PROBE';
  pre.textContent = o.join('~');
  document.body.appendChild(pre);
})();
</script>
'@
$p4 = Get-Probe (New-ProbePage (Join-Path $dir 'index.html') ($errTrap + "`r`n" + $landingProbe) 'landing') '' 'landing'
if ($p4.Count -eq 0) {
  Page-Check 'стартовая RU: проба отработала' $false 'блок PROBE не найден'
} else {
  Page-Check 'стартовая RU: один h1' ((Val $p4 'h1count') -eq '1') (Val $p4 'h1')
  Page-Check 'стартовая RU: окно трансляции встроено' ((Val $p4 'frame') -match 'chess_analysis\.html\?embed=1') (Val $p4 'frame')
  Page-Check 'стартовая RU: кнопки «по id» и «с компьютером»' ((Val $p4 'srcGame') -ne '0' -and (Val $p4 'srcAi') -ne '0') ('id=' + (Val $p4 'srcGame') + ' ai=' + (Val $p4 'srcAi'))
  Page-Check 'стартовая RU: canonical на корень' ((Val $p4 'canon') -match 'chess_analysis/$') (Val $p4 'canon')
  Page-Check 'стартовая RU: hreflang ru+en+x-default' ((Val $p4 'alt') -eq 'ru,en,x-default') (Val $p4 'alt')
  Page-Check 'стартовая RU: общий landing.css' ((Val $p4 'css') -eq '1') (Val $p4 'css')
  Page-Check 'стартовая RU: без ошибок JS' ((Val $p4 'errs') -eq '') (Val $p4 'errs')
}

# --- 5. стартовая страница (EN) ---
$p5 = Get-Probe (New-ProbePage (Join-Path $dir 'en\index.html') ($errTrap + "`r`n" + $landingProbe) 'landing-en') '' 'landing-en'
if ($p5.Count -eq 0) {
  Page-Check 'стартовая EN: проба отработала' $false 'блок PROBE не найден'
} else {
  Page-Check 'стартовая EN: lang=en' ((Val $p5 'lang') -eq 'en') (Val $p5 'lang')
  Page-Check 'стартовая EN: заголовок по-английски' ((Val $p5 'h1') -match '(?i)pressure') (Val $p5 'h1')
  Page-Check 'стартовая EN: окно трансляции с ?lang=en' ((Val $p5 'frame') -match 'embed=1&lang=en') (Val $p5 'frame')
  Page-Check 'стартовая EN: ссылки несут ?lang=en' ((Val $p5 'srcGame') -ne '0' -and (Val $p5 'srcAi') -ne '0') ('id=' + (Val $p5 'srcGame') + ' ai=' + (Val $p5 'srcAi'))
  Page-Check 'стартовая EN: canonical на /en/' ((Val $p5 'canon') -match 'chess_analysis/en/$') (Val $p5 'canon')
  Page-Check 'стартовая EN: без ошибок JS' ((Val $p5 'errs') -eq '') (Val $p5 'errs')
}

# --- 6. встроенное окно (?embed=1) ---
$embedProbe = @'
<script>
window.__ERRS__ = window.__ERRS__ || [];
(function () {
  setTimeout(function () {
    var A = window.__ANALYSIS__, o = [];
    function disp(sel) { var el = document.querySelector(sel); return el ? getComputedStyle(el).display : 'нет'; }
    o.push('embed=' + (A && A.embed() ? 1 : 0));
    o.push('top=' + disp('header.top'));
    o.push('panel=' + disp('aside.panel'));
    o.push('foot=' + disp('footer.foot'));
    o.push('more=' + disp('details.more'));
    o.push('chips=' + disp('#legendChips'));
    o.push('bar=' + disp('#embedBar'));
    o.push('cv=' + (document.getElementById('cvA').width > 200 ? 1 : 0));
    o.push('href=' + document.getElementById('embedOpen').getAttribute('href'));
    o.push('errs=' + (window.__ERRS__ || []).join(' | '));
    var pre = document.createElement('pre');
    pre.id = 'PROBE';
    pre.textContent = o.join('~');
    document.body.appendChild(pre);
  }, 250);
})();
</script>
'@
$p6 = Get-Probe (New-ProbePage (Join-Path $dir 'chess_analysis.html') ($errTrap + "`r`n" + $embedProbe) 'embed') '?embed=1&nolive' 'embed'
if ($p6.Count -eq 0) {
  Page-Check 'встроенное окно: проба отработала' $false 'блок PROBE не найден'
} else {
  Page-Check 'встроенное окно: режим включён' ((Val $p6 'embed') -eq '1') (Val $p6 'embed')
  Page-Check 'встроенное окно: шапка скрыта' ((Val $p6 'top') -eq 'none') (Val $p6 'top')
  Page-Check 'встроенное окно: панель скрыта' ((Val $p6 'panel') -eq 'none') (Val $p6 'panel')
  Page-Check 'встроенное окно: подвал скрыт' ((Val $p6 'foot') -eq 'none') (Val $p6 'foot')
  Page-Check 'встроенное окно: длинное описание скрыто' ((Val $p6 'more') -eq 'none') (Val $p6 'more')
  Page-Check 'встроенное окно: строка легенды скрыта' ((Val $p6 'chips') -eq 'none') (Val $p6 'chips')
  Page-Check 'встроенное окно: полоса «Разобрать» видна' ((Val $p6 'bar') -in @('flex', 'block')) (Val $p6 'bar')
  Page-Check 'встроенное окно: доска нарисована' ((Val $p6 'cv') -eq '1') (Val $p6 'cv')
  Page-Check 'встроенное окно: ссылка «Разобрать» несёт позицию' ((Val $p6 'href') -match '^chess_analysis\.html#') (Val $p6 'href')
  Page-Check 'встроенное окно: без ошибок JS' ((Val $p6 'errs') -eq '') (Val $p6 'errs')
}

# --- 7. английский интерфейс: русского текста не остаётся ---
$enProbe = @'
<script>
window.__ERRS__ = window.__ERRS__ || [];
(function () {
  setTimeout(function () {
    var A = window.__ANALYSIS__, o = [], cyr = [], RX = /[\u0400-\u04FF]/;
    function scan(w) {
      var t = document.body.innerText || '';
      t.split('\n').forEach(function (l) {
        if (RX.test(l) && cyr.length < 6) cyr.push((w + ':' + l.trim().slice(0, 50)).replace(/~/g, ' '));
      });
    }
    scan('main');
    [].forEach.call(document.querySelectorAll('.tab'), function (t) { t.click(); scan(t.getAttribute('data-tab')); });
    if (A && A.help) { A.help.open(); scan('help'); A.help.close(); }
    o.push('doclang=' + document.documentElement.lang);
    o.push('lang=' + (A ? A.lang() : '?'));
    o.push('title=' + (/control map/i.test(document.title) ? 1 : 0));
    o.push('tab=' + document.querySelector('.tab[data-tab="analysis"]').textContent);
    o.push('turn=' + document.getElementById('turnBtn').textContent);
    o.push('cyr=' + cyr.length);
    o.push('first=' + cyr.join(' | '));
    o.push('errs=' + (window.__ERRS__ || []).join(' | '));
    var pre = document.createElement('pre');
    pre.id = 'PROBE';
    pre.textContent = o.join('~');
    document.body.appendChild(pre);
  }, 300);
})();
</script>
'@
$p7 = Get-Probe (New-ProbePage (Join-Path $dir 'chess_analysis.html') ($errTrap + "`r`n" + $enProbe) 'en') '?lang=en&nolive' 'en'
if ($p7.Count -eq 0) {
  Page-Check 'английский: проба отработала' $false 'блок PROBE не найден'
} else {
  Page-Check 'английский: ?lang=en выбран' ((Val $p7 'lang') -eq 'en' -and (Val $p7 'doclang') -eq 'en') ((Val $p7 'lang') + ' / ' + (Val $p7 'doclang'))
  Page-Check 'английский: заголовок страницы' ((Val $p7 'title') -eq '1') (Val $p7 'title')
  Page-Check 'английский: вкладки' ((Val $p7 'tab') -eq 'Analysis') (Val $p7 'tab')
  Page-Check 'английский: кнопка хода' ((Val $p7 'turn') -like 'Move:*') (Val $p7 'turn')
  Page-Check 'английский: русского текста не осталось' ((Val $p7 'cyr') -eq '0') (Val $p7 'first')
  Page-Check 'английский: без ошибок JS' ((Val $p7 'errs') -eq '') (Val $p7 'errs')
}

# --- 8. ссылка «разобрать партию по id» (?src=game) ---
$srcProbe = @'
<script>
window.__ERRS__ = window.__ERRS__ || [];
(function () {
  setTimeout(function () {
    var A = window.__ANALYSIS__, o = [];
    o.push('mode=' + document.getElementById('liveMode').value);
    o.push('pane=' + (document.getElementById('pane-live').classList.contains('on') ? 1 : 0));
    o.push('focus=' + (document.activeElement ? document.activeElement.id : ''));
    o.push('want=' + (A && A.live.auto().want ? 1 : 0));
    o.push('errs=' + (window.__ERRS__ || []).join(' | '));
    var pre = document.createElement('pre');
    pre.id = 'PROBE';
    pre.textContent = o.join('~');
    document.body.appendChild(pre);
  }, 250);
})();
</script>
'@
$p8 = Get-Probe (New-ProbePage (Join-Path $dir 'chess_analysis.html') ($errTrap + "`r`n" + $srcProbe) 'src') '?src=game' 'src'
if ($p8.Count -eq 0) {
  Page-Check 'ссылка ?src=game: проба отработала' $false 'блок PROBE не найден'
} else {
  Page-Check 'ссылка ?src=game: источник «партия по id»' ((Val $p8 'mode') -eq 'game') (Val $p8 'mode')
  Page-Check 'ссылка ?src=game: открыта панель Live' ((Val $p8 'pane') -eq '1') (Val $p8 'pane')
  Page-Check 'ссылка ?src=game: курсор в поле id' ((Val $p8 'focus') -eq 'liveGameId') (Val $p8 'focus')
  Page-Check 'ссылка ?src=game: трансляция не навязывается' ((Val $p8 'want') -eq '0') (Val $p8 'want')
}

# ---------------- отчёт ----------------
$suiteFails = 0
if ($suite -match 'fails=(\d+)') { $suiteFails = [int]$Matches[1] }
$all = $suiteFails + $coldFails + $pageFails
$lines = @($suite, '',
  "COLDSTART hash=$hashCode fails=$coldFails") + $cold + @('',
  "PAGES total=$($pages.Count) fails=$pageFails") + $pages + @('',
  "ИТОГО fails=$all")
$text = ($lines -join "`r`n") + "`r`n"
[System.IO.File]::WriteAllText($reportPath, $text, $utf8)
Write-Host $text

if ($all -eq 0) { Write-Host "OK: все проверки прошли ($reportPath)"; exit 0 }
Write-Host "ПРОВАЛЫ: см. $reportPath"; exit 1

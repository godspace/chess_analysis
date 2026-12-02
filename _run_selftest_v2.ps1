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

# ---------------- отчёт ----------------
$suiteFails = 0
if ($suite -match 'fails=(\d+)') { $suiteFails = [int]$Matches[1] }
$all = $suiteFails + $coldFails
$lines = @($suite, '', "COLDSTART hash=$hashCode fails=$coldFails") + $cold + @('', "ИТОГО fails=$all")
$text = ($lines -join "`r`n") + "`r`n"
[System.IO.File]::WriteAllText($reportPath, $text, $utf8)
Write-Host $text

if ($all -eq 0) { Write-Host "OK: все проверки прошли ($reportPath)"; exit 0 }
Write-Host "ПРОВАЛЫ: см. $reportPath"; exit 1

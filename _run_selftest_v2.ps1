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
$page = $html.Replace('</body>', "<script>`r`n$js`r`n</script>`r`n</body>")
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
$probeJs = "<script>(function(){var q=document.getElementById('fen');var p=document.createElement('pre');" +
  "p.id='PROBE';p.textContent='fen='+q.value+'~sumW='+document.getElementById('sumW').textContent+" +
  "'~sumB='+document.getElementById('sumB').textContent;document.body.appendChild(p);})();</script>`r`n</body>"
$probePath = Join-Path $tmp 'chess_analysis_hashprobe.html'
[System.IO.File]::WriteAllText($probePath, $html.Replace('</body>', $probeJs), $utf8)
$probeDom = Invoke-Browser (([System.Uri]$probePath).AbsoluteUri + '#' + $hashCode) `
  (Join-Path $tmp 'chess_analysis_hashprobe_dom.txt') (Join-Path $tmp 'chess_analysis_hashprobe_err.txt') 60000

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
  $sw = -1; $sb = -1
  if ($pp.Length -ge 3) {
    [void][int]::TryParse($pp[1].Replace('sumW=', ''), [ref]$sw)
    [void][int]::TryParse($pp[2].Replace('sumB=', ''), [ref]$sb)
  }
  Cold-Check 'холодный старт по ссылке: пересчёт не пустой' (($sw -gt 0) -and ($sb -gt 0)) "давление $sw : $sb"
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

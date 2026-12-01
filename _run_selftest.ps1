# Собирает chess_heatmap.html + _selftest.js во временную страницу и прогоняет
# автотест в headless Chrome/Edge. Отчёт печатается и пишется в _selftest_report.txt.
# Запуск:  powershell -ExecutionPolicy Bypass -File .\_run_selftest.ps1
$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path

$browser = @(
  'C:\Program Files\Google\Chrome\Application\chrome.exe',
  'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
  'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
  'C:\Program Files\Microsoft\Edge\Application\msedge.exe'
) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $browser) { throw 'Chrome или Edge не найден' }

$html = [System.IO.File]::ReadAllText("$dir\chess_heatmap.html", [System.Text.Encoding]::UTF8)
$js   = [System.IO.File]::ReadAllText("$dir\_selftest.js", [System.Text.Encoding]::UTF8)
$page = $html.Replace('</body>', "<script>`r`n$js`r`n</script>`r`n</body>")

$utf8 = New-Object System.Text.UTF8Encoding($false)
$pagePath = Join-Path $env:TEMP 'chess_heatmap_selftest.html'
$domPath  = Join-Path $env:TEMP 'chess_heatmap_selftest_dom.txt'
$errPath  = Join-Path $env:TEMP 'chess_heatmap_selftest_err.txt'
[System.IO.File]::WriteAllText($pagePath, $page, $utf8)
foreach ($f in @($domPath, $errPath)) { if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f } }

$uri = ([System.Uri]$pagePath).AbsoluteUri
$chromeArgs = @('--headless=new', '--disable-gpu', '--no-sandbox',
                '--virtual-time-budget=5000', '--dump-dom', $uri)
Start-Process -FilePath $browser -ArgumentList $chromeArgs -Wait -NoNewWindow `
  -RedirectStandardOutput $domPath -RedirectStandardError $errPath

$dom = [System.IO.File]::ReadAllText($domPath, [System.Text.Encoding]::UTF8)
$m = [regex]::Match($dom, 'id="TESTLOG"[^>]*>([\s\S]*?)</pre>')
if (-not $m.Success) { throw "Блок TESTLOG не найден в выводе браузера ($domPath)" }

$report = [System.Net.WebUtility]::HtmlDecode($m.Groups[1].Value).Trim()
$reportPath = Join-Path $dir '_selftest_report.txt'
[System.IO.File]::WriteAllText($reportPath, $report + "`r`n", $utf8)
Write-Host $report

if ($report -match 'fails=0') { Write-Host "`nOK: все проверки прошли ($reportPath)"; exit 0 }
Write-Host "`nПРОВАЛЫ: см. $reportPath"; exit 1

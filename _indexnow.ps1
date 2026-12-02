# Отправка адресов сайта на переобход через IndexNow — его понимают Яндекс,
# Bing, Seznam и Naver. Google IndexNow не поддерживает: для него остаётся
# «Проверка URL → Запросить индексирование» в Search Console.
#
# Ключ лежит в корне репозитория под именем <ключ>.txt, внутри — сам ключ
# (32 шестнадцатеричных символа). Файл публикуется вместе с сайтом: перед
# приёмом адресов поисковик скачивает его по адресу keyLocation и сверяет.
#
# Запуск:  powershell -ExecutionPolicy Bypass -File .\_indexnow.ps1
#          powershell -ExecutionPolicy Bypass -File .\_indexnow.ps1 -DryRun
param(
  [switch]$DryRun,
  # Без параметра уходит весь список из sitemap.xml; для точечного переобхода
  # можно передать свои адреса (например, английскую версию приложения).
  [string[]]$Urls,
  [string[]]$Engines = @('https://api.indexnow.org/indexnow', 'https://yandex.com/indexnow', 'https://www.bing.com/indexnow')
)
$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$site = 'https://godspace.github.io/chess_analysis/'

# Ключ: имя файла совпадает с содержимым, иначе поисковик его не примет.
$keyFile = Get-ChildItem -LiteralPath $dir -File -Filter '*.txt' |
  Where-Object { $_.BaseName -match '^[0-9a-f]{32}$' } |
  Select-Object -First 1
if (-not $keyFile) { throw 'В корне нет файла ключа вида <32 hex>.txt' }
$key = (Get-Content -LiteralPath $keyFile.FullName -Raw).Trim()
if ($key -ne $keyFile.BaseName) { throw "Ключ в $($keyFile.Name) не совпадает с именем файла" }
$keyLocation = $site + $keyFile.Name

# Адреса по умолчанию берём из sitemap.xml: что объявлено — то и отправляем,
# списки не расходятся.
if ($Urls) {
  $urls = @($Urls | Where-Object { $_ } | Select-Object -Unique)
} else {
  $sitemap = Join-Path $dir 'sitemap.xml'
  if (-not (Test-Path -LiteralPath $sitemap)) { throw 'Нет sitemap.xml' }
  $urls = [regex]::Matches((Get-Content -LiteralPath $sitemap -Raw), '<loc>([^<]+)</loc>') |
    ForEach-Object { $_.Groups[1].Value.Trim() } |
    Select-Object -Unique
}
if (-not $urls) { throw 'Нет адресов для отправки' }

$payload = @{
  host        = 'godspace.github.io'
  key         = $key
  keyLocation = $keyLocation
  urlList     = @($urls)
} | ConvertTo-Json -Depth 4

Write-Host "Ключ:      $($keyFile.Name)"
Write-Host "keyLocation: $keyLocation"
Write-Host "Адресов:   $($urls.Count)"
$urls | ForEach-Object { Write-Host "  $_" }
if ($DryRun) { Write-Host $payload; return }

# 200 — принято, 202 — принято, ключ ещё проверяется, 403 — ключ не найден по keyLocation.
foreach ($engine in $Engines) {
  try {
    $res = Invoke-WebRequest -UseBasicParsing -Method Post -Uri $engine -Body $payload `
      -ContentType 'application/json; charset=utf-8' -TimeoutSec 30
    Write-Host ("{0} -> {1} {2}" -f $engine, [int]$res.StatusCode, $res.StatusDescription)
  } catch {
    $code = 0
    if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
    Write-Host ("{0} -> ошибка {1}: {2}" -f $engine, $code, $_.Exception.Message)
  }
}

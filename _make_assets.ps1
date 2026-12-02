# Собирает иконки сайта и превью для соцсетей (og:image).
#   favicon-16.png, favicon-32.png, favicon.ico (48), apple-touch-icon.png (180),
#   icon-192.png, icon-512.png — одна и та же «тепловая» сетка, нарисованная GDI+.
#   og-preview.png 1200x630 — заголовок + настоящая доска: страница открывается в
#   headless Chrome с позицией со связками, снимается только канвас, остальное
#   дорисовывается текстом.
# Запуск:  powershell -ExecutionPolicy Bypass -File .\_make_assets.ps1
$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
Add-Type -AssemblyName System.Drawing

$utf8 = New-Object System.Text.UTF8Encoding($false)
$tmp = $env:TEMP

# ---------------------------------------------------------------- иконки
function New-RoundedPath([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = [single]($r * 2)
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc([single]($x + $w - $d), $y, $d, $d, 270, 90)
  $p.AddArc([single]($x + $w - $d), [single]($y + $h - $d), $d, $d, 0, 90)
  $p.AddArc($x, [single]($y + $h - $d), $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

# Цвет давления: 0 — синий (белые), 1 — красный (чёрные).
function Heat-Color([double]$t, [int]$alpha) {
  $r = [int][Math]::Round(106 + (255 - 106) * $t)
  $g = [int][Math]::Round(168 + (123 - 168) * $t)
  $b = [int][Math]::Round(255 + (114 - 255) * $t)
  return [System.Drawing.Color]::FromArgb($alpha, $r, $g, $b)
}

function New-IconBitmap([int]$size, [bool]$rounded, [bool]$pin) {
  $grid = $size -ge 24            # в 16 px клетки превращаются в кашу — остаётся только ладья
  $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)

  # Фон: тёмный квадрат с мягким градиентом, как у страницы.
  $rect = New-Object System.Drawing.Rectangle(0, 0, $size, $size)
  $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $rect, [System.Drawing.Color]::FromArgb(255, 27, 39, 64), [System.Drawing.Color]::FromArgb(255, 15, 20, 32), 90.0)
  if ($rounded) {
    $path = New-RoundedPath 0 0 $size $size ([single]($size * 0.22))
    $g.FillPath($bg, $path)
    $path.Dispose()
  } else {
    $g.FillRectangle($bg, $rect)
  }
  $bg.Dispose()

  # Сетка 8x8: шахматная подложка + «давление» синим и красным.
  # У иконок приложений (apple-touch, manifest) сетка идёт в край — систему
  # не просят дорисовывать поля, а в 16 px от полей остаётся только рамка.
  $pad = if ($rounded) { [int][Math]::Round($size * 0.16) } else { 0 }
  $cell = ([single]($size - 2 * $pad)) / 8.0
  for ($r = 0; $grid -and $r -lt 8; $r++) {
    for ($f = 0; $f -lt 8; $f++) {
      $x = [single]($pad + $f * $cell)
      $y = [single]($pad + $r * $cell)
      $w = [single]($cell + 0.6)
      $dark = (($r + $f) % 2) -eq 0
      $base = if ($dark) { [System.Drawing.Color]::FromArgb(255, 34, 48, 73) } else { [System.Drawing.Color]::FromArgb(255, 26, 36, 51) }
      $brush = New-Object System.Drawing.SolidBrush($base)
      $g.FillRectangle($brush, $x, $y, $w, $w)
      $brush.Dispose()
      # t: диагональ от белых (верх-лево) к чёрным (низ-право) — карта перевеса.
      $t = [Math]::Min(1.0, [Math]::Max(0.0, (($r + $f) / 14.0) * 0.9 + 0.05))
      $heat = New-Object System.Drawing.SolidBrush((Heat-Color $t 175))
      $g.FillRectangle($heat, $x, $y, $w, $w)
      $heat.Dispose()
    }
  }

  # Ладья в центре: узнаётся и в 16 px, и в 512 px, и совпадает с favicon.svg
  # (там те же точки в системе 64x64 — иконка и вектор не расходятся).
  if ($pin) {
    $k = $size / 64.0
    $ox = 0.0; $oy = 0.0
    if (-not $grid) {
      # Без сетки ладья крупнее: ширина 20 единиц занимает 62 % иконки.
      $k = ($size * 0.62) / 20.0
      $ox = ($size - 20 * $k) / 2 - 22 * $k
      $oy = ($size - 24 * $k) / 2 - 26 * $k
    }
    $units = @(
      22,50, 42,50, 42,45, 40,45, 40,33, 42,33, 42,26, 38,26, 38,29, 34,29,
      34,26, 30,26, 30,29, 26,29, 26,26, 22,26, 22,33, 24,33, 24,45, 22,45
    )
    $pts = New-Object 'System.Drawing.PointF[]' ($units.Count / 2)
    for ($i = 0; $i -lt $units.Count; $i += 2) {
      $pts[$i / 2] = New-Object System.Drawing.PointF(
        [single]($units[$i] * $k + $ox), [single]($units[$i + 1] * $k + $oy))
    }
    $shadow = New-Object System.Drawing.PointF[] $pts.Count
    for ($i = 0; $i -lt $pts.Count; $i++) {
      $shadow[$i] = New-Object System.Drawing.PointF($pts[$i].X, [single]($pts[$i].Y + $size * 0.02))
    }
    $shadowBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(140, 8, 12, 20))
    $g.FillPolygon($shadowBrush, $shadow)
    $shadowBrush.Dispose()
    $whiteBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(252, 255, 255, 255))
    $g.FillPolygon($whiteBrush, $pts)
    $whiteBrush.Dispose()
  }

  $g.Dispose()
  return $bmp
}

function Save-Icon([int]$size, [string]$name, [bool]$rounded, [bool]$pin) {
  $bmp = New-IconBitmap $size $rounded $pin
  $path = Join-Path $dir $name
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  Write-Host ("иконка {0,-22} {1}x{1}" -f $name, $size)
  return $path
}

# ICO-контейнер с PNG внутри: так Google и Яндекс получают /favicon.ico.
function Write-Ico([string]$pngPath, [string]$icoPath, [int]$size) {
  $png = [System.IO.File]::ReadAllBytes($pngPath)
  $ms = New-Object System.IO.MemoryStream
  $bw = New-Object System.IO.BinaryWriter($ms)
  $bw.Write([UInt16]0)                          # reserved
  $bw.Write([UInt16]1)                          # type: icon
  $bw.Write([UInt16]1)                          # images
  $bw.Write([Byte]([Math]::Min(255, $size)))    # width
  $bw.Write([Byte]([Math]::Min(255, $size)))    # height
  $bw.Write([Byte]0)                            # palette
  $bw.Write([Byte]0)                            # reserved
  $bw.Write([UInt16]1)                          # planes
  $bw.Write([UInt16]32)                         # bits per pixel
  $bw.Write([UInt32]$png.Length)
  $bw.Write([UInt32]22)                         # offset
  $bw.Write($png)
  $bw.Flush()
  [System.IO.File]::WriteAllBytes($icoPath, $ms.ToArray())
  $bw.Dispose(); $ms.Dispose()
  Write-Host ("иконка {0,-22} {1}x{1} (PNG в ICO)" -f (Split-Path -Leaf $icoPath), $size)
}


# 48 px нужен только как источник для favicon.ico — в репозиторий не кладём.
$ico48Bmp = New-IconBitmap 48 $true $true
$ico48 = Join-Path $tmp 'favicon-48.png'
$ico48Bmp.Save($ico48, [System.Drawing.Imaging.ImageFormat]::Png)
$ico48Bmp.Dispose()
Write-Ico $ico48 (Join-Path $dir 'favicon.ico') 48
Save-Icon 16 'favicon-16.png' $true $true | Out-Null
Save-Icon 32 'favicon-32.png' $true $true | Out-Null
Save-Icon 180 'apple-touch-icon.png' $false $true | Out-Null
Save-Icon 192 'icon-192.png' $false $true | Out-Null
Save-Icon 512 'icon-512.png' $false $true | Out-Null

# ---------------------------------------------------------------- превью 1200x630
$browser = @(
  'C:\Program Files\Google\Chrome\Application\chrome.exe',
  'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
  'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
  'C:\Program Files\Microsoft\Edge\Application\msedge.exe'
) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1

$shotPath = Join-Path $tmp 'chess_analysis_board_shot.png'
if (Test-Path -LiteralPath $shotPath) { Remove-Item -LiteralPath $shotPath }

if ($browser) {
  # Позиция из README: связка f7 ферзём h5 + фигуры под боем — на превью есть что читать.
  $fen = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b - - 0 1'
  $css = @'
<style>
  html,body{height:auto!important;background:#0f1420!important;overflow:hidden!important}
  .wrap{max-width:none!important;padding:0!important;margin:0!important}
  header.top,.onboard,aside.panel,footer.foot,details.more,#legendChips,.chips{display:none!important}
  .app{display:block!important;margin:0!important}
  .boards{display:block!important}
  .board-card{border:0!important;padding:0!important;border-radius:0!important;box-shadow:none!important;background:#0f1420!important}
  .bd-head{display:none!important}
  .board-host{width:1000px!important;height:1000px!important;aspect-ratio:auto!important;border-radius:0!important}
</style>
'@
  $js = "<script>(function(){var A=window.__ANALYSIS__;" +
        "if(A){A.setFen('$fen');A.setMode('net');A.select('f7');}})();</script>"
  $page = [System.IO.File]::ReadAllText((Join-Path $dir 'chess_analysis.html'), [System.Text.Encoding]::UTF8)
  $page = $page.Replace('<head>', '<head><script>window.__CHESS_NO_AUTOLIVE__=true;</script>')
  $page = $page.Replace('</head>', $css + "`r`n</head>")
  $page = $page.Replace('</body>', $js + "`r`n</body>")
  $pagePath = Join-Path $tmp 'chess_analysis_board_shot.html'
  [System.IO.File]::WriteAllText($pagePath, $page, $utf8)

  $userDir = Join-Path $tmp 'chess_analysis_asset_profile'
  if (Test-Path -LiteralPath $userDir) { Remove-Item -LiteralPath $userDir -Recurse -Force -ErrorAction SilentlyContinue }
  $chromeArgs = @('--headless=new', '--disable-gpu', '--no-sandbox', '--allow-file-access-from-files',
                  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars',
                  '--force-device-scale-factor=1', '--window-size=1000,1000', "--user-data-dir=$userDir",
                  '--virtual-time-budget=6000', "--screenshot=$shotPath", ([System.Uri]$pagePath).AbsoluteUri)
  $p = Start-Process -FilePath $browser -ArgumentList $chromeArgs -PassThru -NoNewWindow
  if (-not $p.WaitForExit(90000)) {
    try { $p.Kill() } catch { }
    throw 'Скриншот доски не получился: браузер не завершился'
  }
  Start-Sleep -Milliseconds 300
} else {
  Write-Host 'Chrome/Edge не найден — og-preview.png не пересобирается'
}


function Add-Text($g, [string]$text, [string]$family, [single]$size, [System.Drawing.Color]$color,
                  [single]$x, [single]$y, [System.Drawing.FontStyle]$style) {
  $font = New-Object System.Drawing.Font($family, $size, $style, [System.Drawing.GraphicsUnit]::Pixel)
  $brush = New-Object System.Drawing.SolidBrush($color)
  $g.DrawString($text, $font, $brush, [single]$x, [single]$y)
  $brush.Dispose(); $font.Dispose()
}

if (Test-Path -LiteralPath $shotPath) {
  $W = 1200; $H = 630
  $og = New-Object System.Drawing.Bitmap($W, $H, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($og)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit

  $rect = New-Object System.Drawing.Rectangle(0, 0, $W, $H)
  $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $rect, [System.Drawing.Color]::FromArgb(255, 24, 36, 60), [System.Drawing.Color]::FromArgb(255, 13, 18, 29), 25.0)
  $g.FillRectangle($bg, $rect)
  $bg.Dispose()
  # Мягкое свечение, как радиальный фон страницы.
  $glowBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(42, 66, 104, 160))
  $g.FillEllipse($glowBrush, -80, -140, 620, 620)
  $g.FillEllipse($glowBrush, 180, 240, 520, 520)
  $glowBrush.Dispose()

  # Доска справа: тень, скруглённая маска, рамка.
  $img = [System.Drawing.Image]::FromFile($shotPath)
  $bs = 520
  $bx = 636; $by = 55
  $shadow = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(120, 0, 0, 0))
  $shadowPath = New-RoundedPath ($bx - 6) ($by + 8) $bs $bs 26
  $g.FillPath($shadow, $shadowPath)
  $shadow.Dispose(); $shadowPath.Dispose()

  $clip = New-RoundedPath $bx $by $bs $bs 22
  $g.SetClip($clip)
  $g.DrawImage($img, [single]$bx, [single]$by, [single]$bs, [single]$bs)
  $g.ResetClip()
  $border = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(110, 90, 120, 170), 2)
  $g.DrawPath($border, $clip)
  $border.Dispose(); $clip.Dispose()
  $img.Dispose()

  # Плашка «трансляция Lichess TV · rapid».
  $pillPath = New-RoundedPath 64 62 268 38 19
  $pillBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 30, 44, 70))
  $g.FillPath($pillBrush, $pillPath)
  $pillBrush.Dispose()
  $pillPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 62, 86, 126), 1)
  $g.DrawPath($pillPen, $pillPath)
  $pillPen.Dispose(); $pillPath.Dispose()
  $dot = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 176, 32))
  $g.FillEllipse($dot, 82, 76, 10, 10)
  $dot.Dispose()
  Add-Text $g 'трансляция Lichess TV · rapid' 'Segoe UI' 19 ([System.Drawing.Color]::FromArgb(255, 205, 219, 238)) 104 71 ([System.Drawing.FontStyle]::Regular)

  Add-Text $g 'Карта контроля' 'Segoe UI' 58 ([System.Drawing.Color]::White) 62 132 ([System.Drawing.FontStyle]::Bold)
  Add-Text $g 'шахматной доски' 'Segoe UI' 58 ([System.Drawing.Color]::White) 62 196 ([System.Drawing.FontStyle]::Bold)
  Add-Text $g 'Давление фигур на каждую клетку:' 'Segoe UI' 21 ([System.Drawing.Color]::FromArgb(255, 169, 186, 210)) 64 282 ([System.Drawing.FontStyle]::Regular)
  Add-Text $g 'висящие фигуры с оценкой размена,' 'Segoe UI' 21 ([System.Drawing.Color]::FromArgb(255, 169, 186, 210)) 64 310 ([System.Drawing.FontStyle]::Regular)
  Add-Text $g 'связки, слабые поля, контроль центра.' 'Segoe UI' 21 ([System.Drawing.Color]::FromArgb(255, 169, 186, 210)) 64 338 ([System.Drawing.FontStyle]::Regular)

  # Чипы: что именно видно на карте.
  $chips = @('синий — белые', 'красный — чёрные', 'кольцо — под боем')
  $cx = 62
  foreach ($chip in $chips) {
    $font = New-Object System.Drawing.Font('Segoe UI', 17, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    $sz = $g.MeasureString($chip, $font)
    $w = [single]($sz.Width + 24); $h = [single]30
    $chipPath = New-RoundedPath $cx 386 $w $h 15
    $chipBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 26, 38, 58))
    $g.FillPath($chipBrush, $chipPath)
    $chipBrush.Dispose()
    $chipPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 52, 72, 104), 1)
    $g.DrawPath($chipPen, $chipPath)
    $chipPen.Dispose(); $chipPath.Dispose()
    $brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 197, 212, 232))
    $g.DrawString($chip, $font, $brush, [single]($cx + 12), [single]393)
    $brush.Dispose(); $font.Dispose()
    $cx += $w + 8
  }

  Add-Text $g 'один HTML-файл · без зависимостей · бесплатно' 'Segoe UI' 20 ([System.Drawing.Color]::FromArgb(255, 138, 157, 184)) 64 466 ([System.Drawing.FontStyle]::Regular)
  Add-Text $g 'godspace.github.io/chess_analysis' 'Segoe UI' 24 ([System.Drawing.Color]::FromArgb(255, 122, 168, 255)) 64 504 ([System.Drawing.FontStyle]::Bold)

  $g.Dispose()
  $ogPath = Join-Path $dir 'og-preview.png'
  $og.Save($ogPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $og.Dispose()
  Write-Host 'превью og-preview.png 1200x630'
} else {
  Write-Host 'og-preview.png оставлен как есть (нет скриншота доски)'
}

Write-Host 'готово'

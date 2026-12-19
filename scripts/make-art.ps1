param([string]$HeroSource)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
function Color($hex) { [Drawing.ColorTranslator]::FromHtml($hex) }
function Point($xy) { [Drawing.PointF]::new($xy[0], $xy[1]) }
function Pen($hex, $width) {
  $pen = [Drawing.Pen]::new((Color $hex), $width)
  $pen.StartCap = $pen.EndCap = [Drawing.Drawing2D.LineCap]::Round
  $pen.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
  $pen
}
function Stroke($surface, $pen, $points) {
  $surface.DrawLines($pen, [Drawing.PointF[]]@($points | ForEach-Object { Point $_ }))
}
foreach ($size in 192, 512) {
  $image = [Drawing.Bitmap]::new($size, $size)
  $surface = [Drawing.Graphics]::FromImage($image)
  $surface.SmoothingMode = 'AntiAlias'
  $surface.Clear((Color '#d64c28'))
  $surface.ScaleTransform($size / 100.0, $size / 100.0)
  $pen = Pen '#ffffff' 5.4
  Stroke $surface $pen @(@(34, 66), @(48, 34))
  Stroke $surface $pen @(@(46, 66), @(60, 34))
  Stroke $surface $pen @(@(58, 66), @(72, 34))
  $image.Save((Join-Path $PWD "public/icon-$size.png"), [Drawing.Imaging.ImageFormat]::Png)
  $pen.Dispose()
  $surface.Dispose()
  $image.Dispose()
}

# Original side-view pose drawings. Coordinates are head, shoulder, hip, knee, ankle,
# elbow, hand, alternate knee, alternate ankle, alternate elbow, alternate hand.
$poses = @{
  squat = @('149,47 148,65 142,105 148,133 146,160 153,84 161,105 137,135 134,160 143,84 153,105', '164,67 159,84 129,118 167,129 148,160 181,90 204,88 158,131 139,160 172,97 198,95')
  pushup = @('194,102 179,112 129,121 87,135 56,151 177,132 176,159 87,138 54,154 166,130 166,159', '194,128 178,135 130,140 88,143 56,153 151,143 177,159 87,147 52,155 149,150 168,158')
  plank = @('190,92 172,100 129,106 86,119 60,136 169,125 189,136 84,122 55,138 158,128 181,137', '192,112 174,121 126,129 86,140 55,156 174,155 204,157 83,143 51,155 163,153 194,157')
  lunge = @('146,48 148,67 148,104 149,135 151,160 147,84 150,100 135,135 135,159 137,85 140,101', '160,62 154,79 145,115 180,123 181,160 157,97 153,112 110,146 89,154 143,98 143,111')
  bridge = @('189,149 174,151 128,152 105,118 81,158 144,159 124,159 96,121 72,159 139,158 117,158', '192,148 176,150 130,120 95,106 75,155 148,155 126,159 88,111 67,157 143,160 119,160')
  walk = @('150,45 145,63 139,106 155,131 169,158 156,81 170,94 113,133 92,151 127,83 117,103', '156,45 149,64 144,104 127,136 106,158 136,86 122,99 173,123 192,152 165,83 178,99')
  rotation = @('140,45 140,63 139,104 154,134 157,158 169,67 190,65 123,134 119,158 110,68 91,66', '150,45 148,63 140,104 153,134 157,158 169,73 191,63 124,136 119,158 132,74 157,79')
  calf = @('146,48 146,65 144,104 147,132 147,158 152,84 156,106 134,133 133,158 140,85 142,105', '146,39 146,57 144,96 147,124 143,151 153,77 155,98 134,124 130,151 140,78 142,96')
}
foreach ($name in $poses.Keys) {
  for ($i = 0; $i -lt 2; $i++) {
    $image = [Drawing.Bitmap]::new(280, 186)
    $surface = [Drawing.Graphics]::FromImage($image)
    $surface.SmoothingMode = 'AntiAlias'
    $surface.Clear((Color '#f2eee7'))
    $main = Pen '#343932' 7
    $back = Pen '#9b968b' 5
    $accent = Pen '#c95433' 4
    $floor = Pen '#d7d1c5' 1
    $p = @($poses[$name][$i].Split(' ') | ForEach-Object { ,@($_.Split(',') | ForEach-Object { [float]$_ }) })
    Stroke $surface $floor @(@(44, 166), @(232,166))
    Stroke $surface $back @($p[2], $p[7], $p[8], @(($p[8][0] + 8), ($p[8][1] + 2)))
    Stroke $surface $back @($p[1], $p[9], $p[10])
    Stroke $surface $main @($p[1], $p[2], $p[3], $p[4], @(($p[4][0] + 10), ($p[4][1] + 2)))
    Stroke $surface $accent @($p[1], $p[5], $p[6])
    $surface.DrawEllipse($main, ($p[0][0] - 7), ($p[0][1] - 8), 14, 15)
    $suffix = @('start', 'end')[$i]
    $image.Save((Join-Path $PWD "public/media/$name-$suffix.png"), [Drawing.Imaging.ImageFormat]::Png)
    $floor.Dispose()
    $accent.Dispose()
    $back.Dispose()
    $main.Dispose()
    $surface.Dispose()
    $image.Dispose()
  }
}

if ($HeroSource) {
  $source = [Drawing.Image]::FromFile((Resolve-Path -LiteralPath $HeroSource).Path)
  $encoder = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object MimeType -eq 'image/jpeg'
  $parameters = [Drawing.Imaging.EncoderParameters]::new(1)
  $parameters.Param[0] = [Drawing.Imaging.EncoderParameter]::new([Drawing.Imaging.Encoder]::Quality, [long]85)
  $source.Save((Join-Path $PWD 'public/media/training-studio.jpg'), $encoder, $parameters)
  $parameters.Dispose()
  $source.Dispose()
}

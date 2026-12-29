param(
  [string]$WebRoot = 'dist',
  [string]$Output = 'release/ClassicMinesweeper-1.1.0-x64.exe'
)
$ErrorActionPreference='Stop'
$base=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
Set-Location -LiteralPath $base
$version='1.0.3537.50'
$sha='5EA526BBD728ADDA0DA4D31219267E96460494A427E4894C4E09D9F320F4B9AA'
$sdk=Join-Path $base 'cache/sdk'
$nuget=Join-Path $sdk 'webview.nupkg'
New-Item -ItemType Directory -Force -Path $sdk | Out-Null
if (!(Test-Path -LiteralPath $nuget)) {
  Invoke-WebRequest -UseBasicParsing -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile $nuget
}
if ((Get-FileHash -LiteralPath $nuget -Algorithm SHA256).Hash -ne $sha) { throw 'WebView2 SDK checksum mismatch' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$z=[IO.Compression.ZipFile]::OpenRead($nuget)
$files=@('lib/net462/Microsoft.Web.WebView2.Core.dll','lib/net462/Microsoft.Web.WebView2.WinForms.dll','runtimes/win-x64/native/WebView2Loader.dll','LICENSE.txt','NOTICE.txt')
try {
  foreach ($name in $files) {
    $e=$z.GetEntry($name)
    $dest=Join-Path $sdk $e.Name
    if (!(Test-Path -LiteralPath $dest)) { [IO.Compression.ZipFileExtensions]::ExtractToFile($e,$dest) }
    $r=$e.Open()
    try { $digest=[BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($r)).Replace('-','') } finally { $r.Dispose() }
    if ((Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash -ne $digest) {throw 'WebView2 component mismatch'}
  }
} finally {$z.Dispose()}
$csc=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$www=(Resolve-Path -LiteralPath $WebRoot).Path
if (!(Test-Path -LiteralPath (Join-Path $www 'index.html'))) {throw 'Build the web app first'}
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Output) | Out-Null
$Output = [IO.Path]::GetFullPath((Join-Path $base $Output))
$argsList=@('/nologo','/target:winexe','/platform:x64','/optimize+','/debug-','/codepage:65001','/win32icon:build\icon.ico',"/out:$Output",'/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll','/reference:System.Web.Extensions.dll')
foreach ($name in $files) {
  $filename=[IO.Path]::GetFileName($name)
  $file=Join-Path $sdk $filename
  if ($filename.StartsWith('Microsoft.Web.WebView2.')) { $argsList+="/reference:$file" }
  $argsList+="/resource:$file,bundle/$filename"
}
foreach ($file in Get-ChildItem -LiteralPath $www -File -Recurse) {
  $rel=$file.FullName.Substring($www.Length+1).Replace('\','/')
  if ($rel -notmatch '^(index\.html|assets/[\w.-]+\.(js|css|svg|wav|png|woff2))$') {throw "Unexpected asset $rel"}
  $argsList+="/resource:$($file.FullName),bundle/web/$rel"
}
$argsList+='/resource:LICENSE,bundle/MIT.txt'
$argsList+='/resource:windows\bridge.js,bundle/bridge.js'
$argsList+='windows\Mines.cs'
& $csc @argsList
if ($LASTEXITCODE) {throw 'C# build failed'}
Get-Item -LiteralPath $Output | Select-Object Name,Length

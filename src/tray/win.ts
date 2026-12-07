import { createHash } from 'node:crypto';
import { psQuote } from './quote.js';
import type { TrayLabels } from './state.js';

/**
 * Windows: a NotifyIcon with an ApplicationContext message loop (no window). It reads
 * ~/.zerog/tray-state.json (written by the sidecar), so it goes on showing the last known
 * figures after Antigravity is closed; the only request it makes is the account switch, to
 * ZeroG on 127.0.0.1, with the token from ~/.zerog/endpoint.json (never logged).
 *
 * The body below is fixed text (no `${`, no backticks). The generated header carries the tray
 * folder and the fallback labels as PowerShell single-quoted literals; account names are read
 * as JSON at run time and never become script text.
 */
const WIN_BODY = String.raw`
$ErrorActionPreference = 'Stop'
if ($Lnk) { Remove-Item -LiteralPath $Lnk -Force -ErrorAction SilentlyContinue }
$Root = Split-Path -Parent $Dir
$StatePath = Join-Path $Root 'tray-state.json'
$EndpointPath = Join-Path $Root 'endpoint.json'
$SelfPath = Join-Path $Dir 'tray-win.ps1'
$StopPath = Join-Path $Dir 'stop'
$QuitPath = Join-Path $Dir 'quit.json'
$HelperPath = Join-Path $Dir 'helper.json'
$LogPath = Join-Path $Dir 'helper.log'
$Utf8 = New-Object System.Text.UTF8Encoding($false)
$Dot = ' ' + [char]0x00B7 + ' '
$Dash = ' ' + [char]0x2014 + ' '
$FlagPattern = '^--[A-Za-z0-9][A-Za-z0-9-]*(=[\w.:-]*)?$'

function Write-TrayLog([string]$Message) {
  try {
    if ((Test-Path -LiteralPath $LogPath) -and ((Get-Item -LiteralPath $LogPath).Length -gt 262144)) { Remove-Item -LiteralPath $LogPath -Force }
    [IO.File]::AppendAllText($LogPath, ('{0} {1}' -f [DateTime]::UtcNow.ToString('o'), $Message) + [Environment]::NewLine, $Utf8)
  } catch {}
}

function Read-TrayJson([string]$Path) {
  try {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
    return ([IO.File]::ReadAllText($Path, $Utf8) | ConvertFrom-Json)
  } catch { return $null }
}

# One helper per tray folder.
$Sha = [Security.Cryptography.SHA256]::Create()
$MutexName = 'Local\ZeroG-AGY-Tray-' + ([BitConverter]::ToString($Sha.ComputeHash($Utf8.GetBytes($Dir.ToLowerInvariant())))).Replace('-', '').Substring(0, 16)
$Mutex = New-Object System.Threading.Mutex($false, $MutexName)
$Owned = $false
try { $Owned = $Mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $Owned = $true }
if (-not $Owned) { Write-TrayLog 'another tray helper runs; this one exits'; exit 0 }

$Started = [DateTime]::UtcNow.ToString('o')
function Write-TrayHelper {
  try {
    $o = [ordered]@{ v = 1; pid = $PID; platform = 'win32'; script = $ScriptId; started = $Started; beat = [DateTime]::UtcNow.ToString('o') }
    [IO.File]::WriteAllText($HelperPath, (ConvertTo-Json -InputObject $o -Compress), $Utf8)
  } catch { Write-TrayLog ('helper file: ' + $_.Exception.Message) }
}
function Test-TrayOwner {
  $h = Read-TrayJson $HelperPath
  return ((-not $h) -or ([int]$h.pid -eq $PID))
}

$DefaultLabels = $DefaultLabelsJson | ConvertFrom-Json
$script:State = $null
$script:Online = $false
$script:Stamp = -1
$script:Ticks = 0
$script:SwitchedAt = [DateTime]::MinValue
$script:Stopping = $false
$script:Icons = @{}

function Get-TrayLabel([string]$Key) {
  $v = $null
  if ($script:State -and $script:State.labels) { $v = $script:State.labels.$Key }
  if (-not $v) { $v = $DefaultLabels.$Key }
  if (-not $v) { $v = $Key }
  return [string]$v
}

function Format-TrayText([string]$Template, [hashtable]$Values) {
  $t = $Template
  foreach ($k in $Values.Keys) { $t = $t.Replace('{' + $k + '}', [string]$Values[$k]) }
  return $t
}

function Get-TrayCulture {
  try { if ($script:State -and $script:State.locale) { return [Globalization.CultureInfo]::GetCultureInfo([string]$script:State.locale) } } catch {}
  return [Globalization.CultureInfo]::CurrentCulture
}

function ConvertTo-TrayUtc($Value) {
  if ($null -eq $Value) { return $null }
  if ($Value -is [DateTime]) { return $Value.ToUniversalTime() }
  $d = [DateTime]::MinValue
  if ([DateTime]::TryParse([string]$Value, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind, [ref]$d)) { return $d.ToUniversalTime() }
  return $null
}

function Format-TrayAge($Value) {
  $d = ConvertTo-TrayUtc $Value
  if ($null -eq $d) { return '' }
  $s = ([DateTime]::UtcNow - $d).TotalSeconds
  if ($s -lt 60) { return (Get-TrayLabel 'justNow') }
  if ($s -lt 3600) { return (Format-TrayText (Get-TrayLabel 'minutesAgo') @{ n = [int][Math]::Floor($s / 60) }) }
  if ($s -lt 172800) { return (Format-TrayText (Get-TrayLabel 'hoursAgo') @{ n = [int][Math]::Floor($s / 3600) }) }
  return (Format-TrayText (Get-TrayLabel 'daysAgo') @{ n = [int][Math]::Floor($s / 86400) })
}

function Format-TrayReset($Value) {
  $d = ConvertTo-TrayUtc $Value
  if ($null -eq $d) { return '' }
  $c = Get-TrayCulture
  $local = $d.ToLocalTime()
  $now = [DateTime]::Now
  if ($local.Date -eq $now.Date) { $t = $local.ToString('t', $c) }
  elseif (($local - $now).TotalDays -lt 6) { $t = $local.ToString('ddd', $c) + ' ' + $local.ToString('t', $c) }
  else { $t = $local.ToString('g', $c) }
  return (Format-TrayText (Get-TrayLabel 'resetsAt') @{ t = $t })
}

function Format-TrayPercent($Remaining) {
  $r = [double]$Remaining
  if ($r -lt 0) { $r = 0 } elseif ($r -gt 1) { $r = 1 }
  return ('{0}%' -f [int][Math]::Round($r * 100, [MidpointRounding]::AwayFromZero))
}

function Format-TrayWindow([string]$Group, $Window) {
  $name = $Group
  if ($Window.label) { $name = $Group + $Dot + [string]$Window.label }
  $line = $name + ' ' + (Format-TrayPercent $Window.remaining)
  $reset = Format-TrayReset $Window.resetAt
  if ($reset) { $line += $Dot + $reset }
  return $line
}

function Format-TrayAccountQuota($Account) {
  if (-not $Account.quota -or -not $Account.quota.groups) { return '' }
  $parts = @()
  foreach ($g in @($Account.quota.groups)) {
    if (-not $g) { continue }
    $low = $null
    foreach ($w in @($g.windows)) { if ($w -and ($null -eq $low -or [double]$w.remaining -lt [double]$low.remaining)) { $low = $w } }
    if ($low) { $parts += ([string]$g.name + ' ' + (Format-TrayPercent $low.remaining)) }
  }
  if ($Account.refreshed) { $when = Format-TrayText (Get-TrayLabel 'refreshedAt') @{ t = (Format-TrayAge $Account.refreshed) } }
  else { $when = Format-TrayText (Get-TrayLabel 'readAt') @{ t = (Format-TrayAge $Account.quota.at) } }
  return (($parts -join ', ') + $Dot + $when)
}

function Get-TrayEndpoint {
  $e = Read-TrayJson $EndpointPath
  if (-not $e) { return $null }
  $id = 0
  $port = 0
  if (-not [int]::TryParse([string]$e.pid, [ref]$id) -or $id -le 0) { return $null }
  if (-not [int]::TryParse([string]$e.port, [ref]$port) -or $port -le 0 -or $port -gt 65535) { return $null }
  if ([string]$e.token -notmatch '^[0-9A-Fa-f]{16,512}$') { return $null }
  if (-not (Get-Process -Id $id -ErrorAction SilentlyContinue)) { return $null }
  return @{ port = $port; token = [string]$e.token }
}

function Read-TrayState {
  $s = Read-TrayJson $StatePath
  if ($s -and ([string]$s.v -eq '1')) { $script:State = $s }
}

# A ring whose arc is the remaining quota of the window that runs out first.
function Get-TrayIcon($Remaining) {
  $key = 'none'
  if ($null -ne $Remaining) { $key = [string][int][Math]::Round([double]$Remaining * 100, [MidpointRounding]::AwayFromZero) }
  if ($script:Icons.ContainsKey($key)) { return $script:Icons[$key] }
  $size = 32
  $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  try {
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.Clear([System.Drawing.Color]::Transparent)
    $w = 6.0
    $rect = New-Object System.Drawing.RectangleF(($w / 2 + 1), ($w / 2 + 1), ($size - $w - 2), ($size - $w - 2))
    $trackColor = [System.Drawing.Color]::FromArgb(170, 140, 140, 140)
    $color = $null
    $sweep = 0.0
    if ($null -ne $Remaining) {
      $r = [Math]::Max(0.0, [Math]::Min(1.0, [double]$Remaining))
      if ($r -le 0.05) { $color = [System.Drawing.Color]::FromArgb(255, 229, 57, 53); $trackColor = [System.Drawing.Color]::FromArgb(140, 229, 57, 53) }
      elseif ($r -le 0.5) { $color = [System.Drawing.Color]::FromArgb(255, 245, 166, 35); $trackColor = [System.Drawing.Color]::FromArgb(110, 140, 140, 140) }
      else { $color = [System.Drawing.Color]::FromArgb(255, 66, 133, 244); $trackColor = [System.Drawing.Color]::FromArgb(110, 140, 140, 140) }
      $sweep = $r * 360.0
    }
    $track = New-Object System.Drawing.Pen($trackColor, $w)
    $g.DrawEllipse($track, $rect)
    $track.Dispose()
    if ($color -and $sweep -gt 0) {
      $pen = New-Object System.Drawing.Pen($color, $w)
      if ($sweep -ge 359.5) { $g.DrawEllipse($pen, $rect) }
      else {
        $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
        $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
        $g.DrawArc($pen, $rect, [single]-90, [single]$sweep)
      }
      $pen.Dispose()
    }
  } finally { $g.Dispose() }
  $icon = [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
  $bmp.Dispose()
  $script:Icons[$key] = $icon
  return $icon
}

# NotifyIcon.Text stops at 63 characters in .NET Framework; Windows itself shows 127.
function Set-TrayTooltip([string]$Text) {
  if ($Text.Length -gt 127) { $Text = $Text.Substring(0, 127) }
  try {
    $t = [System.Windows.Forms.NotifyIcon]
    $flags = [Reflection.BindingFlags]'NonPublic,Instance'
    $t.GetField('text', $flags).SetValue($Notify, $Text)
    if ($t.GetField('added', $flags).GetValue($Notify)) { [void]$t.GetMethod('UpdateIcon', $flags).Invoke($Notify, @($true)) }
  } catch {
    if ($Text.Length -gt 63) { $Text = $Text.Substring(0, 62) + [char]0x2026 }
    $Notify.Text = $Text
  }
}

function Update-TrayIcon {
  $low = $null
  if ($script:State -and $script:State.quota -and $script:State.quota.lowest) { $low = [double]$script:State.quota.lowest.remaining }
  $Notify.Icon = Get-TrayIcon $low
  $tip = 'ZeroG'
  if ($script:State -and $script:State.tooltip) { $tip = [string]$script:State.tooltip }
  Set-TrayTooltip $tip
}

function Update-Tray([bool]$Force) {
  $stamp = [long]0
  try { $stamp = (Get-Item -LiteralPath $StatePath -ErrorAction Stop).LastWriteTimeUtc.Ticks } catch {}
  $online = [bool](Get-TrayEndpoint)
  if ($Force -or $stamp -ne $script:Stamp -or $online -ne $script:Online) {
    $script:Stamp = $stamp
    $script:Online = $online
    Read-TrayState
    Update-TrayIcon
  }
}

function Add-TrayItem($Items, [string]$Text, [bool]$Enabled = $true, $Tag = $null, $OnClick = $null) {
  $item = New-Object System.Windows.Forms.ToolStripMenuItem
  $item.Text = $Text.Replace('&', '&&')
  $item.Enabled = $Enabled
  if ($null -ne $Tag) { $item.Tag = $Tag }
  if ($OnClick) { $item.add_Click($OnClick) }
  [void]$Items.Add($item)
  return $item
}

function Build-TrayMenu {
  $Menu.SuspendLayout()
  try {
    $Menu.Items.Clear()
    $st = $script:State
    $online = [bool](Get-TrayEndpoint)
    $script:Online = $online
    $cur = $null
    if ($st) { $cur = $st.current }
    $head = Get-TrayLabel 'notSignedIn'
    if ($cur) {
      $head = [string]$cur.label
      if ($cur.plan) { $head += $Dot + [string]$cur.plan }
    }
    $h = Add-TrayItem $Menu.Items $head $false
    $h.Font = New-Object System.Drawing.Font($Menu.Font, [System.Drawing.FontStyle]::Bold)
    if (-not $online) { [void](Add-TrayItem $Menu.Items (Get-TrayLabel 'offline') $false) }
    if ($cur) {
      $q = $st.quota
      if ($q -and $q.groups) {
        foreach ($g in @($q.groups)) { foreach ($w in @($g.windows)) { if ($w) { [void](Add-TrayItem $Menu.Items ('    ' + (Format-TrayWindow ([string]$g.name) $w))) } } }
        if (-not $q.live -or -not $online) { [void](Add-TrayItem $Menu.Items ('    ' + (Format-TrayText (Get-TrayLabel 'readAt') @{ t = (Format-TrayAge $q.at) })) $false) }
      } else { [void](Add-TrayItem $Menu.Items ('    ' + (Get-TrayLabel 'noQuota')) $false) }
    }
    if ($st -and $st.today -and $st.today.text) { [void](Add-TrayItem $Menu.Items ([string]$st.today.text)) }
    [void]$Menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))

    $canSwitch = [bool]($st -and $st.canSwitch)
    # A switch the state file reports counts for 10 minutes: Antigravity may have been closed half-way.
    $stAt = $null
    if ($st) { $stAt = ConvertTo-TrayUtc $st.at }
    $switching = ([bool]($st -and $st.switching -and $stAt) -and (([DateTime]::UtcNow - $stAt).TotalMinutes -lt 10)) -or (([DateTime]::UtcNow - $script:SwitchedAt).TotalMinutes -lt 3)
    $title = 'accounts'
    if ($canSwitch) { $title = 'switchTo' }
    $sub = Add-TrayItem $Menu.Items (Get-TrayLabel $title)
    $hint = $null
    if (-not $canSwitch) { $hint = 'switchUnavailable' } elseif ($switching) { $hint = 'switching' } elseif (-not $online) { $hint = 'switchNeedsZerog' }
    if ($hint) { [void](Add-TrayItem $sub.DropDownItems (Get-TrayLabel $hint) $false) }
    $savedCount = 0
    if ($st -and $st.accounts) {
      foreach ($a in @($st.accounts)) {
        if (-not $a -or $a.current) { continue }
        $text = [string]$a.label
        if ($a.plan) { $text += $Dot + [string]$a.plan }
        $qt = Format-TrayAccountQuota $a
        if ($qt) { $text += $Dash + $qt }
        if ($a.saved) {
          $savedCount++
          [void](Add-TrayItem $sub.DropDownItems $text ($canSwitch -and $online -and -not $switching) ([string]$a.id) $OnSwitch)
        } else {
          [void](Add-TrayItem $sub.DropDownItems ($text + $Dot + (Get-TrayLabel 'notSaved')) $false)
        }
      }
    }
    if ($canSwitch -and $savedCount -eq 0) { [void](Add-TrayItem $sub.DropDownItems (Get-TrayLabel 'noSavedAccounts') $false) }

    $agPath = ''
    if ($st -and $st.antigravity -and $st.antigravity.path) { $agPath = [string]$st.antigravity.path }
    $canOpen = [bool]($agPath -and (Test-Path -LiteralPath $agPath -PathType Leaf))
    [void](Add-TrayItem $Menu.Items (Get-TrayLabel 'openAntigravity') $canOpen $null $OnOpen)
    [void](Add-TrayItem $Menu.Items (Get-TrayLabel 'refresh') $true $null $OnRefresh)
    [void]$Menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
    [void](Add-TrayItem $Menu.Items (Get-TrayLabel 'quit') $true $null $OnQuit)
  } finally { $Menu.ResumeLayout() }
}

function Show-TrayMessage([string]$Text, [string]$Caption, [string]$Buttons, [string]$Icon, [string]$Default) {
  $owner = New-Object System.Windows.Forms.Form
  $owner.TopMost = $true
  $owner.ShowInTaskbar = $false
  $owner.FormBorderStyle = 'None'
  $owner.StartPosition = 'CenterScreen'
  $owner.Size = New-Object System.Drawing.Size(1, 1)
  $owner.Opacity = 0
  $owner.Show()
  $owner.Activate()
  try { return [string][System.Windows.Forms.MessageBox]::Show($owner, $Text, $Caption, [System.Windows.Forms.MessageBoxButtons]$Buttons, [System.Windows.Forms.MessageBoxIcon]$Icon, [System.Windows.Forms.MessageBoxDefaultButton]$Default) }
  finally { $owner.Close(); $owner.Dispose() }
}

function Send-TraySwitch($Endpoint, [string]$Id, [bool]$Force) {
  $handler = New-Object System.Net.Http.HttpClientHandler
  $handler.UseProxy = $false
  $client = New-Object System.Net.Http.HttpClient($handler)
  $client.Timeout = [TimeSpan]::FromSeconds(20)
  try {
    $url = 'http://127.0.0.1:{0}/api/accounts/switch' -f [int]$Endpoint.port
    $body = ConvertTo-Json -Compress -InputObject ([ordered]@{ to = $Id; mode = 'switch'; confirm = $true; force = $Force })
    $req = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Post, $url)
    $req.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue('Bearer', [string]$Endpoint.token)
    $req.Content = New-Object System.Net.Http.StringContent($body, $Utf8, 'application/json')
    $resp = $client.SendAsync($req).GetAwaiter().GetResult()
    $text = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    $code = ''
    $err = ''
    try { $j = $text | ConvertFrom-Json; $code = [string]$j.code; $err = [string]$j.error } catch {}
    return @{ status = [int]$resp.StatusCode; code = $code; error = $err }
  } catch {
    return @{ status = 0; code = 'unreachable'; error = $_.Exception.GetBaseException().Message }
  } finally { $client.Dispose() }
}

function Invoke-TraySwitch([string]$Id) {
  if ($Id -cnotmatch '^[0-9a-f]{12}$') { return }
  $title = Get-TrayLabel 'confirmTitle'
  $ep = Get-TrayEndpoint
  if (-not $ep) { [void](Show-TrayMessage (Get-TrayLabel 'switchNeedsZerog') 'ZeroG' 'OK' 'Information' 'Button1'); return }
  $name = $Id
  foreach ($a in @($script:State.accounts)) { if ($a -and ([string]$a.id -eq $Id)) { $name = [string]$a.label } }
  if ((Show-TrayMessage (Format-TrayText (Get-TrayLabel 'confirmSwitch') @{ account = $name }) $title 'YesNo' 'Question' 'Button1') -ne 'Yes') { return }
  $r = Send-TraySwitch $ep $Id $false
  if ($r.status -eq 409 -and $r.code -eq 'tasks_running') {
    $n = '?'
    if ([string]$r.error -match '^(\d+)') { $n = $Matches[1] }
    if ((Show-TrayMessage (Format-TrayText (Get-TrayLabel 'tasksRunning') @{ n = $n }) $title 'YesNo' 'Warning' 'Button2') -ne 'Yes') { return }
    $r = Send-TraySwitch $ep $Id $true
  }
  if ($r.status -eq 202) {
    $script:SwitchedAt = [DateTime]::UtcNow
    Write-TrayLog 'switch started'
    return
  }
  Write-TrayLog ('switch refused: {0} {1}' -f $r.status, $r.code)
  $reason = 'HTTP ' + $r.status
  if ($r.error) { $reason = [string]$r.error } elseif ($r.code) { $reason = [string]$r.code }
  [void](Show-TrayMessage (Format-TrayText (Get-TrayLabel 'switchFailed') @{ reason = $reason }) 'ZeroG' 'OK' 'Error' 'Button1')
}

function Open-TrayAntigravity {
  $ag = $null
  if ($script:State) { $ag = $script:State.antigravity }
  if (-not $ag -or -not $ag.path) { return }
  $exe = [string]$ag.path
  if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { return }
  $flags = @(@($ag.args) | Where-Object { $_ -and ([string]$_ -match $FlagPattern) } | ForEach-Object { [string]$_ })
  if ($flags.Count -gt 0) { Start-Process -FilePath $exe -ArgumentList $flags -WorkingDirectory (Split-Path -Parent $exe) }
  else { Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe) }
}

function Stop-Tray([bool]$UserQuit) {
  if ($script:Stopping) { return }
  $script:Stopping = $true
  if ($UserQuit) {
    try { [IO.File]::WriteAllText($QuitPath, (ConvertTo-Json -Compress -InputObject ([ordered]@{ at = [DateTime]::UtcNow.ToString('o'); pid = $PID })), $Utf8) } catch {}
  }
  $Timer.Stop()
  $Notify.Visible = $false
  $Context.ExitThread()
}

$OnSwitch = { param($s, $e) try { Invoke-TraySwitch ([string]$s.Tag) } catch { Write-TrayLog ('switch: ' + $_.Exception.Message) } }
$OnOpen = { param($s, $e) try { Open-TrayAntigravity } catch { Write-TrayLog ('open: ' + $_.Exception.Message) } }
$OnRefresh = { param($s, $e) try { Update-Tray $true } catch { Write-TrayLog ('refresh: ' + $_.Exception.Message) } }
$OnQuit = { param($s, $e) try { Stop-Tray $true } catch { Write-TrayLog ('quit: ' + $_.Exception.Message) } }
$Notify = $null

try {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  Add-Type -AssemblyName System.Net.Http
  try { [System.Windows.Forms.Application]::SetUnhandledExceptionMode([System.Windows.Forms.UnhandledExceptionMode]::CatchException) } catch {}
  [System.Windows.Forms.Application]::add_ThreadException({ param($s, $e) Write-TrayLog ('error: ' + $e.Exception.Message) })
  [System.Windows.Forms.Application]::EnableVisualStyles()

  Write-TrayHelper
  $Menu = New-Object System.Windows.Forms.ContextMenuStrip
  $Notify = New-Object System.Windows.Forms.NotifyIcon
  $Notify.ContextMenuStrip = $Menu
  $Context = New-Object System.Windows.Forms.ApplicationContext
  $Timer = New-Object System.Windows.Forms.Timer
  $Timer.Interval = 2000
  Update-Tray $true
  Build-TrayMenu
  $Notify.Visible = $true

  # The menu is rebuilt each time it opens, so the ages in it are current.
  $Menu.add_Opening({ param($s, $e) try { Build-TrayMenu; $e.Cancel = $false } catch { Write-TrayLog ('menu: ' + $_.Exception.Message) } })
  $Notify.add_MouseUp({
    param($s, $e)
    if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
      try { [void][System.Windows.Forms.NotifyIcon].GetMethod('ShowContextMenu', [Reflection.BindingFlags]'NonPublic,Instance').Invoke($Notify, $null) } catch {}
    }
  })
  # Every 2 s: the stop flag and whether the state file changed; every 30 s: a full re-read and a heartbeat.
  $Timer.add_Tick({
    try {
      if ((Test-Path -LiteralPath $StopPath) -or -not (Test-Path -LiteralPath $SelfPath)) { Stop-Tray $false; return }
      $script:Ticks++
      if (($script:Ticks % 15) -eq 0) {
        if (-not (Test-TrayOwner)) { Write-TrayLog 'another helper took over'; Stop-Tray $false; return }
        Write-TrayHelper
        Update-Tray $true
      } else { Update-Tray $false }
    } catch { Write-TrayLog ('tick: ' + $_.Exception.Message) }
  })
  $Timer.Start()
  Write-TrayLog ('started, pid ' + $PID)
  [System.Windows.Forms.Application]::Run($Context)
} catch {
  Write-TrayLog ('stopped by an error: ' + $_.Exception.Message)
} finally {
  if ($Notify) { $Notify.Visible = $false; $Notify.Dispose() }
  if (Test-TrayOwner) { Remove-Item -LiteralPath $HelperPath -Force -ErrorAction SilentlyContinue }
  try { $Mutex.ReleaseMutex() } catch {}
  Write-TrayLog 'stopped'
}
`;

/** Changes whenever the helper's code changes: a running helper with another id is replaced. */
export const WIN_SCRIPT_ID = createHash('sha256').update(WIN_BODY).digest('hex').slice(0, 12);

export const WIN_SCRIPT_NAME = 'tray-win.ps1';

/**
 * The script file: `param` first (the launcher passes -Lnk), then the folder, the script id and
 * the fallback labels as single-quoted literals, then the fixed body.
 */
export function windowsTrayScript(opts: { dir: string; labels: TrayLabels }): string {
  if (/[\r\n\0]/.test(opts.dir)) throw new Error('the tray folder contains a line break');
  return [
    '# Written by ZeroG-AGY-Toolkit: the tray icon. It shows ~/.zerog/tray-state.json and asks ZeroG on 127.0.0.1 to switch accounts.',
    'param([string]$Lnk)',
    `$Dir = ${psQuote(opts.dir)}`,
    `$ScriptId = ${psQuote(WIN_SCRIPT_ID)}`,
    `$DefaultLabelsJson = ${psQuote(JSON.stringify(opts.labels))}`,
  ].join('\r\n') + WIN_BODY.replace(/\r?\n/g, '\r\n');
}

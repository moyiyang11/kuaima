param([int]$ProcessId = 17144, [string]$Out = "F:\BianChengXiangMu\快马\docs\mp_window.png")
$src = @"
using System;
using System.Runtime.InteropServices;
public class Win32Shot {
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int n);
}
"@
Add-Type -TypeDefinition $src
Add-Type -AssemblyName System.Drawing
$p = Get-Process -Id $ProcessId -ErrorAction Stop
$h = $p.MainWindowHandle
[Win32Shot]::ShowWindow($h, 9) | Out-Null
[Win32Shot]::SetForegroundWindow($h) | Out-Null
Start-Sleep -Milliseconds 400
$r = New-Object Win32Shot+RECT
[Win32Shot]::GetWindowRect($h, [ref]$r) | Out-Null
$w = $r.Right - $r.Left; $ht = $r.Bottom - $r.Top
$bmp = New-Object System.Drawing.Bitmap($w, $ht)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($r.Left, $r.Top, 0, 0, $bmp.Size)
$tw = 1200
if ($w -gt $tw) { $th = [int]($ht * $tw / $w); $small = New-Object System.Drawing.Bitmap($tw, $th); $g2 = [System.Drawing.Graphics]::FromImage($small); $g2.InterpolationMode = 'HighQualityBicubic'; $g2.DrawImage($bmp, 0, 0, $tw, $th); $small.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png) } else { $bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png) }
"rect=$($r.Left),$($r.Top),$w,$ht saved=$Out"

param([int]$ProcessId = 17144, [string]$Out = "F:\BianChengXiangMu\快马\docs\mp_window.png")
$src = @"
using System;
using System.Runtime.InteropServices;
public class Win32PW {
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdc, uint flags);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int n);
}
"@
Add-Type -TypeDefinition $src
Add-Type -AssemblyName System.Drawing
$p = Get-Process -Id $ProcessId -ErrorAction Stop
$h = $p.MainWindowHandle
[Win32PW]::ShowWindow($h, 9) | Out-Null
[Win32PW]::SetForegroundWindow($h) | Out-Null
Start-Sleep -Milliseconds 500
$r = New-Object Win32PW+RECT
[Win32PW]::GetWindowRect($h, [ref]$r) | Out-Null
$w = $r.Right - $r.Left; $ht = $r.Bottom - $r.Top
$bmp = New-Object System.Drawing.Bitmap($w, $ht)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$hdc = $g.GetHdc()
$ok = [Win32PW]::PrintWindow($h, $hdc, 2)
$g.ReleaseHdc($hdc)
$g.Dispose()
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
"printwindow=$ok rect=$($r.Left),$($r.Top),$w,$ht out=$Out"

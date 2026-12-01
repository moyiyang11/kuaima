param([int]$ProcessId = 17144)
$src = @"
using System;
using System.Runtime.InteropServices;
public class Win32Focus {
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
"@
Add-Type -TypeDefinition $src
$p = Get-Process -Id $ProcessId -ErrorAction Stop
$h = $p.MainWindowHandle
"pid=$ProcessId hwnd=$h title=$($p.MainWindowTitle)"
[Win32Focus]::ShowWindow($h, 9) | Out-Null
[Win32Focus]::SetForegroundWindow($h) | Out-Null
"foreground requested"

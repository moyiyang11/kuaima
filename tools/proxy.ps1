param([string]$mode = "on")
$p = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings"
if ($mode -eq "on") {
    Set-ItemProperty -Path $p -Name ProxyEnable -Value 1
    Set-ItemProperty -Path $p -Name ProxyServer -Value "127.0.0.1:8080"
    Set-ItemProperty -Path $p -Name ProxyOverride -Value "localhost;127.0.0.1;<local>"
} else {
    Set-ItemProperty -Path $p -Name ProxyEnable -Value 0
}
$src = @"
using System;
using System.Runtime.InteropServices;
public class WinInetHelper {
    [DllImport("wininet.dll", SetLastError = true)]
    public static extern bool InternetSetOption(IntPtr hInternet, int dwOption, IntPtr lpBuffer, int dwBufferLength);
}
"@
Add-Type -TypeDefinition $src
[WinInetHelper]::InternetSetOption([IntPtr]::Zero, 39, [IntPtr]::Zero, 0) | Out-Null
[WinInetHelper]::InternetSetOption([IntPtr]::Zero, 37, [IntPtr]::Zero, 0) | Out-Null
"proxy $mode"

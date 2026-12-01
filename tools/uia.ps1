param([int]$ProcessId = 17144, [string]$Invoke = "")
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$p = Get-Process -Id $ProcessId -ErrorAction Stop
$root = [System.Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle)
if (-not $root) { "no root"; exit 1 }
$walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
$count = 0
function Walk($el, $depth) {
    if ($script:count -gt 300) { return }
    $name = ""; $type = ""
    try { $name = $el.Current.Name } catch {}
    try { $type = $el.Current.ControlType.ProgrammaticName } catch {}
    $line = ("  " * $depth) + "$type | $name"
    Write-Output $line
    $script:count++
    if ($Invoke -and $name -like "*$Invoke*") {
        try {
            $pat = $el.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
            $pat.Invoke()
            Write-Output "INVOKED: $name"
        } catch { Write-Output "invoke failed: $_" }
    }
    $child = $walker.GetFirstChild($el)
    while ($child) {
        Walk $child ($depth + 1)
        try { $child = $walker.GetNextSibling($child) } catch { break }
    }
}
Walk $root 0
"count=$count"

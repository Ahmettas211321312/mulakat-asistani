# Copilot PRO - Windows yardimcisi (sabit islem listesi; disaridan komut CALISTIRMAZ)
# Her satir: base64(UTF-8 JSON) {id, op, ...} -> base64(UTF-8 JSON) {id, ok, ...}
# Yalnizca asagidaki switch'teki islemler vardir. Invoke-Expression, Start-Process, kayit defteri, dosya silme YOK.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class CP {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] p, int cb);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc e, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool f);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int cb);

  // Koordinatlar her zaman fiziksel piksel: PowerShell DPI-farkinda degildir, is parcacigi acikca PerMonitorV2 yapilir
  static void Dpi() { try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { } }
  static void Send(List<INPUT> l) { INPUT[] a = l.ToArray(); if (a.Length > 0 && SendInput((uint)a.Length, a, Marshal.SizeOf(typeof(INPUT))) != a.Length) throw new Exception("SENDINPUT"); }
  static INPUT M(uint f, int d) { INPUT i = new INPUT(); i.type = 0; i.u.mi.dwFlags = f; i.u.mi.mouseData = unchecked((uint)d); return i; }
  static INPUT K(ushort vk, ushort sc, uint f) { INPUT i = new INPUT(); i.type = 1; i.u.ki.wVk = vk; i.u.ki.wScan = sc; i.u.ki.dwFlags = f; return i; }
  static bool Ext(int vk) { return (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E; }
  public static void Click(int x, int y, int n) {
    Dpi(); if (!SetCursorPos(x, y)) throw new Exception("SETCURSOR");
    System.Threading.Thread.Sleep(40);
    List<INPUT> l = new List<INPUT>(); for (int i = 0; i < n; i++) { l.Add(M(0x0002, 0)); l.Add(M(0x0004, 0)); } Send(l);
  }
  public static void Scroll(int x, int y, int d) { Dpi(); SetCursorPos(x, y); List<INPUT> l = new List<INPUT>(); l.Add(M(0x0800, d)); Send(l); }
  public static void Text(string s) { List<INPUT> l = new List<INPUT>(); foreach (char c in s) { l.Add(K(0, c, 0x0004)); l.Add(K(0, c, 0x0004 | 0x0002)); } Send(l); }
  // Tek SendInput cagrisi: yarida kesilse bile Ctrl/Alt/Shift basili kalmaz
  public static void Chord(int[] v) {
    List<INPUT> l = new List<INPUT>();
    for (int i = 0; i < v.Length; i++) l.Add(K((ushort)v[i], 0, Ext(v[i]) ? 1u : 0u));
    for (int i = v.Length - 1; i >= 0; i--) l.Add(K((ushort)v[i], 0, (Ext(v[i]) ? 1u : 0u) | 2u));
    Send(l);
  }
  public static long Fg() { return GetForegroundWindow().ToInt64(); }
  public static long At(int x, int y) { Dpi(); POINT p = new POINT(); p.X = x; p.Y = y; return GetAncestor(WindowFromPoint(p), 2).ToInt64(); }
  public static string Title(long h) { IntPtr w = new IntPtr(h); StringBuilder s = new StringBuilder(GetWindowTextLength(w) + 2); GetWindowText(w, s, s.Capacity); return s.ToString(); }
  public static int Pid(long h) { uint p; GetWindowThreadProcessId(new IntPtr(h), out p); return (int)p; }
  public static bool Min(long h) { return IsIconic(new IntPtr(h)); }
  public static long[] List() {
    List<long> r = new List<long>();
    EnumWindows(delegate(IntPtr h, IntPtr l) { int c = 0; try { DwmGetWindowAttribute(h, 14, out c, 4); } catch (DllNotFoundException) { } if (IsWindowVisible(h) && c == 0 && GetWindowTextLength(h) > 0) r.Add(h.ToInt64()); return r.Count < 200; }, IntPtr.Zero);
    return r.ToArray();
  }
  public static bool Focus(long h) {
    IntPtr w = new IntPtr(h); if (!IsWindow(w)) return false; if (IsIconic(w)) ShowWindow(w, 9);
    uint p; uint a = GetWindowThreadProcessId(GetForegroundWindow(), out p); uint b = GetCurrentThreadId(); bool t = a != 0 && a != b && AttachThreadInput(b, a, true);
    try { SetForegroundWindow(w); } finally { if (t) AttachThreadInput(b, a, false); }
    for (int i = 0; i < 15; i++) { if (GetForegroundWindow() == w) return true; System.Threading.Thread.Sleep(20); }
    return false;
  }
  public static void Show(long h, int c) { ShowWindow(new IntPtr(h), c); }
  public static void Close(long h) { PostMessage(new IntPtr(h), 0x0010, IntPtr.Zero, IntPtr.Zero); }
}
'@
$uia = $false
try { Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase; $uia = $true } catch { }

function Win([long]$h) {
  if ($h -eq 0) { return $null }
  $p = [CP]::Pid($h); $n = ''
  try { $n = (Get-Process -Id $p).ProcessName } catch { }
  return @{ hwnd = [string]$h; pid = $p; process = $n; title = [CP]::Title($h); min = [CP]::Min($h) }
}
function Element([int]$x, [int]$y) {
  if (-not $uia) { return $null }
  try {
    $e = [System.Windows.Automation.AutomationElement]::FromPoint((New-Object System.Windows.Point($x, $y)))
    $names = @(); $w = [System.Windows.Automation.TreeWalker]::ControlViewWalker; $c = $e
    for ($i = 0; $i -lt 3 -and $c -ne $null; $i++) { $names += [string]$c.Current.Name; if ($c.Current.ControlType.ProgrammaticName -match 'Button|MenuItem|Hyperlink|TabItem|CheckBox') { break }; $c = $w.GetParent($c) }
    return @{ name = [string]$e.Current.Name; type = ($e.Current.ControlType.ProgrammaticName -replace '^ControlType\.', ''); help = [string]$e.Current.HelpText; id = [string]$e.Current.AutomationId; password = [bool]$e.Current.IsPassword; names = $names }
  } catch { return $null }
}
function Reply($o) { [Console]::Out.WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $o -Depth 6 -Compress)))); [Console]::Out.Flush() }

Reply @{ id = 0; ok = $true; uia = $uia }
while ($null -ne ($line = [Console]::In.ReadLine())) {
  if (-not $line.Trim()) { continue }
  $id = -1
  try {
    $q = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line.Trim())) | ConvertFrom-Json
    $id = $q.id; $r = @{ id = $id; ok = $true }
    switch -CaseSensitive ([string]$q.op) {
      'windows' { $r.fg = Win ([CP]::Fg()); $r.windows = @([CP]::List() | ForEach-Object { Win $_ }) }
      'fg'      { $r.fg = Win ([CP]::Fg()) }
      'at'      { $r.win = Win ([CP]::At([int]$q.x, [int]$q.y)); $r.el = Element ([int]$q.x) ([int]$q.y) }
      'click'   { [CP]::Click([int]$q.x, [int]$q.y, [Math]::Min(2, [Math]::Max(1, [int]$q.n))) }
      'scroll'  { [CP]::Scroll([int]$q.x, [int]$q.y, [int]$q.d) }
      'text'    { [CP]::Text([string]$q.s) }
      'chord'   { [CP]::Chord([int[]]@($q.v)) }
      'focus'   { $r.ok = [CP]::Focus([long]$q.hwnd) }
      'show'    { [CP]::Show([long]$q.hwnd, [int]$q.c) }
      'close'   { [CP]::Close([long]$q.hwnd) }
      'apps'    { $r.apps = @(Get-StartApps | ForEach-Object { @{ name = $_.Name; id = $_.AppID } }) }
      default   { throw 'BILINMEYEN ISLEM' }
    }
    Reply $r
  } catch { Reply @{ id = $id; ok = $false; error = [string]$_.Exception.Message } }
}

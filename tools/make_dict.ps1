param([string]$Src, [string]$Out, [int]$Shards = 64)
# Woordenboek voor het tabblad Opzoeken: CC-CEDICT (https://cc-cedict.org, CC BY-SA 4.0)
# omgezet naar kleine bestanden site/dict/0.json .. 63.json, verdeeld op het eerste teken
# (codepunt mod 64). Zo haalt de app alleen het stukje op dat hij nodig heeft.
# Vorm: {"woord":[["pin1 yin1","betekenis 1/betekenis 2"], ...]}  (vereenvoudigde tekens)
# Gebruik: powershell -File tools/make_dict.ps1 -Src cedict_ts.u8 -Out site/dict
$enc = New-Object System.Text.UTF8Encoding($false)
$map = @{}
$re = [regex]'^(\S+) (\S+) \[([^\]]*)\] /(.*)/\s*$'
foreach ($line in [System.IO.File]::ReadLines($Src, $enc)) {
  if ($line.StartsWith("#")) { continue }
  $m = $re.Match($line); if (-not $m.Success) { continue }
  $simp = $m.Groups[2].Value; $py = $m.Groups[3].Value; $defs = $m.Groups[4].Value
  # volgorde: gewone woorden eerst, dan namen (pinyin met hoofdletter), dan "variant of ..."
  $rank = 0
  if ($py -cmatch '^[A-Z]') { $rank += 1 }
  if (($defs -split '/' | Where-Object { $_ -notmatch '^(old )?variant of|^see |^used in |^erhua variant' }).Count -eq 0) { $rank += 2 }
  if (-not $map.ContainsKey($simp)) { $map[$simp] = New-Object System.Collections.Generic.List[object] }
  $map[$simp].Add([pscustomobject]@{ r = $rank; i = $map[$simp].Count; py = $py; d = $defs })
}
function Esc([string]$s) { return $s.Replace('\', '\\').Replace('"', '\"') }
$buckets = @{}
foreach ($k in $map.Keys) {
  $cp = [char]::ConvertToUtf32($k, 0); $b = $cp % $Shards
  if (-not $buckets.ContainsKey($b)) { $buckets[$b] = New-Object System.Text.StringBuilder }
  $sb = $buckets[$b]
  if ($sb.Length) { [void]$sb.Append(",") }
  $es = @($map[$k] | Sort-Object r, i | ForEach-Object { '["' + (Esc $_.py) + '","' + (Esc $_.d) + '"]' })
  [void]$sb.Append('"' + (Esc $k) + '":[' + ($es -join ",") + ']')
}
New-Item -ItemType Directory -Force $Out | Out-Null
$total = 0
for ($b = 0; $b -lt $Shards; $b++) {
  $body = if ($buckets.ContainsKey($b)) { $buckets[$b].ToString() } else { "" }
  $txt = "{" + $body + "}"
  [System.IO.File]::WriteAllText((Join-Path $Out "$b.json"), $txt, $enc); $total += $enc.GetByteCount($txt)
}
"words: $($map.Count); shards: $Shards; bytes: $total"

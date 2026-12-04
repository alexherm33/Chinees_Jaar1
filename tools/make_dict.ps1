param([string]$Src, [string]$Out, [int]$Shards = 64)
# Woordenboek voor het tabblad Opzoeken: CC-CEDICT (https://cc-cedict.org, CC BY-SA 4.0)
# omgezet naar kleine bestanden site/dict/0.json .. 63.json, verdeeld op het eerste teken
# (codepunt mod 64). Zo haalt de app alleen het stukje op dat hij nodig heeft.
# Vorm: {"woord":[["pin1 yin1","betekenis 1/betekenis 2"], ...]}  (vereenvoudigde tekens)
# Betekenissen met "(vulgar)" of "(slang)" (ook "(Internet slang)" enz.) worden weggelaten, net als
# betekenissen die alleen een Engels scheldwoord zijn; een woord dat dan geen betekenis meer heeft, valt weg.
# Daarnaast site/dict/t2s.json: traditionele -> vereenvoudigde tekens, uit de woorden zelf:
#   "c": tekens met precies één vereenvoudigde vorm (paren: traditioneel, vereenvoudigd, ...)
#   "w": woorden met een teken dat meer vormen heeft (乾 -> 干 of 乾), per woord omgezet
# Gebruik: powershell -File tools/make_dict.ps1 -Src cedict_ts.u8 -Out site/dict
$enc = New-Object System.Text.UTF8Encoding($false)
$map = @{}
$re = [regex]'^(\S+) (\S+) \[([^\]]*)\] /(.*)/\s*$'
$reBad = [regex]'\([^)]*\b(vulgar|slang)\b[^)]*\)'
# Engelse scheldwoorden die CC-CEDICT niet altijd als (vulgar) markeert: zo'n betekenis valt ook weg
$block = @{}; foreach ($x in "pussy cunt twat dick cock prick fuck fucking fucker motherfucker shit bullshit bitch whore slut asshole arsehole bastard wanker tits".Split(' ')) { $block[$x] = 1 }
function Is-Bad([string]$d) { if ($reBad.IsMatch($d)) { return $true }; $x = [regex]::Replace($d.ToLower(), '\([^)]*\)', ' ').Trim(" .,!?'".ToCharArray()); return $block.ContainsKey($x) }
$t2s = @{}     # traditioneel teken -> hashtable van vereenvoudigde tekens
$pairs = New-Object System.Collections.Generic.List[object]   # woorden waarvan trad <> simp
$isSimp = @{}  # tekens die als vereenvoudigd teken voorkomen (么 is zelf vereenvoudigd: niet los naar 幺 omzetten)
$dropped = 0
foreach ($line in [System.IO.File]::ReadLines($Src, $enc)) {
  if ($line.StartsWith("#")) { continue }
  $m = $re.Match($line); if (-not $m.Success) { continue }
  $trad = $m.Groups[1].Value; $simp = $m.Groups[2].Value; $py = $m.Groups[3].Value
  # traditioneel -> vereenvoudigd, teken per teken (alleen als beide even lang zijn)
  $ta = [System.Globalization.StringInfo]::GetTextElementEnumerator($trad); $sa = [System.Globalization.StringInfo]::GetTextElementEnumerator($simp)
  $tl = New-Object System.Collections.Generic.List[string]; $sl = New-Object System.Collections.Generic.List[string]
  while ($ta.MoveNext()) { $tl.Add([string]$ta.Current) }; while ($sa.MoveNext()) { $sl.Add([string]$sa.Current) }
  if ($tl.Count -eq $sl.Count) {
    for ($i = 0; $i -lt $tl.Count; $i++) { $c = $tl[$i]; if (-not $t2s.ContainsKey($c)) { $t2s[$c] = @{} }; $t2s[$c][$sl[$i]] = 1; if ($c -ne $sl[$i]) { $isSimp[$sl[$i]] = 1 } }
    if ($trad -ne $simp) { $pairs.Add(@($trad, $simp)) }
  }
  $defs = @($m.Groups[4].Value.Split('/') | Where-Object { -not (Is-Bad $_) })
  if (-not $defs.Count) { $dropped++; continue }
  $d = $defs -join '/'
  # volgorde: gewone woorden eerst, dan namen (pinyin met hoofdletter), dan "variant of ..."
  $rank = 0
  if ($py -cmatch '^[A-Z]') { $rank += 1 }
  if (($defs | Where-Object { $_ -notmatch '^(old )?variant of|^see |^used in |^erhua variant' }).Count -eq 0) { $rank += 2 }
  if (-not $map.ContainsKey($simp)) { $map[$simp] = New-Object System.Collections.Generic.List[object] }
  $map[$simp].Add([pscustomobject]@{ r = $rank; i = $map[$simp].Count; py = $py; d = $d })
}
function Esc([string]$s) { return $s.Replace('\', '\\').Replace('"', '\"') }
$buckets = @{}
foreach ($k in $map.get_Keys()) {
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
# t2s: eenduidige tekens als paren; dubbelzinnige tekens via de woorden waarin ze staan
$cs = New-Object System.Text.StringBuilder; $one = @{}
foreach ($c in $t2s.get_Keys()) {
  $vs = @($t2s[$c].get_Keys())
  if ($vs.Count -eq 1 -and -not $isSimp.ContainsKey($c)) { if ($vs[0] -ne $c) { [void]$cs.Append($c + $vs[0]); $one[$c] = $vs[0] } }
}
# alleen woorden die teken per teken fout zouden gaan (dubbelzinnige tekens blijven dan staan)
$ws = @{}
foreach ($p in $pairs) {
  if ($p[0].Length -gt 8 -or $ws.ContainsKey($p[0]) -or $map.ContainsKey($p[0])) { continue }   # 什么 is zelf al vereenvoudigd
  $naive = ""; $e = [System.Globalization.StringInfo]::GetTextElementEnumerator($p[0]); while ($e.MoveNext()) { $c = [string]$e.Current; $naive += $(if ($one.ContainsKey($c)) { $one[$c] } else { $c }) }
  if ($naive -ne $p[1]) { $ws[$p[0]] = $p[1] }
}
$amb = @{}; foreach ($c in $t2s.get_Keys()) { if (-not $one.ContainsKey($c) -and @($t2s[$c].get_Keys()).Count -gt 1) { $amb[$c] = 1 } }
$wj = (@($ws.get_Keys() | ForEach-Object { '"' + (Esc $_) + '":"' + (Esc $ws[$_]) + '"' }) -join ",")
$tj = '{"c":"' + (Esc $cs.ToString()) + '","w":{' + $wj + '}}'
[System.IO.File]::WriteAllText((Join-Path $Out "t2s.json"), $tj, $enc)
"words: $($map.get_Count()); dropped (vulgar/slang only): $dropped; shards: $Shards; bytes: $total; t2s chars: $($cs.Length / 2); ambiguous chars: $($amb.get_Count()); t2s words: $($ws.get_Count()); t2s bytes: $($enc.GetByteCount($tj))"

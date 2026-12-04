param([string]$Cedict, [string]$Unihan, [string]$Words, [string]$Out, [int]$Keep = 6)
# Engels -> Chinees voor het tabblad Opzoeken: omgekeerde index van CC-CEDICT (CC BY-SA 4.0).
# Per Engelse betekenis (genormaliseerd: kleine letters, zonder "to"/"a"/"the" en zonder haakjes)
# de beste Chinese woorden. Rangschikking: hoe vroeg de betekenis staat, geen naam/variant/literair/
# dialect, en hoe vaak het woord voorkomt (woordenlijst van jieba, MIT; anders de tekens: Unihan kHanyuPinlu).
# Uitvoer: site/dict/en/a.json .. z.json en _.json (de rest), vorm {"drink":["喝","饮",...]}.
# De app normaliseert wat je typt op dezelfde manier (functie enNorm in index.html).
$enc = New-Object System.Text.UTF8Encoding($false)
# tekenfrequentie: som van de tellingen in kHanyuPinlu
$freq = @{}
foreach ($line in [System.IO.File]::ReadLines($Unihan, $enc)) {
  $p = $line.Split("`t"); if ($p.Count -lt 3 -or $p[1] -ne "kHanyuPinlu") { continue }
  $ch = [char]::ConvertFromUtf32([Convert]::ToInt32($p[0].Substring(2), 16))
  $n = 0; foreach ($m in [regex]::Matches($p[2], "\((\d+)\)")) { $n += [int]$m.Groups[1].Value }
  $freq[$ch] = [Math]::Log10(1 + $n)
}
# woordfrequentie (jieba dict.txt: "woord aantal soort")
$wf = @{}
foreach ($line in [System.IO.File]::ReadLines($Words, $enc)) { $p = $line.Split(" "); if ($p.Count -ge 2) { $wf[$p[0]] = [Math]::Log10(1 + [double]$p[1]) } }
$reE = [regex]'^(\S+) (\S+) \[([^\]]*)\] /(.*)/\s*$'
$reFlag = [regex]'\b(literary|classical|archaic|old|dialect|Tw|Cantonese|obsolete|slang|vulgar|abbr\.|Buddhism|Taiwan pr\.|humorous|jocular|honorific|euphemism|transliteration|onom\.|bound form)\b'
$reSkip = [regex]'^(old )?variant of|^see |^used in|^surname |^CL:|^erhua variant|^also pr\.|^pr\. '
$reHan = [regex]'\p{IsCJKUnifiedIdeographs}'
function Norm([string]$s) {
  $s = $s.ToLower()
  $s = [regex]::Replace($s, '\([^)]*\)|\[[^\]]*\]', ' ')
  $s = [regex]::Replace($s, '\s+', ' ').Trim(" .,!?;:'`"".ToCharArray())
  $s = [regex]::Replace($s, '^(to|a|an|the) ', '')
  return $s.Trim()
}
$best = @{}   # key -> hashtable hz -> score
function Add-Hit([string]$key, [string]$hz, [double]$sc) {
  if (-not $script:best.ContainsKey($key)) { $script:best[$key] = @{} }
  $h = $script:best[$key]
  if (-not $h.ContainsKey($hz) -or $h[$hz] -gt $sc) { $h[$hz] = $sc }
}
$stop = @{}; foreach ($x in "the and for with from into one's sb's sth someone something sb sth. of to in on at by up out off over not all any very your his her its our their who what which that this".Split(' ')) { $stop[$x] = 1 }
foreach ($line in [System.IO.File]::ReadLines($Cedict, $enc)) {
  if ($line.StartsWith("#")) { continue }
  $m = $reE.Match($line); if (-not $m.Success) { continue }
  $hz = $m.Groups[2].Value; $py = $m.Groups[3].Value
  $len = [System.Globalization.StringInfo]::new($hz).LengthInTextElements
  if ($len -gt 6) { continue }
  $f = 0.0; $k = 0
  foreach ($c in $hz.ToCharArray()) { $k++; if ($freq.ContainsKey([string]$c)) { $f += $freq[[string]$c] } }
  $f = $f / [Math]::Max(1, $k)
  $w = if ($wf.ContainsKey($hz)) { $wf[$hz] } else { $f * 0.3 }
  $base = [Math]::Max(0, $len - 2) * 0.3 - $w
  if ($py -cmatch '^[A-Z]') { $base += 6 }
  $defs = $m.Groups[4].Value.Split('/')
  for ($i = 0; $i -lt $defs.Count; $i++) {
    $d = $defs[$i]; if ($reSkip.IsMatch($d)) { continue }
    $sc = $base + [Math]::Min($i, 4) * 1.5
    if ($reFlag.IsMatch($d)) { $sc += 3 }
    foreach ($part in $d.Split(';')) {
      $key = Norm $part
      if (-not $key -or $key.Length -gt 40 -or $reHan.IsMatch($key)) { continue }
      Add-Hit $key $hz $sc
      # "older sister" ook onder "sister" (lager gerangschikt), zodat je op een los woord kunt zoeken
      $ws = $key.Split(' ')
      if ($ws.Count -ge 2 -and $ws.Count -le 3) { foreach ($x in $ws) { if ($x.Length -ge 3 -and -not $stop.ContainsKey($x)) { Add-Hit $x $hz ($sc + 2.5) } } }
    }
  }
}
function Esc([string]$s) { return $s.Replace('\', '\\').Replace('"', '\"') }
$buckets = @{}
foreach ($key in $best.get_Keys()) {
  $c0 = $key[0]; $b = if ($c0 -ge 'a' -and $c0 -le 'z') { [string]$c0 } else { "_" }
  if (-not $buckets.ContainsKey($b)) { $buckets[$b] = New-Object System.Text.StringBuilder }
  $sb = $buckets[$b]; if ($sb.Length) { [void]$sb.Append(",") }
  $top = @($best[$key].GetEnumerator() | Sort-Object Value | Select-Object -First $Keep | ForEach-Object { '"' + (Esc $_.Key) + '"' })
  [void]$sb.Append('"' + (Esc $key) + '":[' + ($top -join ",") + ']')
}
New-Item -ItemType Directory -Force $Out | Out-Null
$total = 0
foreach ($b in $buckets.get_Keys()) { $t = "{" + $buckets[$b].ToString() + "}"; [System.IO.File]::WriteAllText((Join-Path $Out "$b.json"), $t, $enc); $total += $enc.GetByteCount($t) }
"keys: $($best.get_Count()); files: $($buckets.Count); bytes: $total"

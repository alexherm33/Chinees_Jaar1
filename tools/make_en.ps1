param([string]$Cedict, [string]$Unihan, [string]$Words, [string]$Out, [string]$PyOut, [int]$Keep = 12)
# Twee indexen voor het tabblad Opzoeken, uit CC-CEDICT (CC BY-SA 4.0):
# 1. Engels -> Chinees (-Out, bv. site/dict/en): per Engelse betekenis (genormaliseerd: kleine letters,
#    zonder "to"/"a"/"the" en zonder haakjes) de beste Chinese woorden, met hun woordfrequentie.
#    Vorm: {"drink":[["喝",4.0],["饮",3.1],...]}. De app normaliseert wat je typt op dezelfde manier
#    (enNorm in index.html) en zet de woorden daarna nog eens in volgorde (lessen, eerste betekenis, kort en gangbaar).
# 2. Pinyin -> Chinees (-PyOut, bv. site/dict/py): per klank zonder tonen ("mingzi") de woorden met hun tonen.
#    Vorm: {"mingzi":[["名字","25",3.7],...]}; tonen per lettergreep, 5 = neutraal, meer uitspraken met "|".
# Betekenissen met "(vulgar)" of "(slang)" tellen niet mee.
# Rangschikking: hoe vroeg de betekenis staat, geen naam/variant/literair/dialect, en hoe vaak het woord
# voorkomt (woordenlijst van jieba, MIT; anders de tekens: Unicode Unihan, kHanyuPinlu).
# Uitvoer per beginletter: a.json .. z.json en _.json (de rest).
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
$reBad = [regex]'\([^)]*\b(vulgar|slang)\b[^)]*\)'
# zelfde lijst als in make_dict.ps1: Engelse scheldwoorden die CC-CEDICT niet altijd als (vulgar) markeert
$block = @{}; foreach ($x in "pussy cunt twat dick cock prick fuck fucking fucker motherfucker shit bullshit bitch whore slut asshole arsehole bastard wanker tits".Split(' ')) { $block[$x] = 1 }
function Is-Bad([string]$d) { if ($reBad.IsMatch($d)) { return $true }; $x = [regex]::Replace($d.ToLower(), '\([^)]*\)', ' ').Trim(" .,!?'".ToCharArray()); return $block.ContainsKey($x) }
$reFlag = [regex]'\b(literary|classical|archaic|old|dialect|Tw|Cantonese|obsolete|abbr\.|Buddhism|Taiwan pr\.|humorous|jocular|honorific|euphemism|transliteration|onom\.|bound form)\b'
$reSkip = [regex]'^(old )?variant of|^see |^used in|^surname |^CL:|^erhua variant|^also pr\.|^pr\. '
$reHan = [regex]'\p{IsCJKUnifiedIdeographs}'
$reSyl = [regex]'^([A-Za-z:]+?)([1-5])$'
function Norm([string]$s) {
  $s = $s.ToLower()
  $s = [regex]::Replace($s, '\([^)]*\)|\[[^\]]*\]', ' ')
  $s = [regex]::Replace($s, '\s+', ' ').Trim(" .,!?;:'`"".ToCharArray())
  $s = [regex]::Replace($s, '^(to|a|an|the) ', '')
  return $s.Trim()
}
$best = @{}   # Engelse sleutel -> hashtable woord -> score
$fr = @{}     # woord -> frequentie (log10)
$pyb = @{}    # pinyinsleutel -> hashtable woord -> [score, hashtable tonen]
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
  $defs = @($m.Groups[4].Value.Split('/') | Where-Object { -not (Is-Bad $_) })
  if (-not $defs.Count) { continue }
  $len = [System.Globalization.StringInfo]::new($hz).LengthInTextElements
  $f = 0.0; $k = 0
  foreach ($c in $hz.ToCharArray()) { $k++; if ($freq.ContainsKey([string]$c)) { $f += $freq[[string]$c] } }
  $f = $f / [Math]::Max(1, $k)
  $w = if ($wf.ContainsKey($hz)) { $wf[$hz] } else { $f * 0.3 }
  if (-not $fr.ContainsKey($hz) -or $fr[$hz] -lt $w) { $fr[$hz] = $w }
  $proper = $py -cmatch '^[A-Z]'
  $onlyRef = (@($defs | Where-Object { -not $reSkip.IsMatch($_) })).Count -eq 0
  # --- pinyin
  $pk = ""; $tn = ""; $okPy = $true
  foreach ($t in $py.Split(' ')) {
    $sm = $reSyl.Match($t)
    if ($sm.Success) { $pk += $sm.Groups[1].Value.ToLower().Replace("u:", "v"); $tn += $sm.Groups[2].Value }
    elseif ($t -match '^[A-Za-z]+$') { $pk += $t.ToLower(); $tn += "5" }
    elseif ($t -match '^[,·]$') { }
    else { $okPy = $false; break }
  }
  if ($okPy -and $pk -and $len -le 8) {
    # "see 西安市": een verwijzing telt minder zwaar als het toch een gangbaar woord is (jieba kent het)
    $ps = - $w; if ($proper) { $ps += 2 }; if ($onlyRef) { $ps += $(if ($wf.ContainsKey($hz)) { 1 } else { 3 }) }
    if (-not $pyb.ContainsKey($pk)) { $pyb[$pk] = @{} }
    $ph = $pyb[$pk]
    if (-not $ph.ContainsKey($hz)) { $ph[$hz] = @($ps, @{}) } elseif ($ph[$hz][0] -gt $ps) { $ph[$hz][0] = $ps }
    $ph[$hz][1][$tn] = 1
  }
  # --- Engels
  if ($len -gt 6) { continue }
  $base = [Math]::Max(0, $len - 2) * 0.3 - $w
  if ($proper) { $base += 6 }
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
function R1([double]$x) { return [Math]::Round($x, 1).ToString([System.Globalization.CultureInfo]::InvariantCulture) }
function Write-Shards($tbl, [string]$dir, [scriptblock]$val) {
  $bk = @{}
  foreach ($key in $tbl.get_Keys()) {
    $c0 = $key[0]; $b = if ($c0 -ge 'a' -and $c0 -le 'z') { [string]$c0 } else { "_" }
    if (-not $bk.ContainsKey($b)) { $bk[$b] = New-Object System.Text.StringBuilder }
    $sb = $bk[$b]; if ($sb.Length) { [void]$sb.Append(",") }
    [void]$sb.Append('"' + (Esc $key) + '":' + (& $val $key))
  }
  New-Item -ItemType Directory -Force $dir | Out-Null
  $tot = 0
  foreach ($b in $bk.get_Keys()) { $t = "{" + $bk[$b].ToString() + "}"; [System.IO.File]::WriteAllText((Join-Path $dir "$b.json"), $t, $enc); $tot += $enc.GetByteCount($t) }
  return "files: $($bk.get_Count()); bytes: $tot"
}
$r1 = Write-Shards $best $Out { param($key)
  '[' + ((@($best[$key].GetEnumerator() | Sort-Object Value | Select-Object -First $Keep) | ForEach-Object { '["' + (Esc $_.Key) + '",' + (R1 $fr[$_.Key]) + ']' }) -join ",") + ']' }
"en keys: $($best.get_Count()); $r1"
if ($PyOut) {
  # per aantal lettergrepen apart de beste woorden houden (xian: 先 先, maar ook 西安 xi'an)
  $r2 = Write-Shards $pyb $PyOut { param($key)
    $groups = @($pyb[$key].GetEnumerator() | Group-Object { (@($_.Value[1].get_Keys())[0]).Length })
    $keep = foreach ($g in $groups) { $n = if ($g.Name -eq "1") { 24 } else { $Keep }; $g.Group | Sort-Object { $_.Value[0] } | Select-Object -First $n }
    $items = @($keep | Sort-Object { $_.Value[0] } | ForEach-Object { '["' + (Esc $_.Key) + '","' + ((@($_.Value[1].get_Keys()) | Sort-Object) -join "|") + '",' + (R1 $fr[$_.Key]) + ']' })
    '[' + ($items -join ",") + ']' }
  "py keys: $($pyb.get_Count()); $r2"
}

param([string]$Src, [string]$En, [string]$Out, [int]$Keep = 12)
# Nederlands -> Chinees voor het tabblad Opzoeken, via het Engels:
# Nederlands woord -> Engelse betekenissen (Wiktionary, via kaikki.org/wiktextract, CC BY-SA 4.0)
# -> Chinese woorden uit de Engelse index (tools/make_en.ps1, CC-CEDICT).
# Vervoegingen en meervouden (fietsen, fietsje) verwijzen naar hun basiswoord: "=fiets".
# Uitvoer: site/dict/nl/a.json .. z.json en _.json, vorm
#   {"fiets":["bicycle; motorbike",[["自行车",3.2],["单车",2.4]],"bicycle"],"fietsje":"=fiets"}
#   (Engelse betekenissen, Chinese woorden met hun frequentie, de Engelse woorden van de eerste betekenis)
# Betekenissen met de tags vulgar, slang, offensive of derogatory worden weggelaten.
# Gebruik: download https://kaikki.org/dictionary/Dutch/kaikki.org-dictionary-Dutch.jsonl en draai
#   powershell -File tools/make_nl.ps1 -Src kaikki.org-dictionary-Dutch.jsonl -En site/dict/en -Out site/dict/nl
Add-Type -AssemblyName System.Web.Extensions
$js = New-Object System.Web.Script.Serialization.JavaScriptSerializer; $js.MaxJsonLength = [int]::MaxValue; $js.RecursionLimit = 1000
$enc = New-Object System.Text.UTF8Encoding($false)
# Engelse index inlezen
$enIdx = @{}
foreach ($f in Get-ChildItem $En -Filter *.json) {
  $d = $js.DeserializeObject([System.IO.File]::ReadAllText($f.FullName, $enc))
  foreach ($k in $d.get_Keys()) { $enIdx[$k] = $d[$k] }
}
function Norm([string]$s) {   # zelfde als in make_en.ps1 en enNorm in index.html
  $s = $s.ToLower()
  $s = [regex]::Replace($s, '\([^)]*\)|\[[^\]]*\]', ' ')
  $s = [regex]::Replace($s, '\s+', ' ').Trim(" .,!?;:'`"".ToCharArray())
  $s = [regex]::Replace($s, '^(to|a|an|the) ', '')
  return $s.Trim()
}
$okPos = @{noun=1; verb=1; adj=1; adv=1; pron=1; num=1; intj=1; phrase=1; prep=1; conj=1; det=1; particle=1; article=1; postp=1; contraction=1; prep_phrase=1}
$badTag = [regex]'^(obsolete|archaic|dated|rare|dialectal|historical|Belgium-only|vulgar|slang|offensive|derogatory)$'
$reBad = [regex]'\([^)]*\b(vulgar|slang|offensive|derogatory)\b[^)]*\)'
# Engelse scheldwoorden in een verder gewone betekenis ("domestic cat, pussy") tellen niet mee (zelfde lijst als make_en.ps1)
$block = @{}; foreach ($x in "pussy cunt twat dick cock prick fuck fucking fucker motherfucker shit bullshit bitch whore slut asshole arsehole bastard wanker tits".Split(' ')) { $block[$x] = 1 }
# betekenis in delen: eerst de haakjes weg, dan splitsen op , en ; ("apple (Malus domestica, fruit or tree)" -> "apple")
function Parts([string]$g) { return @(([regex]::Replace($g, '\([^)]*\)|\[[^\]]*\]', ' ') -split '[,;]') | ForEach-Object { Norm $_ } | Where-Object { $_ -and -not $block.ContainsKey($_) }) }
$gl = @{}    # woord -> List[string] Engelse betekenissen
$form = @{}  # vorm -> basiswoord
$n = 0
foreach ($line in [System.IO.File]::ReadLines($Src, $enc)) {
  $n++
  $o = $null; try { $o = $js.DeserializeObject($line) } catch { continue }
  $w = [string]$o["word"]; $pos = [string]$o["pos"]
  if (-not $w -or -not $okPos.ContainsKey($pos)) { continue }
  $key = $w.ToLower()
  if ($o.ContainsKey("senses")) {
    foreach ($s in $o["senses"]) {
      if ($s.ContainsKey("form_of")) { foreach ($fo in $s["form_of"]) { $b = ([string]$fo["word"]).ToLower(); if ($b -and $b -ne $key -and -not $form.ContainsKey($key)) { $form[$key] = $b } }; continue }
      if ($s.ContainsKey("tags") -and (@($s["tags"]) | Where-Object { $badTag.IsMatch([string]$_) -or $_ -eq "form-of" -or $_ -eq "alt-of" })) { continue }
      if (-not $s.ContainsKey("glosses")) { continue }
      if ($s.ContainsKey("raw_glosses") -and $reBad.IsMatch([string](@($s["raw_glosses"])[-1]))) { continue }
      $g = [string](@($s["glosses"])[-1]); if (-not $g -or $g.Length -gt 160) { continue }
      if (-not $gl.ContainsKey($key)) { $gl[$key] = New-Object System.Collections.Generic.List[string] }
      if ($gl[$key].Count -lt 4 -and -not $gl[$key].Contains($g)) { $gl[$key].Add($g) }
    }
  }
  if ($o.ContainsKey("forms")) {
    foreach ($fm in $o["forms"]) {
      $f = ([string]$fm["form"]).ToLower()
      if (-not $f -or $f -eq $key -or $f -notmatch "^[\p{L}' -]+$" -or $f.Length -gt 30) { continue }
      $tags = if ($fm.ContainsKey("tags")) { @($fm["tags"]) -join " " } else { "" }
      if ($tags -match "table-tags|inflection-template|class|romanization") { continue }
      if (-not $form.ContainsKey($f)) { $form[$f] = $key }
    }
  }
}
function Esc([string]$s) { return $s.Replace('\', '\\').Replace('"', '\"') }
$buckets = @{}; $cnt = 0; $hit = 0
function Put([string]$k, [string]$v) {
  $c0 = $k[0]; $b = if ($c0 -ge 'a' -and $c0 -le 'z') { [string]$c0 } else { "_" }
  if (-not $script:buckets.ContainsKey($b)) { $script:buckets[$b] = New-Object System.Text.StringBuilder }
  $sb = $script:buckets[$b]; if ($sb.Length) { [void]$sb.Append(",") }
  [void]$sb.Append('"' + (Esc $k) + '":' + $v)
}
foreach ($k in $gl.get_Keys()) {
  $glosses = $gl[$k]
  # score per Chinees woord: eerste betekenis telt het zwaarst (sense*3), dan het eerste Engelse woord
  # binnen die betekenis (*0.5), dan de plaats in de Engelse index. Zo komt "hot, sexy" (lekker) niet voor "tasty".
  $sc = @{}; $fq = @{}
  for ($s = 0; $s -lt $glosses.Count; $s++) {
    $pi = 0
    foreach ($e in (Parts $glosses[$s])) {
      # "domestic cat" -> ook "cat" (iets lager), zodat kat ook gewoon 猫 geeft
      $ws = $e.Split(' '); $tries = @(, @($e, 0)); if ($ws.Count -eq 2 -and $ws[1].Length -ge 3) { $tries += , @($ws[1], 1.5) }
      $used = $false
      foreach ($tr in $tries) { $q = $tr[0]; if (-not $enIdx.ContainsKey($q)) { continue }; $used = $true
        $l = @($enIdx[$q]); for ($i = 0; $i -lt $l.Count; $i++) { $v = $s * 3 + $pi * 0.5 + $i + $tr[1]; $h = [string]$l[$i][0]; $fq[$h] = [double]$l[$i][1]; if (-not $sc.ContainsKey($h) -or $sc[$h] -gt $v) { $sc[$h] = $v } } }
      if ($used) { $pi++ } }
  }
  $hz = @($sc.GetEnumerator() | Sort-Object Value | Select-Object -First $Keep | ForEach-Object { $_.Key })
  $cnt++; if ($hz.Count) { $hit++ }
  $gtxt = ($glosses | Select-Object -First 3 | ForEach-Object { (@($_ -split ',\s*' | Where-Object { -not $block.ContainsKey($_.Trim().ToLower()) })) -join ", " } | ForEach-Object { if ($_.Length -gt 60) { $_.Substring(0, 57) + "..." } else { $_ } }) -join "; "
  $first = (Parts $glosses[0]) -join '|'
  $inv = [System.Globalization.CultureInfo]::InvariantCulture
  Put $k ('["' + (Esc $gtxt) + '",[' + (($hz | ForEach-Object { '["' + (Esc $_) + '",' + $fq[$_].ToString($inv) + ']' }) -join ",") + '],"' + (Esc $first) + '"]')
}
foreach ($f in $form.get_Keys()) { if (-not $gl.ContainsKey($f) -and $gl.ContainsKey($form[$f])) { Put $f ('"=' + (Esc $form[$f]) + '"') } }
New-Item -ItemType Directory -Force $Out | Out-Null
$total = 0
foreach ($b in $buckets.get_Keys()) { $t = "{" + $buckets[$b].ToString() + "}"; [System.IO.File]::WriteAllText((Join-Path $Out "$b.json"), $t, $enc); $total += $enc.GetByteCount($t) }
"lines: $n; words: $cnt; with Chinese: $hit; forms: $($form.get_Count()); bytes: $total"

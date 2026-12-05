"""Maakt voor elke kaart twee mp3's in site/audio/: normaal (X.mp3) en langzaam (X-slow.mp3).
Gebruikt edge-tts (pip install edge-tts). Bestaande bestanden worden overgeslagen, tenzij
de tekst, snelheid of stem veranderd is: dat staat in site/audio/made.json.
Bestanden die niet meer in speak.json staan worden verwijderd.
Andere stem proberen? Zet VOICE, bv. zh-CN-YunxiNeural (man) of zh-CN-XiaoxiaoNeural (vrouw).

De dienst van Microsoft weigert soms verbindingen als er veel tegelijk komen. Daarom:
weinig tegelijk (CONC, standaard 3), na een fout steeds langer wachten, en op het einde
nog een rustige ronde (een voor een) voor wat mislukte. Wat dan nog mislukt, probeert de
volgende publicatie opnieuw; de pagina gebruikt intussen de stem van het toestel.
Na BUDGET_MIN minuten (standaard 20) begint het script niet meer aan nieuwe opnames, zodat een
publicatie nooit urenlang blijft hangen; de rest komt bij de volgende publicatie."""
import asyncio, json, os, random, sys, time
import edge_tts

VOICE = os.environ.get("VOICE", "zh-CN-XiaoxiaoNeural")
RATES = {"": os.environ.get("RATE", "-10%"), "-slow": os.environ.get("SLOW_RATE", "-45%")}
CONC = int(os.environ.get("CONC", "3"))
DEADLINE = time.monotonic() + float(os.environ.get("BUDGET_MIN", "20")) * 60
late = lambda: time.monotonic() > DEADLINE
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "audio")
END = "。！？!?，,"

async def one(text, rate, path, tries=5):
    for attempt in range(tries):
        if attempt and late():
            break
        try:
            await edge_tts.Communicate(text, VOICE, rate=rate, connect_timeout=30, receive_timeout=60).save(path)
            if os.path.getsize(path) > 0:
                return True
        except Exception as e:
            print("opnieuw:", os.path.basename(path), type(e).__name__, str(e)[:80], file=sys.stderr)
        # 3, 6, 12, 24 s (+ wat toeval, zodat niet alles tegelijk opnieuw probeert)
        if attempt < tries - 1:
            await asyncio.sleep(3 * 2 ** attempt + random.uniform(0, 2))
    try:
        os.remove(path)   # geen half bestand laten staan
    except OSError:
        pass
    return False

async def main():
    os.makedirs(OUT, exist_ok=True)
    items = json.load(open(os.path.join(ROOT, "tools", "speak.json"), encoding="utf-8"))
    # Jiaojiao's Restaurant: elke bestelling als r-<id>.mp3 (en -slow), uit site/data/restaurant.json
    rest = os.path.join(ROOT, "site", "data", "restaurant.json")
    if os.path.exists(rest):
        orders = json.load(open(rest, encoding="utf-8"))["orders"]
        items += [{"file": f"r-{o['id']}.mp3", "text": o["hz"]} for o in orders]
    log_path = os.path.join(OUT, "made.json")
    try:
        with open(log_path, encoding="utf-8") as fh:
            log = json.load(fh)
    except (OSError, ValueError):
        log = {}
    sem = asyncio.Semaphore(CONC)
    made = 0
    failed = []
    skipped = 0
    done = 0
    def prep(it, suffix, rate):
        name = it["file"].replace(".mp3", suffix + ".mp3")
        # een punt erachter laat de stem de toon volledig uitspreken
        # "say" (optioneel) wordt uitgesproken i.p.v. "text": voor losse tekens die de stem
        # anders met de verkeerde toon leest, bv. 什 -> 神 (shén) en 兴 -> 幸 (xìng)
        text = it.get("say") or it["text"]
        text = text if text[-1] in END else text + "。"
        return name, os.path.join(OUT, name), text, f"{VOICE}|{rate}|{text}"
    def ready(it, suffix, rate):
        name, path, text, sig = prep(it, suffix, rate)
        return os.path.exists(path) and os.path.getsize(path) > 0 and log.get(name) == sig
    async def job(it, suffix, rate):
        nonlocal made, skipped, done
        name, path, text, sig = prep(it, suffix, rate)
        if ready(it, suffix, rate):
            return
        async with sem:
            if late():
                skipped += 1
                return
            ok = await one(text, rate, path)
            await asyncio.sleep(0.2)   # rustig aan voor de dienst
        done += 1
        if done % 25 == 0 or done == todo:
            print(f"  {done}/{todo} gemaakt", flush=True)
        if ok:
            log[name] = sig
            made += 1
        else:
            log.pop(name, None)
            failed.append((it, suffix, rate))
    # "slow": false = alleen normale snelheid (de klankentabel en de getallen; de pagina vertraagt die zelf)
    jobs = [(it, sfx, r) for it in items for sfx, r in RATES.items() if sfx == "" or it.get("slow", True)]
    todo = sum(1 for j in jobs if not ready(*j))
    print(f"{len(jobs)} opnames in de lijst, {todo} te maken", flush=True)
    await asyncio.gather(*(job(*j) for j in jobs))
    # laatste ronde: een voor een, na een pauze
    if failed and not late():
        print(f"{len(failed)} mislukt, na een pauze nog eens een voor een", file=sys.stderr)
        await asyncio.sleep(30)
        still = []
        for it, sfx, r in failed:
            name, path, text, sig = prep(it, sfx, r)
            if late():
                still.append(name)
                continue
            if await one(text, r, path, tries=4):
                log[name] = sig
                made += 1
            else:
                still.append(name)
            await asyncio.sleep(1)
        for name in still:
            print("MISLUKT (volgende publicatie probeert opnieuw):", name, file=sys.stderr)
    if skipped:
        print(f"Tijd op: {skipped} opnames niet begonnen, de volgende publicatie maakt ze", flush=True)
    # opnames die niet meer gebruikt worden opruimen
    keep = {it["file"].replace(".mp3", sfx + ".mp3") for it, sfx, _ in jobs}
    gone = 0
    for f in os.listdir(OUT):
        if f.endswith(".mp3") and f not in keep:
            os.remove(os.path.join(OUT, f))
            gone += 1
    log = {k: v for k, v in log.items() if k in keep}
    with open(log_path, "w", encoding="utf-8") as fh:
        json.dump(log, fh, ensure_ascii=False, indent=0, sort_keys=True)
    missing = len(jobs) - len(log)
    print(f"{made} nieuwe audiobestanden ({VOICE}), {gone} verwijderd, {len(jobs)} in totaal, {missing} ontbreken nog")
    # voor de workflow: alleen een nieuwe cache bewaren als er iets veranderd is
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a", encoding="utf-8") as fh:
            fh.write(f"changed={'true' if made or gone else 'false'}\n")

asyncio.run(main())

"""Maakt voor elke kaart twee mp3's in site/audio/: normaal (X.mp3) en langzaam (X-slow.mp3).
Gebruikt edge-tts (pip install edge-tts). Bestaande bestanden worden overgeslagen.
Andere stem proberen? Zet VOICE, bv. zh-CN-YunxiNeural (man) of zh-CN-XiaoxiaoNeural (vrouw)."""
import asyncio, json, os, sys
import edge_tts

VOICE = os.environ.get("VOICE", "zh-CN-XiaoxiaoNeural")
RATES = {"": os.environ.get("RATE", "-10%"), "-slow": os.environ.get("SLOW_RATE", "-45%")}
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "audio")
END = "。！？!?，,"

async def one(text, rate, path):
    for attempt in range(4):
        try:
            await edge_tts.Communicate(text, VOICE, rate=rate).save(path)
            if os.path.getsize(path) > 0:
                return True
        except Exception as e:
            print("opnieuw:", os.path.basename(path), e, file=sys.stderr)
        await asyncio.sleep(2 + attempt * 2)
    print("MISLUKT:", os.path.basename(path), file=sys.stderr)
    return False

async def main():
    os.makedirs(OUT, exist_ok=True)
    items = json.load(open(os.path.join(ROOT, "tools", "speak.json"), encoding="utf-8"))
    sem = asyncio.Semaphore(6)
    made = 0
    async def job(it, suffix, rate):
        nonlocal made
        path = os.path.join(OUT, it["file"].replace(".mp3", suffix + ".mp3"))
        if os.path.exists(path) and os.path.getsize(path) > 0:
            return
        # een punt erachter laat de stem de toon volledig uitspreken
        # "say" (optioneel) wordt uitgesproken i.p.v. "text": voor losse tekens die de stem
        # anders met de verkeerde toon leest, bv. 什 -> 神 (shén) en 兴 -> 幸 (xìng)
        text = it.get("say") or it["text"]
        text = text if text[-1] in END else text + "。"
        async with sem:
            if await one(text, rate, path):
                made += 1
    # "slow": false = alleen normale snelheid (de klankentabel; de pagina vertraagt die zelf)
    jobs = [(it, sfx, r) for it in items for sfx, r in RATES.items() if sfx == "" or it.get("slow", True)]
    await asyncio.gather(*(job(*j) for j in jobs))
    print(f"{made} nieuwe audiobestanden ({VOICE}), {len(jobs)} in totaal")

asyncio.run(main())

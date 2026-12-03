"""Maakt voor elke kaart een mp3 in site/audio/ met een Chinese (Mandarijn) stem.
Gebruikt edge-tts (pip install edge-tts). Bestaande bestanden worden overgeslagen."""
import asyncio, json, os, sys
import edge_tts

VOICE = os.environ.get("VOICE", "zh-CN-XiaoxiaoNeural")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "site", "audio")

async def main():
    os.makedirs(OUT, exist_ok=True)
    items = json.load(open(os.path.join(ROOT, "tools", "speak.json"), encoding="utf-8"))
    made = 0
    for it in items:
        path = os.path.join(OUT, it["file"])
        if os.path.exists(path) and os.path.getsize(path) > 0:
            continue
        for attempt in range(3):
            try:
                await edge_tts.Communicate(it["text"], VOICE).save(path)
                made += 1
                break
            except Exception as e:
                print("opnieuw:", it["file"], e, file=sys.stderr)
                await asyncio.sleep(2)
        else:
            print("MISLUKT:", it["file"], file=sys.stderr)
    print(f"{made} nieuwe audiobestanden, {len(items)} in totaal")

asyncio.run(main())

# Hanzi flashcards

48 tekens en 215 woorden (CHIN1), met trekvolgorde en uitspraak.

## Online zetten op GitHub Pages

1. Maak op github.com een nieuwe **public** repository, bijvoorbeeld `hanzi`.
2. Klik op **uploading an existing file** en sleep de inhoud van deze map erin
   (de mappen `site`, `tools`, `.github` en dit bestand). Klik **Commit changes**.
   Zie je de map `.github` niet? Zet verborgen bestanden aan, of maak het bestand
   `.github/workflows/pages.yml` aan via **Add file > Create new file** en plak de inhoud.
3. Ga naar **Settings > Pages** en kies bij *Source*: **GitHub Actions**.
4. Ga naar **Actions**, open "Publiceer flashcards" en klik **Run workflow**.
   Na een paar minuten staat de site op `https://<jouw-naam>.github.io/hanzi/`.

Bij elke publicatie maakt GitHub zelf een mp3 per kaart (Chinese stem van
Microsoft Edge, via `edge-tts`). Daardoor werkt het geluid op elke pc en gsm,
ook als daar geen Chinese stem geïnstalleerd is. Lukt een bestand niet, dan
gebruikt de pagina de stem van je toestel.

## Nieuwe lessen

Krijg je nieuwe tekens of woorden? Stuur de slides of de lijst door, dan werk ik
de zip bij. Jij hoeft daarna alleen de mappen `site` en `tools` opnieuw te uploaden
(via **Add file > Upload files**, bestaande bestanden overschrijven). De rest
blijft staan; GitHub publiceert vanzelf opnieuw en maakt de nieuwe audio.

## Lokaal openen

Dubbelklikken op `site/index.html` werkt niet helemaal (de browser blokkeert
`strokes.json`). Start in de map `site` een kleine server:
`python -m http.server` en open `http://localhost:8000`.

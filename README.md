# Vinyl birthday sites

One static site with one album per friend, matching the vinyl gatefold covers.

- `/nabih`: Nabih, GRP-002
- `/mohab`: Mohab, GRP-001
- `/demo`: generic showcase album, GRP-000. No friends' photos, names, letters or signatures. Photo credits are at `/credits.html`.

Swipe across a table of polaroids, read the letter, pick up the sleeve, and play the record on the turntable.
Built with three.js (loaded from jsDelivr). There is no build step.

## Structure

- `index.html` is the page. `js/` holds the app (`app.js`, `world.js`, `objects.js`, `audio.js`, `core.js`).
- `config/<name>.json` holds everything per album: name, colors, letter text, cover images, photos with their face boxes, and the song.
- `assets/<name>/` holds the cover, the polaroid photos (`p/`) and the face-safe crops (`f/`). `assets/sig/` holds signatures and `assets/ui/` holds paper and tape.
- `audio/` holds the songs (see `audio/README.md`).

Rule: nothing may ever cover a face. The face boxes in the config are used to lay out the photo pile, and to fade any photo that a moving object or the UI would cover.

## Run locally

```
npx serve .
```

Then open http://localhost:3000/nabih. `?who=mohab` also works.

## Deploy

Import this repo into Vercel as a static project, with no framework and no build command. `vercel.json` maps `/nabih`, `/mohab` and `/demo` to the page. The bare `/` shows Nabih.

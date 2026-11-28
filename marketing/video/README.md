# ValueDesk launch and feature videos

Code-driven video ([Remotion](https://www.remotion.dev)) cut from real captures of the running app. Every number and
screen in a clip is the app's own; nothing is drawn or mocked up.

```bash
# dependencies, once (251 MB on disk, kept out of the repo and out of OneDrive)
mkdir -p ~/vd-video-deps && cp marketing/video/package.json ~/vd-video-deps/ && (cd ~/vd-video-deps && npm install --no-audit --no-fund --maxsockets 1)
cmd //c mklink /J "marketing\\video\\node_modules" "%USERPROFILE%\\vd-video-deps\\node_modules"

# real footage: the dev web and API running (.claude/launch.json valuescan-web, valuescan-server)
node marketing/video/capture/record.mjs heatmap

# a clip and a graphic, into marketing/video/out/
cd marketing/video
npx remotion render src/index.ts heatmap-clip out/heatmap-clip.mp4 --browser-executable "C:/Program Files/Google/Chrome/Application/chrome.exe"
npx remotion still src/index.ts heatmap-card out/heatmap-card.png --browser-executable "C:/Program Files/Google/Chrome/Application/chrome.exe"
```

Finished films and pictures go to `desk/` at the top of this checkout, ignored by git: `desk/marketing/videos`,
`desk/marketing/graphics`, screenshots under `desk/product`. `node marketing/video/capture/gallery.mjs` writes
`desk/index.html` (open it by double-click), with filters for marketing or product, kind, theme and device.

`npx remotion studio src/index.ts` opens the timeline for tuning. `public/footage`, `public/stills` and `out` are
gitignored: re-capture them. A new feature clip is a new shot in `capture/record.mjs` and a new `<FeatureClip>` entry in
`src/Root.tsx`: title, line, footage, and the camera moves.

Remotion's license: free for individuals and companies of up to 3 people; $25 per seat per month for 4 or more.

## Changing the film

`src/launch/timeline.ts` is the film: one entry per scene, the order in one list. Edit it, then run
`node marketing/video/capture/assemble.mjs`. Only changed scenes render, and the film is stitched without re-encoding.

| To | Do |
|---|---|
| Change wording or timing | Edit that scene's `captions`, `seconds`, `from` or camera `at` |
| Remove or move a scene | Edit `FILM.order` |
| Show new UI | From apps/web: `npx tsx ../../marketing/video/capture/demo.mts d-heat`, then `capture/frames.mjs d-heat` and `capture/shots.mjs` |
| Add a feature | A new take in `capture/demo.mts`, a new entry in the timeline |
| Change the song | Put the file in `~/vd-video-deps/public/audio`, set `FILM.song` |
| See one scene | `assemble.mjs heatmap`, into `desk/marketing/videos/clips` |
| See what would render | `assemble.mjs --list` |

Demo takes run on the local dev web with a throwaway wallet and the e2e fake SoDEX account. Balances and positions are
demo data; market data is read from the live site by GET. Nothing is written to production.

## The first three cuts (superseded)

Three cuts of one film, each on its own beat grid: `signal` (dark, fast), `glass` (white, told in words), `flip` (both).
The brand is in [`../BRAND.md`](../BRAND.md), its values in `src/launch/brand.ts`.

```bash
# real takes of the live site: read-only, no wallet, 60 fps (slow capture where a page paints slowly)
node marketing/video/capture/tape.mjs
node marketing/video/capture/launch.mjs trade algo heatmap liqmap news custom hero copy setup bots
node marketing/video/capture/frames.mjs
node marketing/video/capture/shots.mjs

# the music: computed by audio/synth.mjs on the film's own grid (src/launch/cues.json), nothing to license
node marketing/video/audio/synth.mjs

# look at frames, then render into desk/
node marketing/video/capture/preview.mjs launch-glass out.jpg every:120
node marketing/video/capture/render.mjs signal glass flip
node marketing/video/capture/graphics.mjs
node marketing/video/capture/gallery.mjs
```

`bots` films the beta build on `localhost:5181` (launch.json `valuescan-beta-web`); the film only ever shows it heavily
blurred. Rules for every product shot: frame a whole window or a whole panel, inside the frame; numbers as the live site
showed them; never a mock-up. Takes and frames stay in `~/vd-video-deps/takes`, outside the repo and OneDrive.

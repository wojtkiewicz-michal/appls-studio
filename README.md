# APPLS Studio

One installable app (PC and iPad) for all creative tools, in the approved "Register on tone" style, light by default with a dark switch.

Live: https://wojtkiewicz-michal.github.io/appls-studio/

| Folder | What |
|---|---|
| `shell/` | Studio itself: home, Inbox, search (⌘K or /), one sync for everything, settings |
| `apps/generative/` | Generative module (copied from appls-generative, now themed and linked back to Studio) |
| `apps/image/` | Image module (copied from appls-image) |
| `shared/` | Fonts (Inter Tight, IBM Plex Mono, SIL OFL) and the light/dark theme used by every part |

Build: `npm install`, then `npm run build` (shell into `dist/`, modules into `dist/generative/` and `dist/image/`). Every push to `main` deploys through GitHub Actions.

## Data
- Projects stay in the browser's storage on each device, as before, and sync on request to the private `appls-projects` repo (same layout as before).
- Inbox items sync to `appls-projects/inbox/` (one `.json` per item, `.jpg` for photos).
- Image projects do not sync yet.

## Releases
1. Shell and home, Generative and Image inside, ⌘K, Inbox, sync and device status. (this one)
2. Sketchbook (Apple Pencil, vector strokes into Generative), shared Library.
3. Board, Editions, Plot log, Publish to the website and Instagram.

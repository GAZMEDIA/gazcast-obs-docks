# GAZ LED Studio

A Windows app for a three-zone LED wall that works without OBS. It keeps everything
GAZ LED Display for OBS does: themes, edge colours, borders, the 50 animated templates,
lyrics, one-click layouts and LED scenes. It adds layers, a span background,
GazPresenter control and its own full screen output.

## What it does

- **Three zones** (left, centre, right). Each zone can show a logo, a title, lyrics, an animated template, a video, a picture, the camera, or the span background.
- **Span background:** one motion background (a template, video or picture) across the whole wall. It shows in the gaps and through every zone set to "Span background".
- **Layers**, from bottom to top: Background, Camera, Content, Cover and Announcements. Each layer can be turned on or off and has its own opacity, with a soft fade.
  - *Camera:* any webcam, HDMI capture card or virtual camera (for example NDI Virtual Input). It shows in camera zones or across the whole wall.
  - *Cover:* the frames, edges and captions, plus an optional overlay picture with see-through parts.
  - *Announcements:* a scrolling ticker or a one-line-at-a-time banner.
- **Layer presets** for each part of a service: Walk-in, Worship, Worship + camera, Sermon, Scripture, Announcements, Span background and Blackout. You can also save your own. Number keys 1–9 pick a preset.
- **GazPresenter:** the app finds GazPresenter on this PC or the network by itself and shows its live words in the lyric zones. It can also control GazPresenter:
  - Prev, Next, Blank, Clear, or jump to any line
  - browse GazPresenter's songs and hymns, and show a song from any line
  - put a Bible verse on screen
- **Output:** the wall goes full screen on the screen you choose. You can fit it, stretch it, or place it pixel for pixel at X/Y for LED processors. It ignores Windows display scaling, keeps the screen awake, and closes by itself if that screen is unplugged.
- Settings are saved in `%APPDATA%\GAZ LED Studio\settings.json`. Settings exported from GAZ LED Display for OBS import as they are: OBS-source zones become camera zones.

## GazPresenter

Turn on **Settings → Web outputs** in GazPresenter. GAZ LED Studio uses:

| What | Where |
| --- | --- |
| Find it | UDP 5511 announcements, then `GET :5507/hello` (or 5509) on this PC, on the PC used last, and on the local network |
| Live words | `GET :5507/led/events` |
| Prev, Next, Blank, Clear, go to a line | `POST :5507/led/action` (the 6-digit LED code is asked for if GazPresenter requires it) |
| Songs, show a song, Bible | `POST :5507/dock/api`. This works with no key on the same PC. From another PC, the app gets the panel key the way the GazPresenter OBS plugin does (UDP 5508), so "Let the OBS panel change songs" must be on in GazPresenter. This needs GazPresenter's Normal plan or higher. |

## Develop

```
cd gaz-led-studio
npm install
npm start            # run the app
npm test             # GazPresenter link (against a mock GazPresenter) and settings tests
npm run mock-gaz     # a stand-in GazPresenter on port 5507, to try the app without it
npm run dist         # Windows installer (on Windows) -> dist/GAZ-LED-Studio-Setup-<version>.exe
```

GitHub Actions (`.github/workflows/gaz-led-studio.yml`) builds `GAZ-LED-Studio-Setup.exe` on Windows and saves it as a release.

### Files

- `src/main.js`: the app, its windows, the LED output, settings and messages
- `src/preload.js`: the bridge the pages use (`window.gazApp`)
- `src/gazpresenter.js`: finding, following and controlling GazPresenter
- `src/renderer/control.html`: the app window
- `src/renderer/wall.html`: the LED wall, used for both the output and the preview
- `src/renderer/shared.js`: settings, zone layout, layers, presets and lyrics
- `src/renderer/backgrounds.js`: the 50 animated templates (the same file as the OBS plugin's)

## Next phases

1. Phone remote: run lyrics, layers and presets from a phone on the same Wi-Fi
2. Several outputs: slice the wall across outputs, with crop and edge blending
3. Projection mapping: corner pin, then mesh warp
4. NDI in and out, screen capture, and the template editor

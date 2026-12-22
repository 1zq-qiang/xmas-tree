<div align="center">

# 🎄 Gesture Christmas Tree · Stardust Edition

**A 3D Christmas tree you can hang photos on — light it up with a wave of your hand, pinch to pull a photo right in front of you.**

[**▶ Live Demo**](https://linxie654-netizen.github.io/xmas-tree/) · [中文](README.md)

[![Live Demo](https://img.shields.io/badge/demo-live-d4af37?style=flat-square)](https://linxie654-netizen.github.io/xmas-tree/)
[![Three.js](https://img.shields.io/badge/three.js-r160-000000?style=flat-square&logo=three.js&logoColor=white)](https://threejs.org/)
[![MediaPipe](https://img.shields.io/badge/MediaPipe-hand%20tracking-00897b?style=flat-square)](https://developers.google.com/mediapipe)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

<img src="assets/og-image.png" alt="Gesture Christmas Tree · Stardust Edition" width="820">

</div>

---

A pure front-end 3D Christmas tree built with Three.js + MediaPipe. Open the page, hit **开始 (Start)**, and your webcam starts reading your hands: close a fist to gather the stardust into a tree, open your palm to scatter it across the whole screen, pinch with your left hand to pull the next hanging photo up close (with one of 7 festive frames) — the faster you pinch, the faster it spins. No camera? No problem: mouse, touch, buttons and keyboard shortcuts all still work.

## ✨ What's inside

* **Stardust tree** — foliage dust, an 11-turn golden spiral light band, colourful ornaments, inner glow and gold motes all animate on the GPU; a glowing, pulsing five-pointed star on top; gift boxes, candy canes, a snowman and a ground glow underneath.
* **Four particle shapes** — Tree / Stardust Cloud / Wreath / Heart. Switch from the bottom dock or by showing 2 / 3 / 4 fingers with your right hand; transitions are smooth particle morphs.
* **Gesture control** — fist gathers the tree, open palm scatters it, left-hand pinch opens a photo; moving your hand left/right and up/down swings the view; rotating in scatter mode cycles the whole starfield's colours.
* **Pinch speed → spin speed** — not an on/off switch: the angular velocity is driven by how fast the thumb–index distance changes, with inertia decay after you let go.
* **Photo bubbles** — upload photos (whole folders supported, HEIC auto-converted to JPG, duplicates removed by base name); each photo rides inside a golden sphere orbiting the tree. Pinch cycles through them in order and frames the focused photo: None / Classic Gold / New Year Red / Snow White / Pine Green / Ice Blue / Sakura Pink.
* **Christmas music** — drop mp3s into `audio/` and they play; if they're missing, three carols are synthesised live with WebAudio so it still works offline.
* **Custom title** — text, size, letter spacing, colour and vertical offset, Chinese or English, saved locally.
* **Six tree themes** — Classic Green / Snow White / Christmas Red / Champagne Gold / Ice Blue / Sakura Pink, applied instantly.
* **Scene fullscreen** — press `G` to fill the screen with the tree; press `H` to hide every UI element for a clean wallpaper.
* **One-click export** — hit 💾 to save a titled, watermarked PNG.
* **Sky** — three parallax star layers, floating motes and a meteor shower, brighter and denser in scatter mode.
* **Adaptive performance** — picks a high / medium / low tier from your device, steps down when the frame rate drops and steps back up when it recovers.

<img src="assets/screenshot-tree.jpg" alt="Tree shape with control panel" width="820">

<img src="assets/screenshot-cloud.jpg" alt="Stardust cloud shape" width="410"> <img src="assets/screenshot-heart.jpg" alt="Heart shape" width="410">

## 🎮 Controls

### 🖐️ Gestures (camera permission required)

| Gesture | Effect |
| --- | --- |
| **Right hand: closed fist ✊** | Gather the particles back into the tree |
| **Right hand: open palm 🖐️** | Scatter across the whole screen (colours cycle while spinning) |
| **Right hand: 2 fingers ✌️** | Stardust cloud |
| **Right hand: 3 fingers 🤟** | Wreath |
| **Right hand: 4 fingers 🖖** | Heart |
| **Left hand: pinch 🤏** | Zoom the next photo in; release to put it back |
| **Move hand left/right, up/down** | Swing the view / tilt it |

> Hands swapped? Toggle **左右互换** in the Camera section, or press `B` to see the hand skeleton overlay.
> Detection uses relative ratios, so it works near or far from the camera. Thresholds live in `gestures` inside `js/config.js`; press `D` to watch the live debug values.

### 🖱️ Mouse / touch / keyboard

| Input | Effect |
| --- | --- |
| Left-drag / one-finger drag | Orbit the view |
| Wheel / pinch zoom | Zoom |
| `T` / `S` | Tree / scatter |
| `C` | Cycle tree theme |
| `F` | Cycle photo frame |
| `G` | Scene fullscreen |
| `P` | Edit title |
| `V` | Show / hide webcam preview (hidden by default) |
| `B` | Show / hide hand skeleton |
| `M` / `N` | Music on/off / next track |
| `U` | Collapse / expand the control panel |
| `H` | Hide all UI |
| `D` | Gesture debug values |
| `Esc` | Exit fullscreen / close dialogs |

The webcam is optional: denying permission, having no camera, or failing to load the hand model never blocks the tree — you just lose gesture control.

## 🖼️ Use your own photos

**1. Upload in the page (recommended)**
In the Photos section: `📁 文件夹` picks a whole folder, `🖼 照片` picks multiple files. HEIC is converted to JPG locally; photos with the same base name are kept only once; up to 120 photos.

**2. Drop them in `images/`**
Put your photos in `images/`, then create `images/manifest.json`:

```json
["photo-01.jpg", "photo-02.jpg", "photo-03.png"]
```

Without a `manifest.json` no external sample photos are loaded — only what you upload yourself.

> `images/` is gitignored, so your personal photos won't be committed by accident.

## 🎵 Use your own music

Drop mp3s into `audio/` matching the names in `js/config.js` → `music.tracks` (defaults: `jingle-bells.mp3`, `silent-night.mp3`, `we-wish-you.mp3`). Any track that's missing falls back to the synthesised music-box version.

## 🚀 Run locally

⚠️ **Don't double-click `index.html`** — the project uses ES Modules and the camera needs a secure context (https / localhost), both of which break under `file://`.

```bash
git clone https://github.com/linxie654-netizen/xmas-tree.git
cd xmas-tree
python3 -m http.server 8000     # or: npx http-server .
```

Then open `http://localhost:8000`.

On Windows you can also double-click `启动.cmd` (serves on port 8123), or `局域网-给平板用.cmd` to open it on a tablet / phone on the same Wi-Fi (touch, upload and export work; gestures need https or an insecure-origin flag — see [使用说明.md](使用说明.md)).

### URL parameters

| Parameter | Effect |
| --- | --- |
| `?quality=high\|medium\|low` | Force a quality tier (auto-detected by default). |
| `?demo=1` | Demo mode: loops tree → scatter → photo automatically with all UI hidden, handy for recording or big screens. |

## ⚡ Performance

* All tree particles compute position, twinkle, shape morphing and hue rotation in the GPU vertex shader; JS only updates a few uniforms per frame.
* Quality tiers (high): foliage 14000 + spiral 8000 + ornaments 160 + glow 200 + dust 1200 + stars 3600 + meteors 90, `pixelRatio` up to 2; touch devices and low core counts step down automatically.
* `js/perf.js` samples the frame rate: below 45 fps it steps down, and it steps back up once the frame rate recovers.
* The 7.8 MB hand-tracking model is cached in CacheStorage, so the second visit doesn't download it again.

## 🛠️ Built with

Pure front-end, no framework and no bundler — dependencies come from a CDN via importmap:

* **[Three.js](https://threejs.org/) 0.160** — rendering, GPU particles, bloom post-processing
* **[MediaPipe Tasks Vision](https://developers.google.com/mediapipe) 0.10** — hand landmark tracking
* **Vanilla JS (ES Modules)** — everything else, hand-rolled

## 📁 Project structure

```
index.html            entry point + start screen + control panel + title editor
css/style.css         all styles
js/
  main.js             boot sequence + render loop + rotation / sway / colour cycle
  config.js           every tunable (colours, particle counts, gesture thresholds, quality tiers, themes…)
  particles-gpu.js    GPU particles: foliage / spiral / ornaments / motes / glow + 4 shapes
  tree.js             top star + gift boxes + candy canes + snowman + ground glow
  sky.js              three parallax star layers + floating motes + meteor shower
  photos.js           photo bubbles, dedupe, HEIC conversion, frame application
  frames.js           7 festive frames (drawn procedurally on canvas)
  gestures.js         MediaPipe hand tracking + state machine + pinch speed
  hand-overlay.js     hand skeleton overlay
  scene.js            renderer / camera / lights / bloom / orbit controls
  scene-fullscreen.js scene fullscreen
  title.js            custom title
  music.js            music playback / WebAudio synthesis
  perf.js             frame-rate sampling / auto upgrade & downgrade
  ui.js               buttons, dialogs, shortcuts, status line
  capture.js          save a titled PNG
  demo.js             ?demo=1 demo loop
  utils.js            damping helper and procedural textures
images/               drop your own photos here
audio/                drop your own mp3s here
vendor/               fonts + hand-tracking model
```

Most things worth tweaking live in `js/config.js`.

## 🙏 Credits

This project is a derivative of an MIT-licensed open-source Christmas tree project. On top of it, the particle system (GPU shaders, 4 shapes), gesture state machine (left/right hand split + pinch-speed spin), photo frames, music synthesis, custom title, scene fullscreen and adaptive performance were reworked. The original copyright notice is kept in [LICENSE](LICENSE).

## 📄 License

MIT — see [LICENSE](LICENSE).

---

<div align="center">

**Merry Christmas! 🎅**

</div>

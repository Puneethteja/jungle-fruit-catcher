# Jungle Fruit Catcher

A responsive, arcade-style jungle fruit-catching game built with **p5.js** and **PeerJS (WebRTC)**. Play solo survival, race an adaptive Bot AI, share one keyboard/phone screen with a friend, or play online across devices using a Room Code or invite link.

---

## Features

- **4 Ways to Play**
  - **🤖 Vs Bot**: Race against an AI opponent (**Easy**, **Normal**, or **Hard**) that chases high-value items and dodges bombs. First to **30 points** wins.
  - **🍓 Solo Survival**: Survive with **3 lives**, build combo streaks, and chase your personal **Best Score** (saved locally in `localStorage`).
  - **📱 Friend (Same Device)**: Two players on one PC or tablet (`A`/`D` vs `←`/`→`, or dual on-screen touch pads). First to **30 points** wins.
  - **🌐 Friend (Online Room)**: Create a 5-character **Room Code** or share a direct `?room=CODE` invite link to play with a friend at a distance over WebRTC (`PeerJS`). Includes a background Web Worker simulation ticker on the host and instant quit/exit detection.
- **Arcade Mechanics & Power-ups**
  - **Fruits**: Apple, Banana, Orange (`+1`), Melon (`+2`), Pineapple (`+3`), and **Golden Fruits** (`+5`).
  - **Combo Streaks**: Consecutive catches build **x2** (at 3+ streak) and **x3** (at 6+ streak) point multipliers.
  - **Hazards**: **Bombs** cost `1` life (`♥`) and `-2` points, reset your combo, and trigger screen shake.
  - **Power-ups**: **Magnet** (`M`), **2X Score** (`2X`), **Shield** (`S` — blocks 1 bomb), and **Speed Boost** (`⚡`).
  - **Progressive Levels**: Speed and bomb frequency scale from Level `1` up to Level `8`.
- **Mobile & Desktop Ready**
  - Responsive `1000:600` stage with full-screen mobile overlays and hold-responsive on-screen **◀ / ▶** touch controls.
  - Synthesized Web Audio arcade sound effects with a mute toggle (**🔊 / 🔇**) and pause support (`P` / `Esc`).

---

## Controls

| Mode | Player 1 | Player 2 |
| --- | --- | --- |
| **Vs Bot / Solo / Online Room** | `←` / `→`, `A` / `D`, or **◀ / ▶** touch buttons | AI / Remote Friend |
| **Same Device (2P)** | `A` / `D` or left **◀ / ▶** touch pad | `←` / `→` or right **◀ P2 / P2 ▶** touch pad |
| **Pause (Offline Modes)** | `P` or `Esc` (or **⏸** button) | — |

---

## Project Structure

```text
├── index.html            # Game stage, menu/modal overlays, and touch controls
├── style.css             # Responsive desktop & mobile (portrait/landscape) styles
├── sketch.js             # p5.js setup, asset preloading, draw loop & keyboard hooks
├── images/               # Jungle background, basket, and fruit sprites
├── js/
│   ├── Form.js           # Lobby UI, mode selection, invite-link join & touch bindings
│   ├── Game.js           # Core loop, physics, Bot AI, HUD, particles & host/guest sync
│   ├── Player.js         # Player state & score/combo/lives model
│   ├── RemotePeer.js     # PeerJS WebRTC room creation, joining, heartbeat & quit handling
│   ├── LocalDatabase.js  # localStorage + BroadcastChannel sync fallback
│   └── SoundFX.js        # Web Audio API synthesized arcade sound effects
└── libraries/            # p5.js, p5.dom, p5.sound, p5.play, and matter.js
```

---

## Run Locally

Because browsers block `loadImage(...)` over `file://`, serve the folder over HTTP:

```bash
npx serve .
```

Then open the printed URL (for example `http://localhost:3000`) in your browser.

---

## Deploy (Static Hosting)

This project is 100% static HTML, CSS, and JavaScript (no build step or backend server required), so you can deploy it for free in under a minute. Hosting over **HTTPS** also allows friends on separate phones or networks to join your **Online Room** invite links.

### Option 1: GitHub Pages (Recommended)
1. Open your repository on GitHub: `https://github.com/Puneethteja/jungle-fruit-catcher`
2. Go to **Settings** → **Pages**.
3. Under **Build and deployment** → **Source**, select **Deploy from a branch**.
4. Choose branch **`main`** and folder **`/ (root)`**, then click **Save**.
5. After ~1 minute, your game will be live at `https://puneethteja.github.io/jungle-fruit-catcher/`.

### Option 2: Netlify Drop / Vercel
- **Netlify**: Drag and drop the project folder onto [app.netlify.com/drop](https://app.netlify.com/drop), or connect your GitHub repository with no build command and publish directory `.`.
- **Vercel**: Import `Puneethteja/jungle-fruit-catcher` at [vercel.com/new](https://vercel.com/new) as a **Other / Static** project with no build command and output directory `.`.

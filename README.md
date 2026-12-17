# Interastra

[Play in a browser](https://interastra.online/play/) · [Explore 15 worlds](https://interastra.online/creator/#worlds) · [Open Creator](https://interastra.online/creator/) · [Submit a world](CONTRIBUTING.md)

![Meridian leaving the sunlit side of Earth](public/views/earth.jpg)

Interastra is an open-source, real-time space simulator. You fly Meridian, a civilian exploration ship. Set a course on the cockpit map and watch a planet come up over the windscreen. Switch to the exterior view to see the ship in orbit.

The homepage opens on the exterior of Meridian in Earth orbit or at your saved position. Click the exterior to board and click the windshield to switch back. Drag to move the camera. After boarding on desktop, the camera button beside **Menu** switches views even when you're looking away from the windshield. **Menu** gives you access to Flight, the Worlds navigation map, Experiences and Creator.

## First flight

1. Open the [Solar System](https://interastra.online/play/) and choose **Enter Cockpit**.
2. On a fresh start, tap **Earthrise** on the middle display or press **N** while the suggestion is visible. The cockpit map previews a pass 180 km above the Moon. Edit the plan or choose **Engage autopilot** to fly. To skip the suggestion, press **Esc** or wait 45 seconds.
3. Press **C** for the ship-relative view, **Enter** for the flight computer, **M** for sound and **?** for the pilot guide. The clock keeps running during flight planning.

## Exterior flight display

When you steer manually outside, the camera follows the ship's position and holds its angle against the stars. Try **Q/E** to roll against Earth's horizon. Drag to orbit the ship, scroll to zoom and press **R** to recenter. Autopilot keeps its guided camera moves.

Press **C** to switch views. Below **Menu**, the exterior display explains the current maneuver. Its bars show relative engine load. The speed and countdown update independently of the text. In orbit the display shows local orbital speed and altitude. **H** hides or restores the readout. Reduced motion shows the whole sentence immediately.

The twin engines glow faintly in orbit. A forward burn produces long blue-white plumes, while coasting leaves a short blue glow. Amber rings and forward-facing jets show braking or reverse thrust. Side jets fire for lateral adjustments.

## Keyboard flight

Press **Enter** to board and **C** to switch views. Hold **Space** to fly forward and release to brake in assisted flight. **↑/↓** raise and lower the nose, **←/→** turn, and **A/D** strafe. Tap for small corrections, hold for larger turns and release to hold your heading. For Saturn Run pitch, open **?**, press **P** and close the guide with **Esc**. This preference is saved with the flight.

Use **Shift** to boost, **−/+** to adjust thrust, **S** to reverse, **I/K** to rise or descend and **Q/E** to roll. **W** also flies forward. Press **F** to look around with the arrows, then **F** again to steer. Mouse drags move the camera. **V** switches to drift, where releasing thrust keeps momentum. **X** brakes in either mode.

## Fly through a wormhole

1. Press **N** for Navigation and **W** for Wormholes. Type **Calyx** or **black hole**, or press **↓** to browse. Press **Enter** to select. On touch, use **Menu → Worlds → Wormholes** and the magnifying glass.
2. Check the destination, altitude and optional pass. Use **Shift+Tab** to go back through the fields, **↑/↓** to adjust and **Tab** to return to **Open wormhole**. Press **Enter** to open. The opening follows your original orbit a short distance ahead. You can wait and look through it.
3. Hold **Space** or the touch **Thrust** button to fly. Release to brake. **R** points the ship at the opening. **C** changes views while you fly. **Esc** closes an unused opening. A miss leaves you in the same system.
4. Cross the rim to emerge in the chosen orbit. To come home, open **N → Wormholes → Solar System**, choose any available orbit and fly through the new opening. Use **Local** or **System** for ordinary flights within the current system.

Finish an active autopilot course first, or close the chart and press **Brake (X)** to take over and slow down. Opening a wormhole temporarily sets an assisted approach speed. You control the thrust. Normal transit takes about five seconds. Reduced motion uses a shorter dissolve.

For a close look at **Bennu**, press **N** and choose **Bennu** between the Moon and Mars. Standard orbit frames the asteroid at 780 m above its mean radius. Choose Low at 110 m to inspect boulders, or High at 1.2 km for a wider view. Automatic favors the sunlit ridge. Nightingale and Osprey follow specific sites as the asteroid turns. The map forecasts their lighting.

Manual thrust starts at up to 10 m/s near Bennu. With assistance and tracking active, hold **A/D** to move sideways around the asteroid, **I/K** to move up or down, and **Space/S** to move closer or back out. **X** brakes and **R** recenters. The altimeter uses the mean radius. Actual clearance varies over the terrain.

With the [timing service](verification/README.md) running, the flight computer shows **Server timing active** for Solar System trips that start in orbit. Once the server confirms the elapsed time, it shows **Travel time verified**. Keep flying if the service is unavailable. Manual flight, courses changed in transit and installed worlds remain local.

Use a recent desktop browser with WebGL 2 and hardware acceleration. Landscape touch controls are experimental. A cold Solar System visit loads approximately 26 MB. Automatic rendering targets 30 FPS. The web edition uses smaller textures, the original Meridian hull and synthesized audio. Optional speech depends on device support.

## Experiences

Open **Menu → Experiences** in the Solar System. Choose **Earthrise**, **Moon games**, **Saturn Run**, **Great Red Spot**, **Northern lights** or **Visiting Bennu**. **Open map** previews an editable route. Closing it keeps your current course. Only the cockpit map can engage autopilot.

The suggested Earthrise flight from Earth takes about two and a half minutes at the default speed. The ship holds its initial heading for seven seconds, climbs past Earth and follows the lunar horizon around the far side. Watch the middle of the windshield as Earth rises. The cockpit stays clear for another 20 seconds after orbital insertion. Slower speed settings extend the trip. In lunar orbit, **Choose game** offers Moon Rally and Moonshot. In Saturn orbit, **Play now** launches Saturn Run. At Bennu, **View Bennu** recenters your cockpit view.

## Games in orbit

Fly to the Moon or Saturn on the Solar System cockpit map. After arrival, a small play button appears in the cockpit and exterior views. **R** recenters the view and **H** hides or restores the button. Games open in a new tab, keeping your flight in orbit. A game checks this browser’s saved flight on entry and when the ship moves. Leaving orbit locks the game until you return.

### Moon games

In lunar orbit choose **Moon games**, then pick one of two experiences.

- **Moon Rally** is a single 5.23 km lap against three computer drivers. Steer with **A/D**, drift with **Shift** and tap **Space** once for a jet boost. Land before the double orange line. A missed landing or leaving the course costs three seconds.
- **Moonshot** is a solo long jump. Dodge rocks and craters, hold **Space** or **Boost** for extra power and beat your best distance.

See the [Moon Rally guide](moon-rally/README.md) for controls, handling and the separate local test build.

### Saturn Run

In Saturn orbit click or tap **Saturn Run** to fly through the rings. The ring fragments and lighting are illustrative.

Stay alive as long as you can. The ship starts at 84 m/s relative to the rings and gradually accelerates toward 218 m/s. You can keep climbing, diving or steering sideways as far as you like. Moving ice fills the space in every direction. Pick any gap. An amber reflection warns of an approaching collision on your current heading. A close pass eases the speed up by as much as 12%. Another skim extends the boost. Only an impact ends the run.

Your time in flight decides your personal best and which run becomes the daily ghost. The clock stops when you pause. The instruments also show forward speed and distance through the rings. The field changes at midnight UTC. Earlier distance records stay in separate browser storage.

- **Keyboard** — A/D or ←/→ steer. S or ↓ pulls up. W or ↑ dives. Space starts, pauses, resumes or retries. M toggles sound and F enters fullscreen when available.
- **Mouse and touch** — Drag in the direction you want to fly. Hold to keep steering and release to level out. Moving the mouse without clicking also steers. Rest at the screen edge to keep going. Both orientations work. Rotating a touch device pauses the run.
- **After impact** — Try again immediately or select **Replay**. Let playback finish to enable **Save clip** in browsers that support recording. The game keeps the last five seconds in memory. Your best time and the optional ghost of the day's longest run stay in this browser. The ghost stores up to 30 minutes of movement. The score has no time limit.

With a built copy, run `node tools/run/local.mjs --server-only`. Open [the local race](http://127.0.0.1:4631/saturn-run/) on this computer. To play on your phone, open [phone preview controls](http://127.0.0.1:4634/) on the computer and start the preview. Scan the QR code or use the displayed address on the same private Wi-Fi network. This serves only the race on a private IPv4 interface. Stop the preview when finished. The link expires after one hour without a request. Restart the preview to pick up a rebuild.

## Worlds and Creator

The 15 bundled systems are ready in the cockpit map. For another local `.interastra` file, open the pilot guide with **?** and choose **Worlds → Choose package**. Review the author, revision, warnings, credits and terms. Choose **Install world**, close the library and find it under **N → Wormholes**. For a first trip in Still Measure, try Coda in Standard orbit.

The main flight follows one ship between systems. An unentered opening closes on reload. Reloading before the middle of a crossing resumes the departure side. After handoff the save resumes at the destination. **Development preview** opens a separate tab with its own flight and no wormhole controls. Saves and installed packages live in this browser on this origin. Keep the exact package to resume a flight after removal or replacement. The recovery screen also offers a protected copy of the last Solar System departure if available.

[Download Creator](public/downloads/interastra-creator-v1.0.0-r2.zip) and compare its [SHA-256](public/downloads/creator-r2.sha256) before installing. With Node.js 24 available, extract the entire `interastra-creator` directory under `.agents/skills/` in a new project. Start a fresh Codex session there.

> Use $interastra-creator to make a quiet ocean planet with white islands and a nearby moon I can visit.

Keep the editable project. Share the resulting file with credits or [request a gallery review](CONTRIBUTING.md). The [downloads directory](public/downloads) also includes standalone tools, examples, evaluation materials and the Creator source. Creator v1.0.0 uses world format 1. Packaging revision 2 includes the revised prompt book. The original [beta checksums](public/downloads/ARCHIVES.sha256) still cover the first release.

The [web guide](https://interastra.online/creator/) has 46 editable prompts, 64 destination portraits, 13 comparisons and 15 silent flight previews. See [rendering instructions](tools/portraits/README.md) for the gallery.

## Local development

Use Node.js 24 and npm in a fresh checkout.

```sh
npm ci --ignore-scripts
npm test
npm run build
npm run preview -- --host 127.0.0.1
```

Open the URL Vite prints. Both `/` and `/play/` use the same flight. The homepage starts outside the ship, while `/play/` restores the saved view. The library is at `/play/?worlds`. Use `npm run dev` during development. Production hosting needs HTTPS, the complete contents of `dist/` at the site root and directory index handling. Serve `.gz` data as binary without HTTP Content-Encoding, since the client decompresses it. Apply [the response headers](public/_headers) on hosts supporting them. Keep missing assets as 404s.

Vite starts a local timing service with a temporary key on loopback. For the standalone Cloudflare Worker, run `npm run build:flight` separately and follow the [service instructions](verification/README.md). No signing key belongs in the static site.

The tests exercise orbital mechanics, speed limits, flight recovery, server timing, chart geometry, camera behaviour, rendering budgets, gallery manifests and archive integrity. With the preview running on port 4173 and Playwright Chromium installed, run `node tools/wormholes.mjs 4173 round-trip` for a real-time trip to Calyx and back with reloads. Run `node tools/wormhole-check.mjs 4173 chain` to fly through every bundled system without reloading. These checks use temporary browser profiles and write evidence under `../artifacts/wormholes/`.

Run `node tools/piloting.mjs 4173 crossing` for a keyboard-only round trip. The other checks are `manual` for braking and pitch, `navigation` for a non-default arrival orbit and `interruptions` for focus changes and autopilot. Evidence goes to `../artifacts/controls/`.

## Scope and roadmap

The Solar System uses JPL-derived states for 2019–2048 and approximations beyond. Gallery systems use simplified orbits. Some are fictional, and even worlds based on observations contain speculative surface features. Weather, drives, lensing and flight assistance are illustrative. This simulator is for entertainment and learning.

Wormholes are fictional. The chart shows the separation of system coordinates in light-years. The crossing changes the ship’s local frame and matches the chosen orbit’s position, attitude and velocity. The same simulation clock runs throughout. The local light-speed cap, gravity and automatic braking still apply. Solar System flight timing verification is separate from a crossing.

## Licensing

The [MIT license](LICENSE) covers original code and documentation. **Maps, photographs, third-party code and world data have separate terms.** See [asset provenance](ASSETS.md), [full credits](public/credits.txt) and the notices inside each archive before redistributing them. No endorsement by the cited institutions is implied.

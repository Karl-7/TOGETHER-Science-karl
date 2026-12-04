# Media

Screenshots and a recorded walkthrough of the app. Regenerate everything with the app running on `http://localhost:5180`:

```
node scripts/media/capture.mjs            # stills and video
node scripts/media/capture.mjs --stills-only
```

Source of every asset: the web app itself, captured by `scripts/media/capture.mjs` (headless Chromium). Every frame that shows data comes from the in-app **Rehearsal** source (a practice signal, labelled as such in the interface). None of it is live hardware.

Stills are 1440 x 900 at 2x pixel density. Copies for the web app are in `apps/web/public/media/`.

| File | Shows | Source |
|---|---|---|
| `home.png`, `home-dark.png` | Home, light and dark theme | App, no data |
| `lab.png`, `lab-dark.png` | Lab mid-run: pendulum scene, distance trace and the Rehearsal label while a trial records | Rehearsal |
| `studio.png` | Studio with the validation panel | App; refusal shown only if the draft was unrunnable at capture time |
| `library.png` | Experiment library | App |
| `kits.png` | Kit planner | App |
| `atlas.png` | Atlas | App |
| `sandbox.png` | Sandbox | App |
| `rehearsal-run.mp4` | About 40 s, 1280 x 720, H.264: predict, enter length, record, period result, second trial, Compare view with the theory curve | Rehearsal |
| `rehearsal-run.webm` | Same run, VP9, smaller | Rehearsal |
| `rehearsal-run-poster.png` | Still frame from the run, for the video poster | Rehearsal |

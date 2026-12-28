# Portfolio site

My portfolio, served by GitHub Pages. Plain HTML, CSS and JavaScript with no build step.

- `index.html` has all the text
- `style.css` has the design
- `kin.js` solves the arm's six joint angles
- `clash.js` stops the arms before they pass through themselves, using shapes fitted to the CAD
- `arm.js` runs the interactive robot arm: a CAD assembly split at its six joints, posed with inverse kinematics in three.js
- `viewer.js` is the shared 3D stage
- `models.js` drives the RC car, the watch and the iris lamp
- `models2.js` drives the lander simulation, the two robotic hands and the drift cart. `rig.js` has the finger joints measured from the CAD
- `track.js` runs the hand tracker, with `fingers.js` for the finger joints. The camera only starts when you press the button, and the video never leaves the browser
- `pointer.js` lets the tracked hand move, click, drag and scroll on this page only
- `solve.js` and `solver-worker.js` run the Python solver from Paigh in the browser. The Python files are in `solver/paigh/`, and `solver/problems.json` has the example problems with saved answers
- `quantcore.js` is a JavaScript version of the quantbot backtester, and `quant.js` draws it. Its markets are made up
- `assets/` has the CAD renders, the 3D models (`.glb`) and the sketches, which are drawn by a script from those models. The watch case and strap, and the cart's seat, wheels, steering and battery, are drawn to scale and are not final CAD
- `vendor/` has other people's code: three.js, MediaPipe Hands, KaTeX, and Python with NumPy, SymPy and pint. The last two groups are about 20 MB each and only load when someone uses them

To run it locally:

```
python -m http.server
```

Then open http://localhost:8000.

The licenses for everything in `vendor/` are listed in `vendor/NOTICES.txt`. The recorded hand motion was tracked from a test clip in Google's tfjs-models project (Apache 2.0).

three.js is MIT licensed and the Host Grotesk typeface uses the SIL Open Font License. Both licenses are included.

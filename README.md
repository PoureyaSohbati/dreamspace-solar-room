# Solar room

Walk among the Sun, Earth, Moon, Saturn and Mars in a small observatory. The models, star field and lighting are generated in the browser. Distances and orbits are illustrative.

## Play

With Node 22 or later, run the commands below and open **dist/Solar-room.html** in a WebGL 2 browser. The file works offline.

```sh
npm ci
npm run standalone
```

For development, run `npm start` with Python 3 installed and open either the [Sun entrance](http://127.0.0.1:8643/#sun) or the [Saturn entrance](http://127.0.0.1:8643/#rings). The source page loads Three.js from a CDN.

Use **WASD** to walk, **Shift** to run and drag to look. Click a planet or use **1–4** to move between exhibits. On touch screens, hold **Walk** and drag to steer. **Esc** returns to the entrance or back to the hub when embedded.

## Dreamspace integration

The hub pins this repository as `hub/worlds/solar-room`. [index.html](index.html) builds the scene and [rift.json](rift.json) describes one world. The two entrances share the same geometry. A standalone visit uses the first-person `viewpoints` in `start()`.

For a live doorway, use a sandboxed frame named `dreamspace-portal`. The [spatial adapter](rift-view.js) sends `loading` with `spatial: 1` and signals `ready` after a usable frame. It accepts messages only from the parent. [solar-walk.js](solar-walk.js) sets a fixed floor origin and heading for each entrance. Adjust those to change how the room lines up with a doorway. The Sun faces straight ahead and the Saturn entrance turns 0.68 radians toward the rings.

1. During preview the parent sends `{ rift: "view", mode, amount, space }`. The room applies the camera and full projection in `space` to the selected entrance. Stepping right reveals more of the left side of the room. Planet animation runs at most 24 fps when the eye is still. Moving the camera updates the next frame. The `sleep` mode pauses rendering.
2. During entry the room transforms `space.player` into observatory coordinates, matches the traveller’s facing and stride, and clips the character at the doorway. A built-in guide works on its own. A local distributor can supply a compatible `window.createRiftTraveller(THREE, manager)` at the `rift-traveller` marker when packaging the page. All artwork stays local to the build.
3. At `play` the room inherits the last camera, shoulder offset, feet and held movement. It then owns the simulation. Drag to look and scroll to adjust the follow distance. A planet between the camera and the traveller fades until the view clears. **Esc** requests a return. The room blends back to the doorway using `space.rejoin` and resumes the live preview.

Hosts that send only transition progress retain the first-person controls. All modes reuse the same drawing buffer across entry.

Run `npm test` with Chrome or Chromium installed. Set `CHROME_BIN` to use a specific browser. The tests build the standalone file and exercise it offline, including the sandbox, camera alignment, motion, foreground obstructions, return and sleep.

Once a room change is ready, push it here and update the submodule pin in Dreamspace. The hub can then rebuild its offline copy.

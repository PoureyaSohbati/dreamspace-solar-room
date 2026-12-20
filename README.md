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

The hub pins this repository as `hub/worlds/solar-room`. [index.html](index.html) is the entire scene. [rift.json](rift.json) describes one world with hidden visibility. Change the `viewpoints` in `start()` to adjust either arrival pose.

A sandboxed frame named `dreamspace-portal` sends `loading` and then `ready` after the first render. The parent sends `{ rift: "view", mode, amount }`. The room draws at most 24 fps in preview, follows the parent camera during entry and return, and uses the same drawing buffer for play. The `sleep` mode pauses drawing. The room ignores messages from other windows.

Run `npm test` with Chrome or Chromium installed. Set `CHROME_BIN` to use a specific browser. The tests build the standalone file and exercise it offline, both directly and inside a sandbox.

Once a room change is ready, push it here and update the submodule pin in Dreamspace. The hub can then rebuild its offline copy.

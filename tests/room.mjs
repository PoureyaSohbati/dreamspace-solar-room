import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { PerspectiveCamera } from "three";

const file = new URL("../dist/Solar-room.html", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("../rift.json", import.meta.url), "utf8"));
// Optional end-to-end check with a developer-supplied traveller fixture.
// Normal checks have no dependency on Dreamspace or any character assets.
const sample = process.env.TRAVELLER_GLB && await readFile(process.env.TRAVELLER_GLB, "base64");
assert.equal(manifest.entry, "index.html");
assert.ok(existsSync(new URL("../" + manifest.entry, import.meta.url)));

const executable = process.env.CHROME_BIN || chromium.executablePath();
const browser = await chromium.launch({
  ...(existsSync(executable) ? { executablePath: executable } : { channel: "chrome" }),
  args: ["--enable-gpu", "--mute-audio", "--force-device-scale-factor=1"],
});
const errors = [];
try {
  const page = await browser.newPage({ offline: true, reducedMotion: "reduce" });
  page.on("pageerror", e => errors.push(e.message.slice(0, 180)));
  page.on("request", r => { if (/^https?:/.test(r.url())) errors.push(r.url().slice(0, 100)); });
  await page.goto(file.href + "#rings");
  await page.waitForSelector('html[data-ready="true"][data-rift="play"][data-entry="saturn"]');
  for (const [i, view] of ["sun", "earth", "saturn", "mars"].entries()) {
    await page.keyboard.press(String(i + 1));
    assert.equal(await page.locator("html").getAttribute("data-view"), view);
  }
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("html").getAttribute("data-view"), "saturn");
  assert.equal(await page.evaluate(() => document.querySelector("canvas").getContext("webgl2").getError()), 0);

  await page.goto("about:blank");
  await page.addInitScript(() => { if (self !== top) window.__riftTest = true; });
  await page.evaluate(({html,sample}) => {
    const frame = document.createElement("iframe");
    frame.name = "dreamspace-portal";
    frame.setAttribute("sandbox", "allow-scripts");
    window.events = [];
    addEventListener("message", e => {
      if (e.source !== frame.contentWindow) return;
      events.push(e.data);
      if (e.data?.rift !== "loading") return;
      window.requests = e.ports.length;
      if (sample) {
        const [port] = e.ports;
        port.postMessage({rift:"traveller", v:1, pending:true});
        const bytes = Uint8Array.from(atob(sample),c=>c.charCodeAt(0));
        port.postMessage({rift:"traveller", v:1, model:new Blob([bytes],{type:"model/gltf-binary"})});
        port.close();
      }
    });
    frame.srcdoc = html;
    document.body.append(frame);
  }, {html:await readFile(file, "utf8"),sample});
  await page.waitForFunction(() => events.some(e => e.rift === "ready"));
  assert.deepEqual(await page.evaluate(() => events.map(e => [e.rift, e.spatial])), [["loading", 1], ["ready", 1]]);
  assert.deepEqual(await page.evaluate(() => [events[0].traveller,window.requests]),[1,1]);
  const [frame] = page.mainFrame().childFrames();
  assert.ok(frame);
  await frame.waitForSelector('html[data-rift="preview"][data-entry="sun"]');
  const size = () => frame.locator("canvas").evaluate(c => [c.width, c.height]);
  const initial = await size();
  for (const mode of ["sleep", "preview", "enter", "play", "leave", "preview"]) {
    await page.evaluate(mode => document.querySelector("iframe").contentWindow.postMessage(
      { rift: "view", mode, amount: .5 }, "*"), mode);
    await frame.waitForSelector(`html[data-rift="${mode}"]`);
    assert.equal(await frame.isVisible("#controls"), mode === "play");
    assert.deepEqual(await size(), initial);
    if (mode === "play") {
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => events.some(e => e.rift === "leave"));
    }
  }
  // Exercise the actual standalone room in a script-only frame. It must
  // render the same poses without a host's artwork or same-origin privileges.
  const send = message => page.evaluate(m => document.querySelector("iframe").contentWindow.postMessage(m, "*"), message);
  const eye = new PerspectiveCamera(55, initial[0] / initial[1], .05, 400);
  const pose = (x, z, turn = 0) => {
    eye.position.set(x, 1.88, z);
    eye.rotation.set(-.06, turn, 0, "YXZ");
    eye.updateMatrixWorld();
    return { v: 1, camera: eye.matrixWorld.toArray(), projection: eye.projectionMatrix.toArray() };
  };
  const view = async (mode, space, movement) => {
    await send({ rift: "view", mode, space, movement });
    await frame.waitForFunction(({mode, space}) => {
      const { camera, spatial, walker } = __solar;
      if (!spatial || document.documentElement.dataset.rift !== mode) return false;
      const actual = walker.entrance.clone().invert().multiply(camera.matrixWorld).elements;
      const matches = (a,b) => a.every((x,i) => Math.abs(x-b[i]) < 1e-6);
      return matches(actual, space.camera) && matches(camera.projectionMatrix.elements, space.projection);
    }, {mode, space}, {timeout: 3000});
  };
  await view("preview", pose(-1.25, 4));
  await view("preview", pose(1.18, 3.1, .22));
  assert.deepEqual(await frame.evaluate(() => [__solar.walker.custom, __solar.walker.stage.visible]), [!!sample, false]);
  if (sample) assert.ok(await frame.evaluate(()=>__solar.walker.hero.root.getObjectByName("Lantern") &&
    __solar.walker.hero.root.getObjectByName("Hips")?.isBone));
  const player = { x: -.65, z: -3.04, yaw: Math.PI, speed: 3.1, cycle: .42, time: 2.45 };
  const end = { ...pose(.24, .33), player };
  await send({rift:"view", mode:"enter", space:{...end, camera:[0,1,2]}});
  assert.equal(await frame.evaluate(() => document.documentElement.dataset.rift), "preview");
  await view("enter", end);
  assert.deepEqual(await frame.evaluate(() => {
    const {walker, player} = __solar;
    const feet = walker.hero.root.position;
    const p = feet.clone().applyMatrix4(walker.entrance.clone().invert());
    return [walker.stage.visible, player.x === feet.x && player.z === feet.z, p.x, +p.z.toFixed(3),
      walker.hero.root.rotation.y, walker.hero.motion.cycle, walker.hero.motion.time];
  }), [true, true, player.x, player.z, player.yaw, player.cycle, player.time]);
  await view("play", end);
  await frame.waitForTimeout(130);
  const stationary = await frame.evaluate(() => {
    const {camera,walker} = __solar;
    return walker.entrance.clone().invert().multiply(camera.matrixWorld).elements;
  });
  assert.ok(stationary.every((n,i) => Math.abs(n-end.camera[i]) < 1e-6), "No camera snap after taking control");
  await view("leave", {...end, rejoin:1});
  await view("preview", pose(.2, 4));
  await view("enter", end);
  await send({rift:"view", mode:"play", space:end, movement:{touchForward:true}});
  const depth = () => frame.evaluate(() => __solar.player.z);
  const initialZ = await frame.evaluate(() => __solar.walker.entrance.elements[14]) + player.z;
  await frame.waitForFunction(z => __solar.player.z < z-.2, initialZ, { timeout: 3000 });
  await send({rift:"release", action:"touchForward"});
  await frame.waitForTimeout(90);
  const stopped = await depth();
  await frame.waitForTimeout(150);
  assert.equal(await depth(), stopped);
  // Place the eye behind Earth, then put the exhibit behind the traveller.
  await frame.evaluate(() => { Object.assign(__solar.player, {x:-3.1,z:-.5,yaw:0,pitch:0}); });
  await frame.waitForFunction(() => __solar.bodies.find(b => b.name==="earth").material.uniforms.fade.value < .2,
    undefined, {timeout:3000});
  await frame.evaluate(() => { __solar.player.z=4; });
  await frame.waitForFunction(() => __solar.bodies.every(b => b.material.uniforms.fade.value===1),
    undefined, {timeout:3000});
  await view("leave", {...end, rejoin:1});
  await view("preview", pose(0, 4));
  await send({rift:"view", mode:"sleep"});
  await frame.waitForSelector('html[data-rift="sleep"]');
  const draws = () => frame.evaluate(() => __solar.renderer.info.render.frame);
  const paused = await draws();
  await frame.waitForTimeout(170);
  assert.equal(await draws(), paused);
  await view("preview", pose(-1, 3));
  await frame.waitForFunction(n => __solar.renderer.info.render.frame > n, paused, {timeout: 3000});
  assert.deepEqual(await size(), initial);
  assert.equal(await frame.evaluate(() => __solar.renderer.getContext().getError()), 0);
  assert.deepEqual(errors, []);
  console.log("Passed offline play, both entrances, four viewpoints, legacy and spatial camera, traveller, touch, return and sleep.");
  await page.close();
} finally {
  await browser.close();
}

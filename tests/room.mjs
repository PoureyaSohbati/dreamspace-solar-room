import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const file = new URL("../dist/Solar-room.html", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("../rift.json", import.meta.url), "utf8"));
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
  await page.evaluate(html => {
    const frame = document.createElement("iframe");
    frame.name = "dreamspace-portal";
    frame.setAttribute("sandbox", "allow-scripts");
    window.events = [];
    addEventListener("message", e => {
      if (e.source === frame.contentWindow) events.push(e.data.rift);
    });
    frame.srcdoc = html;
    document.body.append(frame);
  }, await readFile(file, "utf8"));
  await page.waitForFunction(() => events.includes("ready"));
  assert.deepEqual(await page.evaluate(() => events), ["loading", "ready"]);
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
      await page.waitForFunction(() => events.includes("leave"));
    }
  }
  assert.deepEqual(errors, []);
  console.log("Passed offline play, both entrances, four viewpoints and sandbox handoff.");
  await page.close();
} finally {
  await browser.close();
}

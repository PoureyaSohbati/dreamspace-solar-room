// Build the entire world as one local file. The source page works over HTTP.
import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
let html = await readFile(join(root, "index.html"), "utf8");
for (const [tag,file] of html.matchAll(/<script src="\.\/([\w-]+\.js)"><\/script>/g)) {
  const script=await readFile(join(root,file),"utf8");
  html=html.replace(tag,()=>"<script>"+script.replace(/<\/script/gi,"<\\/script")+"</script>");
}
const license = await readFile(join(root, "node_modules/three/LICENSE"), "utf8");
const moduleTag = /<script type="module">([\s\S]*?)<\/script>/;
const moduleScript = html.match(moduleTag)?.[1];
if (!moduleScript) throw Error("Solar room module not found");
const result = await build({
  stdin: { contents: moduleScript, resolveDir: root, sourcefile: "solar-room.js" },
  bundle: true, format: "esm", write: false, minify: true, target: "es2022",
});
const js = result.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const file = html.replace(/<script type="importmap">[\s\S]*?<\/script>/, () => `<!--\n${license.replaceAll("--", "—")}\n-->`)
  .replace(moduleTag, () => `<script type="module">${js}</script>`);
await mkdir(join(root, "dist"), { recursive: true });
await writeFile(join(root, "dist/Solar-room.html"), file);
console.log("Built dist/Solar-room.html");

import { readdir, readFile, writeFile, copyFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";

const root = "dist";
async function walk(dir, prefix = "") {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const relative = prefix + entry.name;
    if (entry.isDirectory()) out.push(...await walk(join(dir, entry.name), relative + "/"));
    else if (entry.isFile()) out.push(relative);
  }
  return out;
}

// The private gateway gets the same installation code, not the main app APIs.
if (await stat(join(root,"mobile")).then(s=>s.isDirectory()).catch(()=>false)) {
  await copyFile(new URL("../src/device-install.mjs", import.meta.url),join(root,"mobile","device-install.js"));
  await copyFile(new URL("../desktop/mobile-capabilities.mjs", import.meta.url),join(root,"mobile","mobile-capabilities.js"));
}

const files = (await walk(root)).filter(p => !p.startsWith("chatgpt-workspace.") && p !== "sw.js" && !p.endsWith(".map") && p !== "_redirects" && p !== "_headers").sort();
if (!files.includes("index.html") || !files.some(p => p.startsWith("assets/"))) throw new Error("Build sem HTML ou assets");
const template = await readFile(join(root, "sw.js"), "utf8");
if (!template.includes("__PLANB_BUILD_ID__") || !template.includes("/* __PLANB_FILES__ */ []")) throw new Error("Template SW ausente");
const hash = createHash("sha256").update(template);
for (const path of files) hash.update(path).update("\0").update(await readFile(join(root, path)));
const version = hash.digest("hex").slice(0, 20);
const urls = files.map(p => p === "index.html" ? "/" : "/" + p.split("/").map(encodeURIComponent).join("/"));
await writeFile(join(root, "sw.js"), template.replace("__PLANB_BUILD_ID__", version).replace("/* __PLANB_FILES__ */ []", JSON.stringify(urls)));
console.log("Plan-B offline:", version, urls.length, "arquivos");

import { cpSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("../content/posts/", import.meta.url));
const destination = fileURLToPath(new URL("../public/posts/", import.meta.url));

mkdirSync(destination, { recursive: true });

let count = 0;
for (const entry of readdirSync(source, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;

  // Merge assets without removing files maintained only in public/posts.
  cpSync(path.join(source, entry.name), path.join(destination, entry.name), {
    recursive: true,
  });
  count++;
}

console.log(`Synced ${count} post asset directories to public/posts.`);

/* Wordless Standoff v2 — changed hinge: image-model picture, copy-out program.
   Low-angle high-noon duel on a living-room rug: round robot vacuum left,
   side brush hovering over a tiny holster, narrowed glowing sensor eye;
   one lone lumpy striped sock right, standing upright and defiant;
   a lint tumbleweed rolls between them. No text anywhere in the image.
   picture.png is gated to exactly 1024x1024 PNG and under 1 MiB;
   this program only copies it to $MAKEFUN_OUTPUT_DIR/entry.png
   (fallback /output, then the working directory). Pure Node stdlib. */
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const candidates = [
  join(here, "picture.png"),
  join(process.cwd(), "picture.png"),
];
const source = candidates.find((p) => existsSync(p));
if (!source) {
  console.error("picture.png not found next to main.ts");
  process.exit(1);
}

const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
try {
  mkdirSync(outDir, { recursive: true });
  copyFileSync(source, join(outDir, "entry.png"));
} catch {
  const fallback = process.cwd();
  mkdirSync(fallback, { recursive: true });
  copyFileSync(source, join(fallback, "entry.png"));
}
console.log("entry.png written");

/* Cuts Material Symbols down to the icons the app uses.

     npm run icons

   Icons are drawn by writing their name in the icon font, so every quoted word
   in the source and every `icon:` in the YAML that the font would draw as an
   icon is kept; the few that match by chance cost next to nothing.
   src/assets/iconFont.test.js fails when the committed file lacks an icon.

   Known limit: Apple's text renderer merges overlapping outlines in the full
   font but not in one this small, so a few filled icons show faint seams when
   enlarged ("scene", unused today, even gets a hole in its lamp). Look at a
   newly added filled icon once on a Mac or iPhone. */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { openSync } from "fontkit";
import subsetFont from "subset-font";

const root = new URL("../", import.meta.url);
const NAME_CHARACTERS = "abcdefghijklmnopqrstuvwxyz0123456789_";
export const FULL_FONT = createRequire(import.meta.url).resolve(
  "@fontsource-variable/material-symbols-rounded/files/material-symbols-rounded-latin-fill-normal.woff2",
);
export const SUBSET_FONT = fileURLToPath(
  new URL("src/assets/material-symbols-rounded-subset.woff2", root),
);

const NAME_PATTERNS = {
  js: /["'`]([a-z0-9_]{2,})["'`]/g,
  yaml: /\bicon: *["']?([a-z0-9_]{2,})/g,
};

/* Every word in the app's source and YAML that could be an icon name. */
export function candidateNames() {
  const words = new Set();
  for (const folder of ["src/", "home-assistant/"]) {
    const base = new URL(folder, root);
    for (const file of readdirSync(base, { recursive: true })) {
      if (!/\.(jsx?|yaml)$/.test(file) || file.endsWith(".test.js")) continue;
      const text = readFileSync(new URL(file, base), "utf8");
      const pattern = file.endsWith(".yaml") ? NAME_PATTERNS.yaml : NAME_PATTERNS.js;
      for (const [, word] of text.matchAll(pattern)) words.add(word);
    }
  }
  return [...words];
}

/* Read a font file; the result maps an icon name to its code point, or to null
   when the font would spell the word out instead of drawing one icon. */
export function iconLookup(file) {
  const font = openSync(file);
  const codePoints = new Map(
    font.characterSet.map((codePoint) => [font.glyphForCodePoint(codePoint).id, codePoint]),
  );
  return (name) => {
    const { glyphs } = font.layout(name);
    return glyphs.length === 1 ? (codePoints.get(glyphs[0].id) ?? null) : null;
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const lookup = iconLookup(FULL_FONT);
  const icons = new Set(
    candidateNames()
      .map(lookup)
      .filter((codePoint) => codePoint !== null),
  );
  const subset = await subsetFont(
    readFileSync(FULL_FONT),
    NAME_CHARACTERS + String.fromCodePoint(...icons),
    // without this, keeping the letters would keep every icon they can spell
    { targetFormat: "woff2", noLayoutClosure: true },
  );
  writeFileSync(SUBSET_FONT, subset);
  console.log(`${icons.size} icons, ${subset.length} bytes`);
}

// Copy the JSON payloads produced by the Node collector into Vite's static
// asset folder. This keeps the frontend free of any server-side dependency:
// after a data refresh, `npm run sync` is all that is needed to update the UI.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(here, '..');
const projectRoot = path.resolve(frontendRoot, '..');
const outputDir = path.join(projectRoot, 'output');
const publicDir = path.join(frontendRoot, 'public', 'data');

const CATEGORIES = ['Commodity', 'Forex', 'Stock', 'Crypto'];

fs.mkdirSync(publicDir, { recursive: true });

let copied = 0;
for (const category of CATEGORIES) {
  const source = path.join(outputDir, category, `${category.toLowerCase()}.json`);
  const target = path.join(publicDir, `${category.toLowerCase()}.json`);
  if (fs.existsSync(source)) {
    fs.copyFileSync(source, target);
    copied += 1;
    console.log(`[sync] ${category.toLowerCase()}.json`);
  } else {
    // Empty categories (Stock / Crypto) have no workbook yet.
    console.log(`[skip] ${category.toLowerCase()}.json (not generated)`);
  }
}
console.log(`[sync] ${copied} payload(s) copied to public/data`);

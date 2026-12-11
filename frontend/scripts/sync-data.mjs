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
  const lower = category.toLowerCase();

  const pairs = [
    {
      source: path.join(outputDir, category, `${lower}.json`),
      target: path.join(publicDir, `${lower}.json`),
    },
    {
      source: path.join(outputDir, category, `${lower}_prices.json`),
      target: path.join(publicDir, `${lower}_prices.json`),
    },
  ];

  for (const pair of pairs) {
    if (fs.existsSync(pair.source)) {
      fs.copyFileSync(pair.source, pair.target);
      copied += 1;
      console.log(`[sync] ${path.basename(pair.target)}`);
    } else {
      // Empty categories (Stock / Crypto) have no workbook yet.
      console.log(`[skip] ${path.basename(pair.target)} (not generated)`);
    }
  }
}
console.log(`[sync] ${copied} payload(s) copied to public/data`);

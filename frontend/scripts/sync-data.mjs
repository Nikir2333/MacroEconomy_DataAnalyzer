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
      source: path.join(outputDir, category, `${lower}_legacy.json`),
      target: path.join(publicDir, `${lower}_legacy.json`),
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
// Dividend heat and HSI/HK M2 are both under Stock, but their payloads are not
// category-positioning files, so they are synced separately from output/Stock.
// BTC positioning is a Crypto payload but carries its own name, not the
// generic crypto.json (which is still reserved for the main CFTC pipeline).
const cryptoPayloads = [
  { source: 'btc_positioning.json', target: 'btc_positioning.json' },
  { source: 'btc_distribution.json', target: 'btc_distribution.json' },
];
for (const item of cryptoPayloads) {
  const source = path.join(outputDir, 'Crypto', item.source);
  const target = path.join(publicDir, item.target);
  if (fs.existsSync(source)) {
    fs.copyFileSync(source, target);
    copied += 1;
    console.log(`[sync] ${item.target}`);
  } else {
    console.log(`[skip] ${item.target} (not generated)`);
  }
}

const stockPayloads = [
  { source: 'dividend.json', target: 'dividend.json' },
  { source: 'hk_m2.json', target: 'hk_m2.json' },
  { source: 'hot_search.json', target: 'hot_search.json' },
  { source: 'global_heat.json', target: 'global_heat.json' },
  { source: 'xhs_heat.json', target: 'xhs_heat.json' },
];
for (const item of stockPayloads) {
  const source = path.join(outputDir, 'Stock', item.source);
  const target = path.join(publicDir, item.target);
  if (fs.existsSync(source)) {
    fs.copyFileSync(source, target);
    copied += 1;
    console.log(`[sync] ${item.target}`);
  } else {
    console.log(`[skip] ${item.target} (not generated)`);
  }
}

console.log(`[sync] ${copied} payload(s) copied to public/data`);

'use strict';

// CLI for the on-demand A-share daily collector.
//   npm run equity -- 600519
//   npm run equity -- 贵州茅台 --fqt 0 --refresh

import { queryEquityDaily, searchEquity } from './src/equity-daily';

function readArgs(argv: string[]): { query: string; fqt: 0 | 1 | 2; refresh: boolean; search: boolean } {
  let query = '';
  let fqt: 0 | 1 | 2 = 1;
  let refresh = false;
  let search = false;

  for (const arg of argv) {
    if (arg === '--refresh') refresh = true;
    else if (arg === '--search') search = true;
    else if (arg.startsWith('--fqt=')) {
      const parsed = Number(arg.slice('--fqt='.length));
      if (parsed !== 0 && parsed !== 1 && parsed !== 2) {
        throw new Error('--fqt must be 0, 1 or 2');
      }
      fqt = parsed;
    } else if (!arg.startsWith('--') && !query) {
      query = arg;
    }
  }
  if (!query) throw new Error('Usage: node dist/equity-daily.js <code-or-name> [--fqt=0|1|2] [--refresh] [--search]');
  return { query, fqt, refresh, search };
}

async function main(): Promise<void> {
  const args = readArgs(process.argv.slice(2));
  console.log('=== A-share daily OHLCV ===');

  if (args.search) {
    const matches = await searchEquity(args.query);
    for (const item of matches) {
      console.log(`      ${item.code}  ${item.name}  ${item.secid}  ${item.securityType}`);
    }
    console.log(`      ${matches.length} match(es)`);
    return;
  }

  const payload = await queryEquityDaily(args.query, { fqt: args.fqt, refresh: args.refresh });
  const latest = payload.rows[payload.rows.length - 1];
  const earliest = payload.rows[0];
  console.log(`      query       ${payload.query}`);
  console.log(`      symbol      ${payload.name} (${payload.code}) · ${payload.secid}`);
  console.log(`      adjust      ${payload.adjust} · volume in ${payload.volumeUnit}`);
  console.log(`      updated     ${payload.updatedAt} · ${payload.source}`);
  console.log(`      bars        ${payload.rows.length}  ${earliest.date} → ${latest.date}`);
  console.log(`      latest      O ${latest.open}  H ${latest.high}  L ${latest.low}  C ${latest.close}`);
  console.log(`      volume      ${latest.volume.toLocaleString('en-US')}  amount ${latest.amount.toLocaleString('en-US')}`);
}

main().catch((err: unknown) => {
  console.error('Error:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});

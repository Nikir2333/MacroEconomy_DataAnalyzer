'use strict';

// CLI for the on-demand A-share daily collector.
//   npm run equity -- 600519
//   npm run equity -- 000001 --fqt=0 --refresh

import { queryEquityDaily } from './src/equity-daily';

function readArgs(argv: string[]): { code: string; fqt: 0 | 1 | 2; refresh: boolean } {
  let code = '';
  let fqt: 0 | 1 | 2 = 1;
  let refresh = false;

  for (const arg of argv) {
    if (arg === '--refresh') refresh = true;
    else if (arg.startsWith('--fqt=')) {
      const parsed = Number(arg.slice('--fqt='.length));
      if (parsed !== 0 && parsed !== 1 && parsed !== 2) {
        throw new Error('--fqt must be 0, 1 or 2');
      }
      fqt = parsed;
    } else if (!arg.startsWith('--') && !code) {
      code = arg;
    }
  }
  if (!code) throw new Error('Usage: node dist/equity-daily.js <code> [--fqt=0|1|2] [--refresh]');
  return { code, fqt, refresh };
}

async function main(): Promise<void> {
  const args = readArgs(process.argv.slice(2));
  console.log('=== A-share daily OHLCV ===');

  const payload = await queryEquityDaily(args.code, { fqt: args.fqt, refresh: args.refresh });
  const latest = payload.rows[payload.rows.length - 1];
  const earliest = payload.rows[0];
  console.log(`      code        ${payload.code} · ${payload.name}`);
  console.log(`      adjust      ${payload.adjust} · volume in ${payload.volumeUnit}`);
  console.log(`      updated     ${payload.updatedAt} · ${payload.source}`);
  console.log(`      bars        ${payload.rows.length}  ${earliest.date} → ${latest.date}`);
  console.log(`      latest      O ${latest.open}  H ${latest.high}  L ${latest.low}  C ${latest.close}`);
  console.log(
    `      volume      ${latest.volume.toLocaleString('en-US')} 手  ·  turnover ${latest.turnoverRate.toFixed(2)}%`,
  );
}

main().catch((err: unknown) => {
  console.error('Error:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});

'use strict';

// Store + derivation for the BTC on-chain address-distribution observation.
//
// The "top N addresses hold X% of BTC" figures are derived by walking the
// published balance bands from the largest downward and accumulating both the
// address counts and the published supply shares. There is no interpolation,
// power-law fit or invented data: every number traces back to a band the source
// actually publishes. If a target is crossed inside a band we report the
// boundary address count (minBtc of that band) and mark exact=false, since the
// source does not disclose the intra-band distribution.

import { BtcDistributionSnapshot, BtcDistributionThreshold } from './types';

/** Cumulative top-side rows derived from the largest bands downward. */
export interface BtcDistributionCumulative {
  minBtc: number;
  label: string;
  addresses: number;
  btc: number;
  cumulativePct: number;
}

/**
 * Bands are stored largest-first. Accumulate from the top so each row means
 * "addresses holding at least minBtc BTC" and its cumulative supply share.
 */
export function buildCumulative(snapshot: BtcDistributionSnapshot): BtcDistributionCumulative[] {
  let addresses = 0;
  let btc = 0;
  let pct = 0;
  const rows: BtcDistributionCumulative[] = [];
  for (const band of [...snapshot.bands].sort((a, b) => b.minBtc - a.minBtc)) {
    addresses += band.addresses;
    btc += band.btc;
    pct += band.supplyPct;
    rows.push({
      minBtc: band.minBtc,
      label: band.label,
      addresses,
      btc,
      cumulativePct: Math.round(pct * 100) / 100,
    });
  }
  return rows;
}

/**
 * For a target share (e.g. 60%), find the smallest top group whose cumulative
 * share reaches it. The reported address count is the boundary value at that
 * band — an conservative upper bound, because intra-band detail is unknown.
 */
export function thresholdFor(
  cumulative: BtcDistributionCumulative[],
  targetPct: number,
): BtcDistributionThreshold | null {
  const hit = cumulative.find((row) => row.cumulativePct >= targetPct);
  if (!hit) return null;
  const exact = Math.abs(hit.cumulativePct - targetPct) < 0.005;
  return {
    targetPct,
    minBtc: hit.minBtc,
    addresses: hit.addresses,
    cumulativePct: hit.cumulativePct,
    exact,
  };
}

/** Standard observation thresholds requested for the BTC concentration view. */
export function buildThresholds(
  cumulative: BtcDistributionCumulative[],
): BtcDistributionThreshold[] {
  return [50, 60, 80, 90]
    .map((pct) => thresholdFor(cumulative, pct))
    .filter((item): item is BtcDistributionThreshold => item !== null);
}

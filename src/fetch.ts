'use strict';

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import AdmZip from 'adm-zip';
import { RAW_DIR, CFTC_BASE, LEGACY_FILES } from '../config';
import { FetchResult } from './types';

const UA = 'Mozilla/5.0';

/** Verify a file is a real ZIP containing at least one text data entry. */
export function isValidZip(file: string): boolean {
  try {
    const buf = fs.readFileSync(file);
    // CFTC challenge pages are only a few KB; real archives are much larger.
    if (buf.length < 100000) return false;
    if (buf[0] !== 0x50 || buf[1] !== 0x4b) return false; // "PK" magic bytes
    const zip = new AdmZip(file);
    return zip.getEntries().some((entry) => /\.(txt|csv)$/i.test(entry.entryName));
  } catch {
    return false;
  }
}

/** Download the archive whose name matches the temp file, validating as we go. */
function downloadTo(temp: string): void {
  // curl with a simple UA proved most reliable against CFTC's Cloudflare layer.
  const archiveName = path.basename(temp).replace(/\.tmp$/, '');
  execFileSync('curl', [
    '-sS', '-L', '--retry', '2', '--retry-delay', '2',
    '-m', '600', '-A', UA, '-o', temp,
    CFTC_BASE + archiveName,
  ], { timeout: 620000 });

  const buf = fs.readFileSync(temp);
  if (buf.length < 100000 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
    throw new Error(`download not a valid ZIP (${buf.length} bytes)`);
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Ensure both annual archives exist locally.
 * By default a verified local copy is reused; network access happens only
 * with --refresh, and a failed refresh never destroys the cached file.
 */
export async function fetchAll(forceRefresh = false): Promise<FetchResult[]> {
  fs.mkdirSync(RAW_DIR, { recursive: true });
  const result: FetchResult[] = [];

  for (const name of LEGACY_FILES) {
    const dest = path.join(RAW_DIR, name);

    if (isValidZip(dest)) {
      if (!forceRefresh) {
        result.push({ file: name, bytes: fs.statSync(dest).size, source: 'cached' });
        continue;
      }

      let refreshed = false;
      try {
        const temp = `${dest}.tmp`;
        downloadTo(temp);
        if (isValidZip(temp)) {
          fs.renameSync(temp, dest);
          refreshed = true;
        } else {
          fs.unlinkSync(temp);
        }
      } catch {
        const temp = `${dest}.tmp`;
        if (fs.existsSync(temp)) fs.unlinkSync(temp);
      }
      result.push({
        file: name,
        bytes: fs.statSync(dest).size,
        source: refreshed ? 'refreshed' : 'cached',
      });
      continue;
    }

    // No valid local copy: download must succeed, with retries.
    let lastErr: unknown = null;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const temp = `${dest}.tmp`;
        downloadTo(temp);
        if (!isValidZip(temp)) throw new Error('invalid ZIP after download');
        fs.renameSync(temp, dest);
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        const temp = `${dest}.tmp`;
        if (fs.existsSync(temp)) fs.unlinkSync(temp);
        if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
      }
    }
    if (lastErr) throw new Error(`failed to download ${name}: ${errorMessage(lastErr)}`);
    result.push({ file: name, bytes: fs.statSync(dest).size, source: 'downloaded' });
  }

  return result;
}

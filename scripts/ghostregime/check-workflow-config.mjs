#!/usr/bin/env node
/**
 * GhostRegime daily workflow configuration guard.
 * Fail-closed: missing/empty seed or missing cron secret exits non-zero.
 * Does not contact production APIs.
 */

import { appendFileSync, existsSync, statSync } from 'node:fs';
import { OUTCOME } from './verify-publication.mjs';

export const DEFAULT_SEED_PATH = 'data/ghostregime/seed/ghostregime_replay_history.csv';

/**
 * @param {object} [options]
 * @param {string} [options.seedPath]
 * @param {string | undefined | null} [options.cronSecret]
 * @param {(path: string) => boolean} [options.exists]
 * @param {(path: string) => { size: number }} [options.stat]
 * @returns {{ ok: true, classification: 'configured' } | { ok: false, classification: string, reasons: string[], reason: string }}
 */
export function checkWorkflowConfig(options = {}) {
  const seedPath = options.seedPath || DEFAULT_SEED_PATH;
  const cronSecret = options.cronSecret;
  const exists = options.exists || existsSync;
  const stat = options.stat || ((path) => statSync(path));
  /** @type {string[]} */
  const reasons = [];

  if (!exists(seedPath)) {
    reasons.push('seed_missing');
  } else {
    try {
      const info = stat(seedPath);
      if (!info || !(info.size > 0)) {
        reasons.push('seed_empty');
      }
    } catch {
      reasons.push('seed_missing');
    }
  }

  if (cronSecret == null || String(cronSecret).length === 0) {
    reasons.push('cron_secret_missing');
  }

  if (reasons.length > 0) {
    return {
      ok: false,
      classification: OUTCOME.REQUIRED_CONFIGURATION_MISSING,
      reasons,
      reason: `Required configuration missing: ${reasons.join(', ')}`,
    };
  }

  return { ok: true, classification: 'configured' };
}

/**
 * @param {string[]} [argv]
 * @param {NodeJS.ProcessEnv} [env]
 */
export function main(argv = process.argv.slice(2), env = process.env) {
  /** @type {Record<string, string>} */
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith('--')) continue;
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) {
      args[key.slice(2)] = 'true';
      continue;
    }
    args[key.slice(2)] = value;
    i += 1;
  }

  const result = checkWorkflowConfig({
    seedPath: args['seed-path'] || DEFAULT_SEED_PATH,
    cronSecret: Object.prototype.hasOwnProperty.call(args, 'cron-secret')
      ? args['cron-secret']
      : env.GHOSTREGIME_CRON_SECRET,
  });

  if (env.GITHUB_OUTPUT) {
    appendFileSync(env.GITHUB_OUTPUT, `classification=${result.classification}\n`, 'utf8');
  }

  if (env.GITHUB_STEP_SUMMARY) {
    const lines = ['## Configuration guard', ''];
    if (result.ok) {
      lines.push('### ✅ Configuration present');
      lines.push('- Seed file present and non-empty');
      lines.push('- GHOSTREGIME_CRON_SECRET present');
    } else {
      lines.push('### ❌ required_configuration_missing');
      lines.push(`- **Failure reason**: \`${result.reasons.join(' ')}\``);
      lines.push('- **Note**: Missing seed or cron secret is a failed run, not a healthy skip.');
    }
    lines.push('');
    appendFileSync(env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`, 'utf8');
  }

  if (!result.ok) {
    for (const reason of result.reasons) {
      process.stderr.write(`::error::Configuration guard failed: ${reason}\n`);
    }
    process.exitCode = 1;
    return result;
  }

  process.stdout.write(`${JSON.stringify(result)}\n`);
  process.exitCode = 0;
  return result;
}

const isDirect =
  typeof process.argv[1] === 'string' &&
  (process.argv[1].endsWith('check-workflow-config.mjs') ||
    process.argv[1].endsWith('check-workflow-config.js'));

if (isDirect) {
  try {
    main();
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  }
}

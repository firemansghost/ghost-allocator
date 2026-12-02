/**
 * GET /api/ghostregime/health
 * Health monitoring endpoint for GhostRegime
 * Returns health status, latest row, and freshness information
 */

import { NextResponse } from 'next/server';
import { getStorageAdapter } from '@/lib/ghostregime/persistence';
import { MODEL_VERSION } from '@/lib/ghostregime/config';
import { formatISO, parseISO, differenceInDays } from 'date-fns';
import { resolveSessionFreshnessFields } from '@/lib/ghostregime/serveMetadata';
import type { GhostRegimeSessionStatus } from '@/lib/ghostregime/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface HealthResponse {
  ok: boolean;
  status: 'OK' | 'WARN' | 'NOT_READY';
  service: 'ghostregime';
  checked_at_utc: string;
  engine_version: string;
  build_commit: string;
  latest?: any; // GhostRegimeRow
  freshness?: {
    latest_date: string;
    age_days: number;
    max_age_days: number;
    is_fresh: boolean;
    /** Latest eligible completed US equity session (may be null). */
    latest_eligible_session?: string | null;
    latest_persisted_session?: string;
    session_status?: GhostRegimeSessionStatus;
    computation_valid?: boolean;
  };
  warnings?: string[];
  error?: string;
  message?: string;
}

export async function GET(request: Request) {
  const checkedAt = new Date();
  const buildCommit = process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_BUILD_COMMIT || 'unknown';

  try {
    const storage = getStorageAdapter();
    const latest = await storage.readLatest();

    if (!latest) {
      // No persisted latest row - system not ready
      const response: HealthResponse = {
        ok: false,
        status: 'NOT_READY',
        service: 'ghostregime',
        checked_at_utc: formatISO(checkedAt),
        engine_version: MODEL_VERSION,
        build_commit: buildCommit,
        error: 'GHOSTREGIME_NOT_READY',
        message: 'No persisted latest row available yet',
      };

      return NextResponse.json(response, {
        status: 503,
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      });
    }

    // Calculate freshness
    const latestDate = parseISO(latest.date);
    const todayUtc = new Date();
    todayUtc.setUTCHours(0, 0, 0, 0);
    const latestDateUtc = new Date(latestDate);
    latestDateUtc.setUTCHours(0, 0, 0, 0);
    
    const ageDays = differenceInDays(todayUtc, latestDateUtc);
    const maxAgeDays = 4;
    const isFresh = ageDays <= maxAgeDays;
    const sessionFreshness = resolveSessionFreshnessFields(checkedAt, latest.date);
    const computationValid = latest.stale !== true;
    
    // Check for warnings
    const warnings: string[] = [];
    let status: 'OK' | 'WARN' = 'OK';
    
    // Check if latest row is stale
    if (latest.stale === true) {
      status = 'WARN';
      warnings.push(`LATEST_ROW_STALE: ${latest.stale_reason || '(no reason provided)'}`);
    }
    
    // Check if latest row is old (calendar age diagnostic — not session eligibility)
    if (!isFresh) {
      status = 'WARN';
      warnings.push(`LATEST_ROW_OLD: age_days=${ageDays} max_age_days=${maxAgeDays}`);
    }

    if (sessionFreshness.session_status === 'session_behind') {
      status = 'WARN';
      warnings.push(
        `SESSION_BEHIND: persisted=${latest.date} eligible=${sessionFreshness.latest_eligible_session}`
      );
    } else if (sessionFreshness.session_status === 'future_dated') {
      status = 'WARN';
      warnings.push(
        `FUTURE_DATED_PERSISTED: persisted=${latest.date} eligible=${sessionFreshness.latest_eligible_session}`
      );
    } else if (sessionFreshness.session_status === 'calendar_unavailable') {
      status = 'WARN';
      warnings.push('CALENDAR_UNSUPPORTED: eligible session could not be resolved');
    }

    const response: HealthResponse = {
      ok: true,
      status,
      service: 'ghostregime',
      checked_at_utc: formatISO(checkedAt),
      engine_version: MODEL_VERSION,
      build_commit: buildCommit,
      latest,
      freshness: {
        latest_date: latest.date,
        age_days: ageDays,
        max_age_days: maxAgeDays,
        is_fresh: isFresh,
        latest_eligible_session: sessionFreshness.latest_eligible_session,
        latest_persisted_session: latest.date,
        session_status: sessionFreshness.session_status,
        computation_valid: computationValid,
      },
      warnings: warnings.length > 0 ? warnings : undefined,
    };

    // Return 200 even if WARN (service is up, just data is old)
    return NextResponse.json(response, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  } catch (error) {
    console.error('Error in /api/ghostregime/health:', error);
    
    const response: HealthResponse = {
      ok: false,
      status: 'NOT_READY',
      service: 'ghostregime',
      checked_at_utc: formatISO(checkedAt),
      engine_version: MODEL_VERSION,
      build_commit: buildCommit,
      error: 'INTERNAL_ERROR',
      message: error instanceof Error ? error.message : 'Unknown error',
    };

    return NextResponse.json(response, {
      status: 503,
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  }
}


/**
 * GhostRegime v1 Type Definitions
 * Core types for market regime classification and allocation system
 */

export type RegimeType = 'GOLDILOCKS' | 'REFLATION' | 'INFLATION' | 'DEFLATION';

export type RiskRegime = 'RISK ON' | 'RISK OFF';

export type VamsState = -2 | 0 | 2;

/**
 * Flip Watch transition telemetry.
 * New R4 compute emits only CurrentFlipWatchStatus.
 * LegacyFlipWatchStatus values are pre-R4 persisted labels.
 * New R4 compute must not emit them.
 */
export type CurrentFlipWatchStatus =
  | 'NONE'
  | 'REGIME_CHANGE'
  | 'STRONG_FLIP';

export type LegacyFlipWatchStatus =
  | 'BREWING'
  | 'PENDING_CONFIRMATION';

export type FlipWatchStatus =
  | CurrentFlipWatchStatus
  | LegacyFlipWatchStatus;

export type SourceType = 'replay' | 'computed';

export interface MarketDataPoint {
  symbol: string;
  date: Date;
  close: number;
  returns?: number; // Daily close-to-close return
}

export interface SatelliteData {
  /** Requested / configured lane (processSatellites matches on this). */
  series: string;
  value: number;
  observationDate: Date;
  age_days: number;
  /** Config series that actually supplied the observation (primary or one-hop fallback). */
  resolvedSeries?: string;
  /** Underlying instrument or provider identity (e.g. PDBC). */
  underlyingSource?: string;
  /** Underlying signal horizon where relevant (e.g. TR_21). */
  underlyingHorizon?: string;
  /** True when the observation came from a semantically compatible one-hop fallback. */
  fallbackUsed?: boolean;
}

export interface AllocationOutput {
  stocks_target: number;
  gold_target: number;
  btc_target: number;
  stocks_scale: number;
  gold_scale: number;
  btc_scale: number;
  stocks_actual: number;
  gold_actual: number;
  btc_actual: number;
  cash: number;
}

export type RiskAxis = 'RiskOn' | 'RiskOff';
export type InflAxis = 'Inflation' | 'Disinflation';

/** Per-requirement history sufficiency (observations at or before as-of date) */
export interface HistoryCheckDetail {
  required: number;
  met: boolean;
  /** Observations available at/before as-of used for this check */
  have_at_asof: number;
}

/**
 * Serve-time only (not persisted): explains refresh vs carry-forward for operators and UI.
 */
export type GhostRegimeSessionStatus =
  | 'session_current'
  | 'session_behind'
  | 'no_eligible_session'
  | 'future_dated'
  | 'calendar_unavailable';

export interface GhostRegimeServeMetadata {
  run_date_utc: string;
  latest_snapshot_date: string;
  market_snapshot_lag_days: number;
  refresh_attempt: 'read' | 'force' | 'scheduled';
  refresh_outcome:
    | 'computed_and_persisted'
    | 'computed_not_persisted_debug'
    | 'served_persisted_snapshot'
    | 'scheduled_served_persisted_no_fetch'
    | 'scheduled_recomputed_and_persisted'
    | 'scheduled_stale_carry_forward'
    | 'stale_carry_forward_blob_unchanged'
    | 'market_data_unavailable_carry_forward'
    | 'replay_cutover'
    | 'error_carry_forward_with_diagnostics';
  /** True when latest was untouched, false after a confirmed latest write, null if unconfirmed. */
  persisted_snapshot_preserved: boolean | null;
  /** Set when a row was computed but failed persist gate (operators/debug). */
  persist_rejected_reason?: string;
  stale_reason?: string;
  refresh_error_summary?: string;
  /** Compact ETF provider chain summary (serve-time only; not persisted). */
  etf_provider_routing?: GhostRegimeEtfProviderRoutingSummary;
  /** Latest eligible completed US equity session (serve-time; may be null). */
  latest_eligible_session?: string | null;
  /** Session freshness relative to eligible session (serve-time). */
  session_status?: GhostRegimeSessionStatus;
  /** Computation validity of the served tip (!stale). */
  computation_valid?: boolean;
}

export interface GhostRegimeEtfProviderRoutingRow {
  symbol: string;
  provider: string;
  resolved_id?: string;
  routing?: string;
}

export interface GhostRegimeEtfProviderRoutingSummary {
  symbols: GhostRegimeEtfProviderRoutingRow[];
  marketstack_used: boolean;
  yahoo_etf_fallback_used: boolean;
  stooq_browser_challenge_detected: boolean;
}

export interface CoreSymbolStatus {
  provider: string;
  last_date: string | null;
  /** Total rows returned in the fetch window (all dates) */
  obs: number;
  ok: boolean;
  note?: string;
  /** Observations at or before as-of (same basis as VAMS / TR window checks) */
  obs_at_asof?: number;
  checks?: {
    tr_21?: HistoryCheckDetail;
    tr_63?: HistoryCheckDetail;
    vams?: HistoryCheckDetail;
  };
}

export interface GhostRegimeRow {
  date: string; // ISO date string (UTC) - asof_date (latest common market close)
  run_date_utc: string; // ISO date string (UTC) - actual server date when computed
  regime: RegimeType;
  risk_regime: RiskRegime;
  risk_score: number;
  infl_score: number;
  infl_core_score: number;
  infl_sat_score: number;
  infl_total_score_pre_tiebreak?: number; // Core + satellites before tie-breaker
  risk_total_score_pre_tiebreak?: number; // Risk score before tie-breaker (for consistency)
  risk_axis: RiskAxis;
  infl_axis: InflAxis;
  risk_tiebreaker_used: boolean;
  infl_tiebreaker_used: boolean;
  stocks_vams_state: VamsState;
  gold_vams_state: VamsState;
  btc_vams_state: VamsState;
  /** Persisted VAMS momentum/vol score (optional; older rows may omit — UI shows N/A for sleeve pressure) */
  stocks_vams_score?: number;
  gold_vams_score?: number;
  btc_vams_score?: number;
  stocks_target: number;
  gold_target: number;
  btc_target: number;
  stocks_scale: number;
  gold_scale: number;
  btc_scale: number;
  stocks_actual: number;
  gold_actual: number;
  btc_actual: number;
  cash: number;
  flip_watch_status: FlipWatchStatus;
  source: SourceType;
  stale?: boolean;
  stale_reason?: string;
  missing_core_symbols?: string[];
  core_symbol_status?: Record<string, CoreSymbolStatus>;
  core_proxy_used?: Record<string, string>; // Map of original symbol -> proxy symbol (e.g., "PDBC" -> "DBC")
  /** Present when stale — static thresholds vs fetch window (see `GHOSTREGIME_HISTORY_REQUIREMENTS`) */
  history_requirements?: {
    fetch_window_calendar_days: number;
    tr_21: number;
    tr_63: number;
    vams_min_observations_at_asof: number;
  };
  /** Resolved upstream IDs, per-symbol errors, proxies (when stale / NOT_READY) */
  provider_diagnostics?: {
    resolvedIds: Record<string, string>;
    errors: Record<string, string>;
    proxies: Record<string, string>;
    /** Stooq per-symbol fetch probe (HTTP status, body preview, outcome) */
    stooq_probe?: Record<
      string,
      {
        request_url_display: string;
        http_status: number;
        content_type: string | null;
        body_preview: string;
        outcome: string;
      }
    >;
    /** Stooq vs Yahoo vs Marketstack routing (ETF fallback chain) */
    feed_routing?: Record<string, string>;
    /** Yahoo chart probe when ETF fallback ran (or failed) */
    yahoo_probe?: Record<
      string,
      {
        request_url_display: string;
        http_status: number;
        outcome: string;
        body_preview?: string;
        rows_parsed?: number;
      }
    >;
    marketstack_probe?: Record<
      string,
      {
        request_display: string;
        http_status: number;
        outcome: string;
        body_preview?: string;
        pages_fetched?: number;
        api_message?: string;
        guard_reason?: string;
      }
    >;
  };
  /** Common market as-of used for sufficiency checks (YYYY-MM-DD), if computable */
  market_asof_date?: string | null;
  /** Calendar window used for the market fetch that produced diagnostics */
  fetch_window?: { start: string; end: string };
  /** Human-readable stale line (INSUFFICIENT_HISTORY / MISSING_CORE_SERIES / empty data) */
  stale_detail?: string;
  /** Serve-time only: refresh outcome, lag, whether blob was preserved (not stored in blob latest) */
  serve_metadata?: GhostRegimeServeMetadata;
  debug_votes?: DebugVotes; // Vote breakdown (only included when debug=1)
  debug_enabled?: boolean; // True when debug mode was used
  engine_version?: string; // Model version (e.g., ghostregime-v1.0.3) - served-time (current deploy)
  build_commit?: string; // Git commit hash or build identifier - served-time (current deploy)
  data_source?: 'persisted' | 'computed' | 'computed_debug' | 'computed_forced' | 'computed_forced_unpersisted' | 'computed_autofix' | 'persisted_outdated'; // How this row was obtained (serve-time field, not persisted)
  force_enabled?: boolean; // True when force=1 was used
  // Row metadata (persisted at compute time, not overwritten on serve)
  row_computed_at_utc?: string; // ISO timestamp when row was computed
  row_build_commit?: string; // Git commit hash when row was computed
  row_engine_version?: string; // Engine version when row was computed
  // Signal receipts (metadata only, for transparency/education)
  risk_receipts?: SignalReceipt[]; // Per-signal contributions to risk_score
  inflation_receipts?: SignalReceipt[]; // Per-signal contributions to inflation_score_total (core + satellites)
}

export interface DebugVotes {
  risk: {
    spy: VoteDetail;
    hyg_ief: VoteDetail;
    vix: VoteDetail;
    eem_spy: VoteDetail;
    tiebreak?: TieBreakDetail;
  };
  inflation: {
    pdbc: VoteDetail & { proxy_used?: string };
    tip_ief?: VoteDetail; // May be missing if TIP not available
    tlt: VoteDetail;
    uup: VoteDetail;
    tiebreak?: TieBreakDetail;
  };
  infl_total_score_pre_tiebreak: number;
}

export interface VoteDetail {
  tr_63?: number; // TR_63 value (or TR_21 for VIX)
  tr_21?: number; // TR_21 value (for tie-breakers)
  vote: number; // +1, -1, or 0
  threshold_hit?: string; // Description of which threshold was hit
}

export interface TieBreakDetail {
  reason: 'score_zero' | 'not_applicable';
  input_value?: number; // TR_21 value used for tie-break (full precision)
  input_value_display?: string; // Rounded to 6 decimals for display
  input_sign?: number; // Sign result (+1 or -1)
  series_used?: string; // "PDBC" or "DBC" (proxy)
  window?: number; // Window size (21 for TR_21)
  start_date?: string; // ISO date string of first observation
  end_date?: string; // ISO date string of last observation
  start_close?: number; // Close price at start
  end_close?: number; // Close price at end
  computed_from?: string; // "close_to_close" (explicit)
  tie_rule?: 'GTE_ZERO' | 'GT_ZERO'; // Rule used: >=0 or >0
}

/**
 * Signal receipt: per-signal contribution to axis scoring
 * Used for transparency/education: shows which signals drove the current axes
 */
export interface SignalReceipt {
  key: string; // Stable identifier (e.g., "spy", "hyg_ief", "pdbc", "commodity_basket")
  label: string; // Human-readable name (e.g., "SPY trend", "Credit vs Treasuries", "Commodities")
  vote: number; // Per-signal contribution (+1, -1, 0, or fractional for satellites)
  direction: 'Risk On' | 'Risk Off' | 'Inflation' | 'Disinflation'; // Which direction this vote pushes
  note?: string; // Optional short explanation (e.g., "credit improved", "volatility elevated")
}

export interface SeedStatus {
  exists: boolean;
  isEmpty: boolean;
  path: string;
}

export interface StorageMeta {
  version: string;
  lastUpdated: Date;
}

export interface CalibrationResult {
  thresholds: Record<string, number>;
  disagreementReduction: number;
}


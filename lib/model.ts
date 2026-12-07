// The radar's valuation model, written for this entry.
//
// The question the board answers is narrow: if a protocol's record stayed exactly as the snapshot
// shows it, what would its not-yet-issued token plausibly be worth, and what should a reader do
// before or after an issue? It does not forecast an issue date and it makes no claim for make.fun.
//
// Everything the model uses comes from the snapshot's own ten fields per protocol. No protocol name
// is special-cased. Four signals are combined multiplicatively:
//
//   1. Scale      - TVL sets the base. A dollar of TVL is worth a fraction of a dollar of market cap.
//   2. Momentum   - seven-day TVL change, clamped, tilts the multiple up or down.
//   3. Seasoning  - days tracked since listing, capped; a longer un-tokenised run is a longer
//                   record of real usage and counts for more, but never doubles the base.
//   4. Peer premium - the median market-cap/TVL ratio of the SAME category's protocols that already
//                   have a token, used as a comparable-sales multiple. This is derived from the
//                   snapshot, not from a hand-written table, and it is why two protocols of equal
//                   TVL in different categories can be valued differently.
//
// A protocol with no listed date uses the model's neutral age. A category with no listed peers uses
// the cross-category median premium, so the premium never invents data it cannot see.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelConstants {
  scale_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  seasoning_floor: number;
  seasoning_range: number;
  seasoning_days: number;
  unknown_age_days: number;
  premium_floor: number;
  premium_cap: number;
  early_rows: number;
  live_rows: number;
}

export const MODEL: ModelConstants = {
  scale_multiple: 0.22,
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 100,
  seasoning_floor: 0.72,
  seasoning_range: 0.38,
  seasoning_days: 1095,
  unknown_age_days: 365,
  premium_floor: 0.55,
  premium_cap: 1.9,
  early_rows: 160,
  live_rows: 24,
};

export const MODEL_VERSION = 'comps radar-2';

const DAY_MS = 86_400_000;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Whole days between the snapshot date and a listing date; null when the date is absent or unusable. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** A protocol is pre-token only when all three token fields are absent from its record. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/**
 * Comparable-sales premium by category. For every category, take the protocols that already have a
 * market cap and a positive TVL, and compute the median of mcap_usd / tvl_usd. That ratio is what the
 * market currently pays, on this snapshot, for a dollar of TVL in that line of business. Categories
 * with no listed peers fall back to the cross-category median. The result is clamped so one outlier
 * cannot dominate the board.
 */
export function categoryPremiums(snapshot: Snapshot, model: ModelConstants): { byCategory: Map<string, number>; fallback: number } {
  const grouped = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0 || p.category === null) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    const key = p.category;
    const list = grouped.get(key) ?? [];
    list.push(ratio);
    grouped.set(key, list);
    all.push(ratio);
  }
  const fallbackRaw = median(all) ?? 1;
  const fallback = Math.min(model.premium_cap, Math.max(model.premium_floor, fallbackRaw));
  const byCategory = new Map<string, number>();
  for (const [category, ratios] of grouped) {
    const raw = median(ratios) ?? fallback;
    byCategory.set(category, Math.min(model.premium_cap, Math.max(model.premium_floor, raw)));
  }
  return { byCategory, fallback };
}

export interface Valuation {
  implied: number;
  growthPct: number;
  growthMult: number;
  seasoningMult: number;
  premium: number;
  age: number | null;
  scale: number;
}

/** The four multiplicative signals and the implied value in whole dollars. */
export function valueOf(
  p: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  premiums: { byCategory: Map<string, number>; fallback: number },
): Valuation {
  const age = ageDays(asOf, p.listed_at);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(p.change_7d, 0)));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const seasoningMult = model.seasoning_floor +
    (Math.min(Math.max(ageForModel, 0), model.seasoning_days) / model.seasoning_days) * model.seasoning_range;
  const premium = p.category === null ? premiums.fallback : (premiums.byCategory.get(p.category) ?? premiums.fallback);
  const scale = p.tvl_usd * model.scale_multiple;
  const implied = Math.max(1, Math.round(scale * growthMult * seasoningMult * premium));
  return { implied, growthPct, growthMult, seasoningMult, premium, age, scale };
}

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    scale_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    seasoning_multiplier: number;
    peer_premium: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  implied_value_usd: number;
  growth_multiplier: number;
  seasoning_multiplier: number;
  peer_premium: number;
  age_days: number | null;
  watchlisted: boolean;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  peer_premiums: { category: string; premium: number; peers: number }[];
  rows: RadarRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Check the protocol's own page before acting.`;
  return s;
}

function primaryChain(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The position to open, chosen by the protocol's own category rather than its name. */
function positionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return `Supply $${capital} of USDC into ${name}'s lending market on ${chain} and keep the supply position open.`;
  }
  if (c.includes('curator') || c.includes('allocator')) {
    return `Deposit $${capital} of USDC into a ${name} curated vault on ${chain}; keep the vault receipt.`;
  }
  if (c.includes('dex') || c.includes('dexs') || c.includes('yield')) {
    return `Provide $${capital} of two-sided liquidity to ${name}'s deepest pool on ${chain} and leave the LP position open.`;
  }
  if (c.includes('staking') || c.includes('restak') || c.includes('validator')) {
    return `Stake the equivalent of $${capital} in the chain's native asset through ${name} and keep the staking receipt.`;
  }
  if (c.includes('rwa')) {
    return `Buy or mint $${capital} of ${name}'s on-chain yield asset on ${chain} and hold it in a fresh wallet.`;
  }
  if (c.includes('insurance')) {
    return `Purchase $${capital} of cover from ${name} on ${chain} and keep the policy NFT or receipt.`;
  }
  if (c.includes('bridge') || c.includes('canonical')) {
    return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged balance in one app transaction.`;
  }
  if (c.includes('payment')) {
    return `Route $${capital} of a stablecoin payment through ${name} on ${chain} and keep the transaction record.`;
  }
  if (c.includes('governance')) {
    return `Acquire $${capital} of ${name}'s governance asset on ${chain} and cast one vote on a live proposal.`;
  }
  if (c.includes('chain') || c.includes('infrastructure')) {
    return `Bridge $${capital} of USDC onto ${name}'s chain and transact once in its native app.`;
  }
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/**
 * A six-step plan derived from the protocol's category, chains, TVL and age. Each step states a
 * concrete action, what it costs and how long it takes; no step depends on a token being issued.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = primaryChain(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const opening = positionFor(p, capital, chain);
  return [
    {
      text: `Create a dedicated wallet for ${p.name} and fund it only with the ${chain} gas and the ${capital} dollars you intend to commit; keep its recovery phrase offline.`,
      cost: 'about $4 of gas to fund and set up',
      time: '10 minutes',
    },
    {
      text: opening,
      cost: `$${capital} of capital plus $3-8 of gas`,
      time: '15 minutes',
    },
    {
      text: `Make one further on-chain action each week - a small top-up, a borrow, a swap or a governance vote - so the wallet shows a repeated, non-sybil pattern of use.`,
      cost: '$2-4 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Leave the position open for at least ${hold} consecutive days so the activity spans more than one snapshot and any retroactive lookback window.`,
      cost: `the $${capital} position stays committed`,
      time: `${hold} days of holding`,
    },
    {
      text: `Once a week, record the wallet address, the dates and the transaction hashes in a private farm log; if a points page appears, check it only through the protocol's own published domain.`,
      cost: 'no fee to check; do not pay anyone to claim',
      time: '10 minutes a week',
    },
    {
      text: `After any token event, compare the announced allocation rules with your log before claiming, and withdraw the original capital whenever the protocol's docs or TVL change materially.`,
      cost: 'withdrawal gas, typically under $10',
      time: '20 minutes to review',
    },
  ];
}

/** The protocols with a live token, kept separate from the ranked pre-token board. */
export function liveRows(snapshot: Snapshot, model: ModelConstants): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, model.live_rows)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** The ranked board: every watchlist protocol plus early pre-token protocols below the floor. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const watchlisted = new Set(chosen.keys());
  const early = snapshot.protocols
    .filter((p) => !watchlisted.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, model.early_rows);
  for (const p of early) chosen.set(p.slug, p);

  const premiums = categoryPremiums(snapshot, model);
  const scored = [...chosen.values()].map((p) => ({ p, v: valueOf(p, snapshot.as_of, model, premiums) }));
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map(({ p, v }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    mcap_usd: p.mcap_usd,
    listed_at: p.listed_at,
    gecko_id: p.gecko_id,
    symbol: p.symbol,
    token_status: 'pre-token',
    age_days: v.age,
    implied_value_usd: v.implied,
    model: {
      scale_multiple: model.scale_multiple,
      growth_pct: round4(v.growthPct),
      growth_multiplier: round4(v.growthMult),
      seasoning_multiplier: round4(v.seasoningMult),
      peer_premium: round4(v.premium),
      age_days: v.age,
    },
    farm_steps: farmSteps(p, v.age).map(stepText),
  }));
}

/** Read a snapshot from text, refusing anything the model cannot safely score. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new SnapshotError('snapshot.json is not an object');
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) {
    throw new SnapshotError('snapshot.json has no as_of date');
  }
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) {
    throw new SnapshotError('snapshot.json has no floor_usd');
  }
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) {
    throw new SnapshotError('snapshot.json has no watchlist of slugs');
  }
  const protocols = o.protocols.map((value, i): SnapshotProtocol => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new SnapshotError(`protocol ${i} is not an object`);
    }
    const p = value as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' ||
        typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`protocol ${i} lacks a slug, name or TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** The intake gate's own checks, re-run locally so a bad board never leaves the machine. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `row count ${board.length} outside 100..4000`;
  const watch = new Set(snapshot.watchlist);
  const seen = new Set<string>();
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  let previous = Infinity;
  for (const row of board) {
    if (seen.has(row.slug)) return `duplicate slug ${row.slug}`;
    seen.add(row.slug);
    if (!known.has(row.slug)) return `invented slug ${row.slug}`;
    if (!Number.isInteger(row.rank) || row.rank < 1 || row.rank > board.length) return `bad rank ${row.rank}`;
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd < 1 || row.implied_value_usd > 100_000_000_000_000) return `bad implied value for ${row.slug}`;
    if (row.implied_value_usd > previous) return `value rises at rank ${row.rank}`;
    previous = row.implied_value_usd;
    if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 3 || row.farm_steps.length > 12) return `bad farm steps for ${row.slug}`;
    for (const step of row.farm_steps) {
      if (typeof step !== 'string' || step.trim().length < 20 || step.trim().length > 600) return `bad farm step for ${row.slug}`;
    }
  }
  for (const slug of watch) if (!seen.has(slug)) return `watchlist slug missing: ${slug}`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return 'all implied values are identical';
  }
  return null;
}

/** data.js: the compact dataset the page reads, with no network and no build step. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}

/** The compact view of a board row, plus its watchlist flag. */
export function radarRow(row: BoardRow, watchlisted: Set<string>): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    implied_value_usd: row.implied_value_usd,
    growth_multiplier: row.model.growth_multiplier,
    seasoning_multiplier: row.model.seasoning_multiplier,
    peer_premium: row.model.peer_premium,
    age_days: row.age_days,
    watchlisted: watchlisted.has(row.slug),
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const watchlisted = new Set(snapshot.watchlist);
  const premiums = categoryPremiums(snapshot, model);
  const peerPremiums = [...premiums.byCategory.entries()]
    .map(([category, premium]) => ({
      category,
      premium: round4(premium),
      peers: snapshot.protocols.filter((p) => p.category === category && p.mcap_usd !== null && p.tvl_usd > 0).length,
    }))
    .sort((a, b) => b.premium - a.premium || (a.category < b.category ? -1 : 1));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !watchlisted.has(r.slug)).length,
    live_size: 0,
    peer_premiums: peerPremiums,
    rows: board.map((r) => radarRow(r, watchlisted)),
    live: liveRows(snapshot, model),
  };
  radar.live_size = radar.live.length;
  return { board, radar };
}

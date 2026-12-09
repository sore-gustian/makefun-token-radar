// Token Radar's model: one sealed snapshot of the protocol universe in, one ranked board out.
//
// The board ranks every protocol that records no token in the snapshot and is not a wrapped, staked,
// bridged or versioned product of one that trades: the snapshot's whole watchlist (the floor, never a
// ceiling) plus every early protocol below the floor that passes the same test. Protocols whose token
// already trades are never ranked; they are the comparables the value model is built from, and the
// dashboard shows them apart, with the market's own values.
//
// The implied value is a comparables model, every input read from the snapshot itself:
//
//   peers      = the protocols in the same category whose token already trades (mcap_usd and tvl_usd);
//                a peer's mcap/TVL is winsorized at the universe's 95th percentile first, because a
//                token priced at hundreds of times its protocol's TVL is pricing something beyond
//                that protocol's book and would poison a small category's median on its own
//   multiple   = the category's median mcap/TVL, shrunk toward the global median by a prior of
//                PEER_PRIOR phantom peers, clamped to [MULTIPLE_MIN, MULTIPLE_MAX]; a category with
//                no trading peers takes the global median
//   base       = tvl_usd x multiple
//   growthMult = max(GROWTH_MULT_FLOOR, 1 + clamp(change_7d, GROWTH_FLOOR, GROWTH_CAP) / 100
//                x GROWTH_WEIGHT): a hot or cold week moves the value, it never makes it
//   maturity   = MATURITY_BASE + MATURITY_SPAN x min(age_days, MATURITY_DAYS) / MATURITY_DAYS:
//                a protocol that has run for years with no token and held its TVL has a track
//                record a launch can be priced on; a new one has not
//   implied    = max(1, round(base x growthMult x maturity))
//
// No protocol name is ever special-cased: the same function scores every row, and the dashboard
// states the model, shows each row's inputs, and recomputes the same arithmetic in the page.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and its sandbox may vary two of them. */
export interface ModelConstants {
  winsorize_pct: number;
  peer_prior: number;
  multiple_min: number;
  multiple_max: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  growth_mult_floor: number;
  maturity_base: number;
  maturity_span: number;
  maturity_days: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  winsorize_pct: 0.95,
  peer_prior: 5,
  multiple_min: 0.03,
  multiple_max: 2.5,
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 100,
  growth_mult_floor: 0.5,
  maturity_base: 0.75,
  maturity_span: 0.45,
  maturity_days: 1460,
  unknown_age_days: 540,
};

/** The model's version label: the dashboard names it and board.json carries it. */
export const MODEL_VERSION = 'radar-2 (category comparables)';

/** How many live-token protocols the dashboard's comparables view carries, by market cap. */
export const LIVE_ROWS = 48;

/** One category's comparables: how many of its protocols already trade, and at what value per TVL. */
export interface CategoryStat {
  category: string;
  peers: number;
  median_ratio: number | null;
  multiple: number;
}

/** One row of board.json: the ranked board's row, with the model's own inputs beside its claim. */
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
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    category_multiple: number;
    category_peers: number;
    category_median_ratio: number | null;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_cost_usd: number;
  farm_weeks: number;
  farm_steps: string[];
}

/** The dashboard's view of one board row: the same figures, plus the farm plan board.json carries. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  category_multiple: number;
  category_peers: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  implied_value_usd: number;
  farm_cost_usd: number;
  farm_weeks: number;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the dashboard shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the comparables, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  stats: {
    protocols: number;
    pre_token: number;
    live: number;
    watchlist: number;
    board: number;
    early: number;
    global_median_ratio: number;
    implied_total_usd: number;
  };
  categories: CategoryStat[];
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const bySlugAsc = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `listedAt` to `asOf`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all in the snapshot. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are a wrapped, staked or bridged product of another protocol, or an exchange itself. */
const DERIVATIVE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Names that begin with an exchange's name: the product is the exchange's, not a launch of its own. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/**
 * Whether a protocol is a wrapped, staked, bridged or versioned product of one that trades, or an
 * exchange: the watchlist's own test, applied at any TVL. Such a protocol's token story is its
 * parent's, so the radar never ranks it.
 */
export function isDerivative(p: SnapshotProtocol): boolean {
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return true;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return true;
  if (VERSIONED.test(p.name)) return true;
  return EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e));
}

/** Whether the board may rank a protocol: it records no token and is no one's derivative. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !isDerivative(p);
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The comparables: every category's trading peers, their median value per TVL, and its shrunk multiple. */
export function categoryStats(snapshot: Snapshot, model: ModelConstants = MODEL): { stats: CategoryStat[]; globalMedian: number; byCategory: Map<string, CategoryStat> } {
  const raw: { key: string; ratio: number }[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.tvl_usd <= 0) continue;
    raw.push({ key: p.category ?? '', ratio: p.mcap_usd / p.tvl_usd });
  }
  const sortedRatios = raw.map((r) => r.ratio).sort((a, b) => a - b);
  const cap = sortedRatios.length > 0 ? sortedRatios[Math.min(sortedRatios.length - 1, Math.floor(model.winsorize_pct * sortedRatios.length))]! : 0;
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const r of raw) {
    const ratio = Math.min(r.ratio, cap);
    all.push(ratio);
    const list = ratiosByCategory.get(r.key) ?? [];
    list.push(ratio);
    ratiosByCategory.set(r.key, list);
  }
  const globalMedian = all.length > 0 ? median(all) : 0;
  const stats: CategoryStat[] = [];
  const byCategory = new Map<string, CategoryStat>();
  for (const key of [...ratiosByCategory.keys()].sort(bySlugAsc)) {
    const ratios = ratiosByCategory.get(key)!;
    const med = median(ratios);
    const shrunk = (ratios.length * med + model.peer_prior * globalMedian) / (ratios.length + model.peer_prior);
    const stat: CategoryStat = {
      category: key,
      peers: ratios.length,
      median_ratio: round4(med),
      multiple: round4(Math.min(model.multiple_max, Math.max(model.multiple_min, shrunk))),
    };
    stats.push(stat);
    byCategory.set(key, stat);
  }
  return { stats, globalMedian, byCategory };
}

/** The multiple a category prices at; a category with no trading peers takes the global median. */
function multipleFor(category: string | null, byCategory: Map<string, CategoryStat>, globalMedian: number, model: ModelConstants): { multiple: number; peers: number; medianRatio: number | null } {
  const stat = byCategory.get(category ?? '');
  if (stat === undefined) {
    return { multiple: round4(Math.min(model.multiple_max, Math.max(model.multiple_min, globalMedian))), peers: 0, medianRatio: null };
  }
  return { multiple: stat.multiple, peers: stat.peers, medianRatio: stat.median_ratio };
}

/** The model's pieces for one protocol: the implied value and every multiplier that made it. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  byCategory: Map<string, CategoryStat>,
  globalMedian: number,
): { implied: number; multiple: number; peers: number; medianRatio: number | null; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const { multiple, peers, medianRatio } = multipleFor(protocol.category, byCategory, globalMedian, model);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(protocol.change_7d, 0)));
  const growthMult = Math.max(model.growth_mult_floor, 1 + (growthPct / 100) * model.growth_weight);
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_base + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_span;
  const implied = Math.max(1, Math.round(protocol.tvl_usd * multiple * growthMult * maturityMult));
  return { implied, multiple, peers, medianRatio, growthPct, growthMult, maturityMult, age };
}

// ---------------------------------------------------------------- farm plans

/** Gas cost of one ordinary transaction on a chain, in dollars: mainnet is dear, rollups are not. */
function gasPerTx(chain: string): number {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return 7;
  if (c === 'solana') return 0.25;
  if (['base', 'arbitrum', 'optimism', 'polygon', 'avax', 'avalanche', 'bsc', 'zksync era', 'linea', 'scroll', 'mantle', 'blast', 'mode', 'taiko', 'starknet'].includes(c)) return 0.4;
  return 1.5;
}

/** The chain a plan is worked on: the first the protocol names, else a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position holds, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 500;
  if (p.tvl_usd >= 250_000_000) return 250;
  if (p.tvl_usd >= 50_000_000) return 150;
  if (p.tvl_usd >= 10_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: a young protocol needs the longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 60;
  if (age < 180) return 90;
  if (age < 365) return 60;
  if (age < 730) return 45;
  return 30;
}

/** The category's core action and its second action, in words a farmer can follow. */
function actionsFor(p: SnapshotProtocol, capital: number, chain: string): { core: string; second: string } {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend')) return {
    core: `Supply $${capital} of USDC to ${name} on ${chain} so the wallet starts earning a supply history`,
    second: `Borrow about 30% against the supply once, hold the borrowed USDC for a week, then repay in full`,
  };
  if (c.includes('cdp')) return {
    core: `Deposit $${capital} of collateral into a ${name} vault on ${chain} and mint its stablecoin against it`,
    second: `Park the minted stablecoin in ${name}'s own stability or savings pool instead of swapping it away`,
  };
  if (c.includes('dex')) return {
    core: `Provide $${capital} of liquidity to ${name}'s deepest USDC pool on ${chain}, split evenly on both sides`,
    second: `Route one swap a week through your own pool's pair so the wallet shows both sides of the market`,
  };
  if (c.includes('derivative') || c.includes('perpetual')) return {
    core: `Deposit $${capital} of USDC as margin on ${name} and open one small hedged perpetual position`,
    second: `Close and reopen the hedge once a week at the same small size rather than raising it`,
  };
  if (c.includes('prediction')) return {
    core: `Fund a ${name} account with $${capital} and take a position in two of its most liquid markets`,
    second: `Settle or roll each position as its market resolves, and keep a position open at all times`,
  };
  if (c.includes('rwa')) return {
    core: `Subscribe $${capital} to ${name}'s yield-bearing asset on ${chain} through its own app`,
    second: `Hold the asset across a full distribution cycle so at least one payout lands in the wallet`,
  };
  if (c.includes('basis')) return {
    core: `Deposit $${capital} of USDC into ${name}'s basis-trading vault on ${chain} and keep the shares`,
    second: `Let one full funding cycle pass, then add a small top-up of about 10% of the first deposit`,
  };
  if (c === 'chain') return {
    core: `Bridge $${capital} of USDC to ${chain} and make it the wallet's home chain for the season`,
    second: `Use two of the chain's native apps each week so the wallet reads as a resident, not a passer-by`,
  };
  if (c.includes('staking') || c.includes('restak')) return {
    core: `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt position open`,
    second: `Claim and restake the rewards once a month so the position compounds in the same wallet`,
  };
  if (c.includes('leveraged farm')) return {
    core: `Open a small leveraged farm on ${name} with $${capital} of collateral at its lowest leverage setting`,
    second: `Rebalance the position back to its starting leverage once a week, and never raise it mid-season`,
  };
  if (c.includes('yield') || c.includes('curator') || c.includes('allocator') || c.includes('manager')) return {
    core: `Deposit $${capital} of USDC into ${name}'s flagship vault on ${chain} and keep the vault shares`,
    second: `Split a second, smaller deposit of about 25% into another ${name} vault so the wallet uses more of the product`,
  };
  return {
    core: `Deposit $${capital} of USDC into ${name}'s main product on ${chain} and keep the position open`,
    second: `Repeat the core action once at half size midway through the hold so the wallet shows a pattern, not a single touch`,
  };
}

interface PlanFigures {
  steps: string[];
  costUsd: number;
  weeks: number;
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
function stepText(text: string, cost: string, time: string): string {
  let s = `${text}. Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/**
 * A protocol's farm plan: seven steps, each an action with what it costs and how long it takes,
 * derived from the protocol's own record (category, chains, TVL, age), never from a list of names.
 * The season cost counts gas and fees only; the capital a step holds is named in the step itself.
 */
export function farmPlan(p: SnapshotProtocol, age: number | null): PlanFigures {
  const chain = chainOf(p);
  const gas = gasPerTx(chain);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  const { core, second } = actionsFor(p, capital, chain);
  const multi = p.chains.length > 1 ? ` It also runs on ${p.chains.slice(1, 3).join(' and ')}; farm it on ${chain}, the chain this plan prices.` : '';
  const setupGas = Math.max(1, Math.round(gas * 3));
  const weeklyGas = Math.max(1, Math.round(gas * 2));
  const exitGas = Math.max(1, Math.round(gas * 2));
  const steps = [
    stepText(
      `Start a fresh wallet for this farm alone, write its seed phrase on paper, and fund it with the position capital plus about $${setupGas} of ${chain} gas money.${multi}`,
      `about $${setupGas} of gas to fund and approve`,
      '10 minutes',
    ),
    stepText(core, `$${capital} of capital held in the position, plus about $${Math.max(1, Math.round(gas))} of gas`, '15 minutes to set up'),
    stepText(second, 'no new capital beyond what the step names, plus about $' + Math.max(1, Math.round(gas)) + ' of gas', '10 minutes'),
    stepText(
      `Repeat one qualifying action every week for ${weeks} weeks: a deposit, a repayment, a swap or a vote, always from the same wallet`,
      `about $${weeklyGas} of gas a week`,
      '10 minutes a week',
    ),
    stepText(
      `Hold the position for at least ${hold} days without withdrawing, so the activity appears in several weekly snapshots and not as a one-day spike`,
      `the $${capital} stays in the position for the whole hold`,
      `${hold} days`,
    ),
    stepText(
      `Check ${p.name}'s own points or rewards page and its governance forum once a week, and log the wallet, the dates and every transaction hash in a farm log`,
      'nothing; reading is free, and never pay anyone to check for you',
      '5 minutes a week',
    ),
    stepText(
      `When a claim or the season's end comes, claim only from the link ${p.name} itself publishes, then unwind the position in two transactions a day apart`,
      `about $${exitGas} of gas to exit, and never a fee to claim`,
      '20 minutes',
    ),
  ];
  return { steps, costUsd: setupGas + weeklyGas * weeks + exitGas + Math.max(1, Math.round(gas)) * 2, weeks };
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const { byCategory, globalMedian } = categoryStats(snapshot, model);
  const watchlist = new Set(snapshot.watchlist);
  const scored = snapshot.protocols
    .filter(isRankable)
    .map((p) => {
      const v = impliedValue(p, snapshot.as_of, model, byCategory, globalMedian);
      const plan = farmPlan(p, v.age);
      return { p, v, plan };
    });
  scored.sort((a, b) => b.v.implied - a.v.implied || b.p.tvl_usd - a.p.tvl_usd || bySlugAsc(a.p.slug, b.p.slug));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    watchlist: watchlist.has(s.p.slug),
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    model: {
      category_multiple: s.v.multiple,
      category_peers: s.v.peers,
      category_median_ratio: s.v.medianRatio === null ? null : round4(s.v.medianRatio),
      growth_pct: s.v.growthPct,
      growth_multiplier: round4(s.v.growthMult),
      maturity_multiplier: round4(s.v.maturityMult),
      age_days: s.v.age,
    },
    farm_cost_usd: s.plan.costUsd,
    farm_weeks: s.plan.weeks,
    farm_steps: s.plan.steps,
  }));
}

/** The live-token protocols, by market cap, for the dashboard's comparables view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || bySlugAsc(a.slug, b.slug))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      ratio: p.tvl_usd > 0 ? round4(p.mcap_usd! / p.tvl_usd) : 0,
      change_7d: p.change_7d,
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const { stats, globalMedian } = categoryStats(snapshot, model);
  const live = liveRows(snapshot);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    stats: {
      protocols: snapshot.protocols.length,
      pre_token: snapshot.protocols.filter(isPreToken).length,
      live: snapshot.protocols.filter((p) => !isPreToken(p)).length,
      watchlist: snapshot.watchlist.length,
      board: board.length,
      early: board.filter((r) => !r.watchlist).length,
      global_median_ratio: round4(globalMedian),
      implied_total_usd: board.reduce((n, r) => n + r.implied_value_usd, 0),
    },
    categories: stats,
    rows: board.map((row) => ({
      rank: row.rank,
      slug: row.slug,
      name: row.name,
      category: row.category,
      chains: row.chains,
      tvl_usd: row.tvl_usd,
      change_7d: row.change_7d,
      listed_at: row.listed_at,
      age_days: row.age_days,
      watchlist: row.watchlist,
      category_multiple: row.model.category_multiple,
      category_peers: row.model.category_peers,
      growth_multiplier: row.model.growth_multiplier,
      maturity_multiplier: row.model.maturity_multiplier,
      implied_value_usd: row.implied_value_usd,
      farm_cost_usd: row.farm_cost_usd,
      farm_weeks: row.farm_weeks,
      farm_steps: row.farm_steps,
    })),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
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

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'a slug appears on the board twice';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `${r.slug} is not one of the snapshot's protocols`;
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

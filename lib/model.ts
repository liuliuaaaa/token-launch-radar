// Launch Field value model, peer-multiple-1.
//
// Implied value is this entry's estimate of what a token would be worth if the
// protocol's current record were priced like live-token peers in the same
// sealed snapshot. It is not a launch forecast and not a claim make.fun makes.
// "Records no token" means the snapshot has neither a CoinGecko id nor a symbol.
//
// Every ranked row uses the same function. No protocol name is special-cased.
//
//   M  median market-cap / TVL of live-token comps, each ratio clipped to
//      [0.03, 3]. Category median when that category has at least 4 comps;
//      otherwise the stated peer-family median (credit, capital, trading,
//      yield, rwa, infra, stake) when that family has at least 4; otherwise
//      the global median. Comps record a token and have positive market cap
//      and TVL. Bridge, canonical bridge, cross-chain bridge, liquid staking,
//      liquid restaking, restaked BTC, and CEX rows are left out. If this
//      protocol's TVL is more than 5x the
//      median TVL of the comps that set M, M is blended 50/50 with the global
//      median.
//   G  1 + clamp(change_7d, -50, +80) / 100 * 0.40. A missing change is 0.
//   A  0.80 + min(age_days, 1095) / 1095 * 0.30. A missing listing date uses
//      400 days. Age is whole days from listed_at to as_of.
//   B  1 + min(max(chain_count - 1, 0), 8) * 0.015.
//   formula = max(1, round(tvl_usd * M * G * A * B))
//
// Ranks follow that formula. When two formulas land on the same dollar, the
// later row (slug ascending on a tie) is lowered by $1, repeating until every
// implied value is its own positive integer. That tie-break is the same rule
// for every row.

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
  ratio_floor: number;
  ratio_cap: number;
  min_comps: number;
  size_blend_ratio: number;
  size_blend_weight: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  breadth_step: number;
  breadth_cap: number;
  snapshot_min_tvl_usd: number;
}

export const MODEL: ModelConstants = {
  ratio_floor: 0.03,
  ratio_cap: 3,
  min_comps: 4,
  size_blend_ratio: 5,
  size_blend_weight: 0.5,
  growth_weight: 0.4,
  growth_floor: -50,
  growth_cap: 80,
  maturity_floor: 0.8,
  maturity_range: 0.3,
  maturity_days: 1095,
  unknown_age_days: 400,
  breadth_step: 0.015,
  breadth_cap: 8,
  snapshot_min_tvl_usd: 5_000_000,
};

export const MODEL_VERSION = 'peer-multiple-1';

const FAMILY_OF: Record<string, string> = {
  Lending: 'credit',
  'Uncollateralized Lending': 'credit',
  CDP: 'credit',
  'CDP Manager': 'credit',
  'Collateral Markets': 'credit',
  'Collateral Management': 'credit',
  'Risk Curators': 'capital',
  'Onchain Capital Allocator': 'capital',
  'Yield Aggregator': 'capital',
  Indexes: 'capital',
  'Liquidity Manager': 'capital',
  Dexs: 'trading',
  Derivatives: 'trading',
  Options: 'trading',
  'Options Vault': 'trading',
  'Leveraged Farming': 'trading',
  'Prediction Market': 'trading',
  'OTC Marketplace': 'trading',
  'Interest Rate Derivatives': 'trading',
  Synthetics: 'trading',
  'NFT Marketplace': 'trading',
  Yield: 'yield',
  Farm: 'yield',
  'Basis Trading': 'yield',
  CeDeFi: 'yield',
  RWA: 'rwa',
  'Stablecoin Issuer': 'rwa',
  'Dual-Token Stablecoin': 'rwa',
  'Algo-Stables': 'rwa',
  'Stablecoin Wrapper': 'rwa',
  'Reserve Currency': 'rwa',
  Chain: 'infra',
  Payments: 'infra',
  Insurance: 'infra',
  Privacy: 'infra',
  'Crypto Card Issuer': 'infra',
  Launchpad: 'infra',
  'Token Locker': 'infra',
  'AI Agents': 'infra',
  'Decentralized AI': 'infra',
  DOR: 'infra',
  Restaking: 'stake',
  'Staking Pool': 'stake',
  'Anchor BTC': 'stake',
  'Decentralized BTC': 'stake',
  'Governance Incentives': 'stake',
};

const PRODUCT_CATEGORY = new Set([
  'Bridge',
  'Canonical Bridge',
  'Cross Chain Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const EXCHANGE_PREFIX = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSION_SUFFIX = /\s(?:V\d+(?:\.\d+)?|v\d+(?:\.\d+)?|\d+\.\d+)$/;
const PRODUCT_WORD = /\b(?:wrapped|staked|staking)\b/i;
const DAY_MS = 86_400_000;
const IMPLIED_CAP = 100_000_000_000_000;

export type MultipleSource = 'category' | 'family' | 'global';

interface Bucket {
  ratios: number[];
  tvls: number[];
}

export interface MultipleBook {
  global: number;
  global_n: number;
  global_median_tvl: number;
  category: Record<string, { median: number; n: number; median_tvl: number }>;
  family: Record<string, { median: number; n: number; median_tvl: number }>;
}

export interface FactorSet {
  multiple: number;
  unblended: number;
  multiple_source: MultipleSource;
  multiple_n: number;
  family: string | null;
  size_blended: boolean;
  peer_median_tvl: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  age_days: number | null;
  formula_usd: number;
  implied_value_usd: number;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  cohort: 'watchlist' | 'early';
  token_status: 'records-no-token';
  implied_value_usd: number;
  formula_usd: number;
  multiple: number;
  unblended_multiple: number;
  multiple_source: MultipleSource;
  multiple_n: number;
  family: string | null;
  size_blended: boolean;
  peer_median_tvl: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  farm_steps: string[];
}

export interface LiveComp {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  raw_ratio: number;
  clipped_ratio: number;
  change_7d: number | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model: ModelConstants;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_comp_size: number;
  global_multiple: number;
  rows: BoardRow[];
  live: LiveComp[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function median(values: number[]): number {
  if (values.length === 0) throw new SnapshotError('median of an empty list');
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function summarize(bucket: Bucket): { median: number; n: number; median_tvl: number } {
  return {
    median: round4(median(bucket.ratios)),
    n: bucket.ratios.length,
    median_tvl: Math.round(median(bucket.tvls)),
  };
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const end = Date.parse(`${asOf}T00:00:00Z`);
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(end) || !Number.isFinite(start)) return null;
  return Math.max(0, Math.floor((end - start) / DAY_MS));
}

export function recordsNoToken(protocol: SnapshotProtocol): boolean {
  return protocol.gecko_id === null && protocol.symbol === null;
}

/** Wrapped, staked, bridged, CEX, exchange-branded, or versioned products. */
export function isWrappedProduct(protocol: SnapshotProtocol): boolean {
  if (protocol.category !== null && PRODUCT_CATEGORY.has(protocol.category)) return true;
  if (VERSION_SUFFIX.test(protocol.name)) return true;
  if (PRODUCT_WORD.test(protocol.name)) return true;
  return EXCHANGE_PREFIX.some((prefix) => protocol.name.startsWith(prefix));
}

export function familyOf(category: string | null): string | null {
  if (category === null) return null;
  return FAMILY_OF[category] ?? null;
}

/**
 * A live comp records a token and has positive market cap and TVL.
 * Bridge, canonical bridge, cross-chain bridge, liquid staking, liquid
 * restaking, restaked BTC, and CEX rows are left out: those ratios price a
 * wrapped or custodial asset, not a protocol token. A versioned protocol
 * that has its own token (a "V2" name) still counts.
 */
function isLiveComp(protocol: SnapshotProtocol): boolean {
  if (recordsNoToken(protocol)) return false;
  if (protocol.category !== null && PRODUCT_CATEGORY.has(protocol.category)) return false;
  if (protocol.mcap_usd === null || protocol.mcap_usd <= 0) return false;
  if (protocol.tvl_usd <= 0) return false;
  return true;
}

export function clippedRatio(mcapUsd: number, tvlUsd: number, model: ModelConstants = MODEL): number {
  const raw = mcapUsd / tvlUsd;
  return Math.min(model.ratio_cap, Math.max(model.ratio_floor, raw));
}

export function buildMultipleBook(protocols: SnapshotProtocol[], model: ModelConstants = MODEL): { book: MultipleBook; live: LiveComp[] } {
  const byCategory: Record<string, Bucket> = {};
  const byFamily: Record<string, Bucket> = {};
  const ratios: number[] = [];
  const tvls: number[] = [];
  const live: LiveComp[] = [];

  for (const protocol of protocols) {
    if (!isLiveComp(protocol) || protocol.mcap_usd === null) continue;
    const clipped = clippedRatio(protocol.mcap_usd, protocol.tvl_usd, model);
    const category = protocol.category ?? 'Other';
    const catBucket = (byCategory[category] ??= { ratios: [], tvls: [] });
    catBucket.ratios.push(clipped);
    catBucket.tvls.push(protocol.tvl_usd);
    const family = familyOf(protocol.category);
    if (family !== null) {
      const famBucket = (byFamily[family] ??= { ratios: [], tvls: [] });
      famBucket.ratios.push(clipped);
      famBucket.tvls.push(protocol.tvl_usd);
    }
    ratios.push(clipped);
    tvls.push(protocol.tvl_usd);
    live.push({
      slug: protocol.slug,
      name: protocol.name,
      category: protocol.category,
      chains: protocol.chains,
      tvl_usd: protocol.tvl_usd,
      mcap_usd: protocol.mcap_usd,
      raw_ratio: round4(protocol.mcap_usd / protocol.tvl_usd),
      clipped_ratio: round4(clipped),
      change_7d: protocol.change_7d,
    });
  }

  if (ratios.length === 0) throw new SnapshotError('snapshot has no live-token comps with positive market cap and TVL');

  const category: MultipleBook['category'] = {};
  for (const [name, bucket] of Object.entries(byCategory)) category[name] = summarize(bucket);
  const family: MultipleBook['family'] = {};
  for (const [name, bucket] of Object.entries(byFamily)) family[name] = summarize(bucket);

  live.sort((a, b) => b.mcap_usd - a.mcap_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));

  return {
    book: {
      global: round4(median(ratios)),
      global_n: ratios.length,
      global_median_tvl: Math.round(median(tvls)),
      category,
      family,
    },
    live,
  };
}

interface ResolvedMultiple {
  multiple: number;
  unblended: number;
  source: MultipleSource;
  n: number;
  family: string | null;
  peer_median_tvl: number;
  size_blended: boolean;
}

export function resolveMultiple(protocol: SnapshotProtocol, book: MultipleBook, model: ModelConstants = MODEL): ResolvedMultiple {
  const categoryName = protocol.category ?? 'Other';
  const family = familyOf(protocol.category);
  let unblended = book.global;
  let source: MultipleSource = 'global';
  let n = book.global_n;
  let peerMedianTvl = book.global_median_tvl;

  const categoryRow = book.category[categoryName];
  if (categoryRow !== undefined && categoryRow.n >= model.min_comps) {
    unblended = categoryRow.median;
    source = 'category';
    n = categoryRow.n;
    peerMedianTvl = categoryRow.median_tvl;
  } else if (family !== null) {
    const familyRow = book.family[family];
    if (familyRow !== undefined && familyRow.n >= model.min_comps) {
      unblended = familyRow.median;
      source = 'family';
      n = familyRow.n;
      peerMedianTvl = familyRow.median_tvl;
    }
  }

  let multiple = unblended;
  let sizeBlended = false;
  if (source !== 'global' && peerMedianTvl > 0 && protocol.tvl_usd > model.size_blend_ratio * peerMedianTvl) {
    multiple = round4(unblended * (1 - model.size_blend_weight) + book.global * model.size_blend_weight);
    sizeBlended = multiple !== unblended;
  }

  return {
    multiple,
    unblended,
    source,
    n,
    family,
    peer_median_tvl: peerMedianTvl,
    size_blended: sizeBlended,
  };
}

export function scoreFactors(protocol: SnapshotProtocol, asOf: string, book: MultipleBook, model: ModelConstants = MODEL): FactorSet {
  const age = ageDays(asOf, protocol.listed_at);
  const picked = resolveMultiple(protocol, book, model);
  const rawGrowth = protocol.change_7d === null || !Number.isFinite(protocol.change_7d) ? 0 : protocol.change_7d;
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growth = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturity = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const extraChains = Math.min(Math.max(protocol.chains.length - 1, 0), model.breadth_cap);
  const breadth = 1 + extraChains * model.breadth_step;
  const formula = Math.max(1, Math.min(IMPLIED_CAP, Math.round(protocol.tvl_usd * picked.multiple * growth * maturity * breadth)));
  return {
    multiple: picked.multiple,
    unblended: picked.unblended,
    multiple_source: picked.source,
    multiple_n: picked.n,
    family: picked.family,
    size_blended: picked.size_blended,
    peer_median_tvl: picked.peer_median_tvl,
    growth_pct: growthPct,
    growth_multiplier: round4(growth),
    maturity_multiplier: round4(maturity),
    breadth_multiplier: round4(breadth),
    age_days: age,
    formula_usd: formula,
    implied_value_usd: formula,
  };
}

const CHEAP_FIRST = [
  'Solana',
  'Base',
  'Arbitrum',
  'Optimism',
  'Polygon',
  'Avalanche',
  'Sui',
  'Aptos',
  'Tron',
  'Ink',
  'Monad',
  'Unichain',
  'Scroll',
  'Linea',
  'Blast',
  'Stellar',
  'Flare',
  'Near',
  'TON',
  'Ripple',
];

const L2 = new Set([
  'Base',
  'Arbitrum',
  'Optimism',
  'Polygon',
  'Ink',
  'Monad',
  'Unichain',
  'Scroll',
  'Linea',
  'Blast',
  'Arbitrum Nova',
  'zkSync Era',
  'Mantle',
  'Mode',
  'Fraxtal',
  'World Chain',
  'Soneium',
  'Katana',
  'Robinhood Chain',
  'Plasma',
]);

const CHEAP_L1 = new Set(['Solana', 'Sui', 'Aptos', 'Tron', 'Avalanche', 'Stellar', 'Flare', 'Near', 'TON', 'Ripple', 'Algorand']);

interface FeeBand {
  chain: string;
  setup: string;
  tx: string;
  week: string;
}

export function venueFor(protocol: SnapshotProtocol): FeeBand {
  const listed = protocol.chains;
  let chain = listed[0] ?? 'its main chain';
  for (const preferred of CHEAP_FIRST) {
    if (listed.includes(preferred)) {
      chain = preferred;
      break;
    }
  }
  if (chain === 'Ethereum') {
    return { chain, setup: '$8-25 of ETH for gas', tx: '$2-12 of gas', week: '$4-15 of gas a week' };
  }
  if (chain === 'Bitcoin') {
    return { chain, setup: 'bitcoin fees, often $1-8', tx: 'often under $2', week: 'usually under $1 if a channel stays open' };
  }
  if (L2.has(chain)) {
    return { chain, setup: '$1-4 to put gas on the chain', tx: 'usually $0.05-0.80', week: 'about $0.40-2 a week' };
  }
  if (CHEAP_L1.has(chain)) {
    return { chain, setup: 'usually under $1 of native fees', tx: 'a few cents to about $0.50', week: 'usually under $1 a week' };
  }
  return { chain, setup: '$1-8 of native fees to get set up', tx: 'about $0.20-3 a transaction', week: 'about $1-4 a week' };
}

function capitalFor(tvlUsd: number): number {
  if (tvlUsd >= 1_000_000_000) return 200;
  if (tvlUsd >= 100_000_000) return 100;
  return 50;
}

function holdDays(age: number | null): number {
  if (age === null || age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

function chainPhrase(chains: string[]): string {
  if (chains.length === 0) return 'no chain is listed';
  const head = chains.slice(0, 4);
  const rest = chains.length - head.length;
  const joined = head.join(', ');
  return rest > 0 ? `${joined} and ${rest} more` : joined;
}

type Desk = 'credit' | 'vault' | 'dex' | 'deriv' | 'predict' | 'rwa' | 'yield' | 'insure' | 'stake' | 'pay' | 'other';

function deskOf(category: string | null): Desk {
  const text = (category ?? '').toLowerCase();
  if (text.includes('lend') || text.includes('cdp') || text.includes('collateral')) return 'credit';
  if (text.includes('curator') || text.includes('allocator') || text.includes('aggregator') || text.includes('index') || text.includes('liquidity manager')) return 'vault';
  if (text.includes('dex') || text.includes('otc')) return 'dex';
  if (text.includes('deriv') || text.includes('option') || text.includes('interest rate') || text.includes('perpetual') || text.includes('synthetic')) return 'deriv';
  if (text.includes('prediction')) return 'predict';
  if (text.includes('rwa') || text.includes('stable')) return 'rwa';
  if (text.includes('yield') || text.includes('farm') || text.includes('basis') || text.includes('cedefi')) return 'yield';
  if (text.includes('insurance')) return 'insure';
  if (text.includes('restak') || text.includes('staking pool') || text.includes('btc') || text.includes('governance')) return 'stake';
  if (text.includes('payment') || text === 'chain' || text.includes('card') || text.includes('privacy')) return 'pay';
  return 'other';
}

interface Actions {
  bring: string;
  open: string;
  second: string;
}

function actionsFor(protocol: SnapshotProtocol, capital: number, chain: string): Actions {
  const name = protocol.name;
  const desk = deskOf(protocol.category);
  if (desk === 'credit') {
    return {
      bring: `Move $${capital} of USDC, plus a little native gas, onto ${chain}.`,
      open: `On ${name}'s own app on ${chain}, supply that $${capital} into the main lending or CDP market and wait until the deposit receipt is in the same wallet.`,
      second: `If the app offers a borrow, borrow under 30% of the collateral and hold both sides. If it does not, withdraw a few dollars and supply them again so the account is more than one deposit.`,
    };
  }
  if (desk === 'vault') {
    return {
      bring: `Move $${capital} of the vault's listed deposit asset (usually USDC) onto ${chain}, with gas for two transactions.`,
      open: `In ${name} on ${chain}, open one clearly labelled vault, read its asset and any lock, and deposit $${capital}. Keep the vault shares in that wallet.`,
      second: `A week later, open the same vault and add a small top-up or confirm the share balance is unchanged, so the position spans two visits.`,
    };
  }
  if (desk === 'dex') {
    return {
      bring: `Bring about $${capital} split across the two sides of a major pair on ${chain} (USDC and the chain's gas asset is enough).`,
      open: `On ${name} on ${chain}, swap $10-20 so the wallet has a trade, then add the rest as liquidity in a major pool the app already lists.`,
      second: `Leave the liquidity in place. Skip brand-new pairs and any lock longer than the hold window.`,
    };
  }
  if (desk === 'deriv') {
    return {
      bring: `Move $${capital} of USDC or the listed margin asset onto ${chain}.`,
      open: `Deposit the $${capital} as margin on ${name} on ${chain} and open one small position that sits well inside the posted maintenance margin.`,
      second: `The next day, close or cut that position if you do not want price exposure, and leave the margin deposit sitting for the hold window.`,
    };
  }
  if (desk === 'predict') {
    return {
      bring: `Move $${capital} of USDC onto ${chain} and open ${name} from the app you reached yourself, not from a message.`,
      open: `Fund the account with $${capital} and take one small market position of a few dollars so the wallet is an active user.`,
      second: `Leave the remaining balance in the account and place one more trade or a resting order during the hold window.`,
    };
  }
  if (desk === 'rwa') {
    return {
      bring: `Move $${capital} of USDC or the cash asset the app lists onto ${chain}, after reading any eligibility note the app itself shows.`,
      open: `Mint or deposit $${capital} through ${name} on ${chain} and keep the receipt in the same wallet.`,
      second: `Do not redeem during the hold. Open the portfolio once and write down the receipt balance the app shows.`,
    };
  }
  if (desk === 'yield') {
    return {
      bring: `Move $${capital} of the vault's deposit asset onto ${chain}.`,
      open: `Deposit $${capital} into ${name}'s main yield or basis vault on ${chain} and keep the shares.`,
      second: `Leave it open. Skip leveraged or "boost" vaults whose payoff you cannot read off the app's own page.`,
    };
  }
  if (desk === 'insure') {
    return {
      bring: `Move $${capital} of USDC onto ${chain}.`,
      open: `Buy about $${capital} of cover on one market ${name} already lists on ${chain}, and keep the policy in the wallet.`,
      second: `Write down the policy id and expiry. Do not sell the cover before the hold ends.`,
    };
  }
  if (desk === 'stake') {
    return {
      bring: `Bring about $${capital} of the asset ${name} accepts, plus gas, onto ${chain}.`,
      open: `Stake or restake that amount through ${name} on ${chain} and keep the receipt or validator share in the same wallet.`,
      second: `Do not undelegate during the hold. If the app has an opt-in page of its own, use only that page.`,
    };
  }
  if (desk === 'pay') {
    return {
      bring: `Fund a wallet that can actually send on ${chain} with about $${capital} of the asset that chain uses.`,
      open: `Use ${name} on ${chain} for one real action: a transfer, a channel open, a mint, or a payment of a few dollars.`,
      second: `Keep a residual balance on ${chain} and repeat one small action later in the hold window.`,
    };
  }
  return {
    bring: `Move $${capital} of USDC, or the deposit asset the app lists, onto ${chain}, plus native gas.`,
    open: `Deposit $${capital} into ${name}'s main labelled product on ${chain} and keep the position open.`,
    second: `Make one further action (a small top-up, or a withdraw-and-redeposit) so the account is not a single transaction.`,
  };
}

function growthClause(change: number | null): string {
  if (change === null) return 'No seven-day TVL change is recorded, so there is no short-term move to chase';
  const printed = `${change > 0 ? '+' : ''}${change.toFixed(2)}%`;
  if (change >= 20) return `Seven-day TVL is ${printed}, a fast increase, so this size stays a probe rather than a chase of the spike`;
  if (change <= -15) return `Seven-day TVL is ${printed}, a drawdown, so do not add size to average down during the hold`;
  return `Seven-day TVL is ${printed}, a modest move, so the hold is about being present rather than timing it`;
}

function boundStep(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length > 600) {
    const clipped = flat.slice(0, 596).replace(/\s+\S*$/, '').trim();
    return clipped.length >= 20 ? clipped : flat.slice(0, 600);
  }
  if (flat.length < 20) return `${flat} Write the transaction id in a log.`;
  return flat;
}

/** Seven concrete steps. Cost and time are in every step. The same templates fill every protocol. */
export function farmSteps(protocol: SnapshotProtocol, age: number | null): string[] {
  const venue = venueFor(protocol);
  const capital = capitalFor(protocol.tvl_usd);
  const hold = holdDays(age);
  const actions = actionsFor(protocol, capital, venue.chain);
  const where = chainPhrase(protocol.chains);
  const ageNote = age === null ? 'No listing date is recorded, so the hold uses the longer window' : `It has been listed ${age} days, which sets the hold`;
  const lines = [
    `Create a new wallet you will use only for this position, enable ${venue.chain}, and write the address down before sending funds. The snapshot lists ${where}. Cost: ${venue.setup}. Time: about 15 minutes.`,
    `${actions.bring} The $${capital} is sized off TVL: $50 under $100M, $100 from $100M to $1B, $200 above $1B. Cost: that capital stays yours, plus ${venue.setup} if gas is not there yet. Time: 15 to 40 minutes if you bridge, otherwise about 15 minutes.`,
    `${actions.open} Cost: $${capital} of capital and ${venue.tx}. Time: about 15 minutes.`,
    `${actions.second} Cost: ${venue.tx}. Time: about 10 minutes.`,
    `Leave the position in that wallet for ${hold} days. ${ageNote}. ${growthClause(protocol.change_7d)}. Cost: the $${capital} stays deployed, and contract and market risk stay with you. Time: ${hold} days.`,
    `Once a week, open the same official app on ${venue.chain} and do one small action that fits the product (a top-up, a repayment, a swap, or a vote the app itself shows). Cost: ${venue.week}. Time: about 10 minutes a week.`,
    `On ${protocol.name}'s own app, look for any seasons or quests page and open it only from a link that app publishes. Log the wallet, the dates, and the transaction ids. Do not pay anyone who messages you to claim. Cost: nothing to check. Time: about 15 minutes.`,
  ];
  return lines.map(boundStep);
}

function byFormulaThenSlug(a: { formula_usd: number; slug: string }, b: { formula_usd: number; slug: string }): number {
  if (b.formula_usd !== a.formula_usd) return b.formula_usd - a.formula_usd;
  if (a.slug < b.slug) return -1;
  if (a.slug > b.slug) return 1;
  return 0;
}

/** Lower later ties by $1 until every implied value is a distinct positive integer. */
export function separateTies<T extends { slug: string; formula_usd: number; implied_value_usd: number }>(rows: T[]): void {
  let ceiling = Number.POSITIVE_INFINITY;
  for (const row of rows) {
    let value = row.formula_usd;
    if (value >= ceiling) value = ceiling - 1;
    if (!Number.isSafeInteger(value) || value < 1 || value > IMPLIED_CAP) {
      throw new SnapshotError(`implied value for ${row.slug} collapsed to ${value}`);
    }
    row.implied_value_usd = value;
    ceiling = value;
  }
}

function isEarly(protocol: SnapshotProtocol, floorUsd: number, model: ModelConstants): boolean {
  return (
    recordsNoToken(protocol) &&
    protocol.tvl_usd >= model.snapshot_min_tvl_usd &&
    protocol.tvl_usd < floorUsd &&
    !isWrappedProduct(protocol)
  );
}

export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; book: MultipleBook; live: LiveComp[] } {
  const { book, live } = buildMultipleBook(snapshot.protocols, model);
  const bySlug = new Map(snapshot.protocols.map((protocol) => [protocol.slug, protocol]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const protocol = bySlug.get(slug);
    if (protocol !== undefined) chosen.set(slug, protocol);
  }
  for (const protocol of snapshot.protocols) {
    if (chosen.has(protocol.slug)) continue;
    if (isEarly(protocol, snapshot.floor_usd, model)) chosen.set(protocol.slug, protocol);
  }

  const watch = new Set(snapshot.watchlist);
  const scored = [...chosen.values()].map((protocol) => {
    const factors = scoreFactors(protocol, snapshot.as_of, book, model);
    return { protocol, factors };
  });
  scored.sort((a, b) => byFormulaThenSlug(
    { formula_usd: a.factors.formula_usd, slug: a.protocol.slug },
    { formula_usd: b.factors.formula_usd, slug: b.protocol.slug },
  ));

  const board: BoardRow[] = scored.map((item) => ({
    rank: 0,
    slug: item.protocol.slug,
    name: item.protocol.name,
    category: item.protocol.category,
    chains: item.protocol.chains,
    tvl_usd: item.protocol.tvl_usd,
    change_7d: item.protocol.change_7d,
    listed_at: item.protocol.listed_at,
    age_days: item.factors.age_days,
    cohort: watch.has(item.protocol.slug) ? 'watchlist' : 'early',
    token_status: 'records-no-token',
    implied_value_usd: item.factors.formula_usd,
    formula_usd: item.factors.formula_usd,
    multiple: item.factors.multiple,
    unblended_multiple: item.factors.unblended,
    multiple_source: item.factors.multiple_source,
    multiple_n: item.factors.multiple_n,
    family: item.factors.family,
    size_blended: item.factors.size_blended,
    peer_median_tvl: item.factors.peer_median_tvl,
    growth_multiplier: item.factors.growth_multiplier,
    maturity_multiplier: item.factors.maturity_multiplier,
    breadth_multiplier: item.factors.breadth_multiplier,
    farm_steps: farmSteps(item.protocol, item.factors.age_days),
  }));
  separateTies(board);
  board.forEach((row, index) => {
    row.rank = index + 1;
  });
  return { board, book, live };
}

export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const { board, book, live } = buildBoard(snapshot, model);
  const early = board.filter((row) => row.cohort === 'early').length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_comp_size: live.length,
    global_multiple: book.global,
    rows: board,
    live: live.slice(0, 40),
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not an object');
  const doc = raw as Record<string, unknown>;
  if (typeof doc.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(doc.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof doc.source !== 'string' || doc.source.length === 0) throw new SnapshotError('snapshot.json has no source');
  if (typeof doc.floor_usd !== 'number' || !Number.isSafeInteger(doc.floor_usd) || doc.floor_usd <= 0) {
    throw new SnapshotError('snapshot.json has no floor_usd');
  }
  if (!Array.isArray(doc.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(doc.watchlist) || doc.watchlist.some((slug) => typeof slug !== 'string')) {
    throw new SnapshotError('snapshot.json has no watchlist of slugs');
  }
  const protocols = doc.protocols.map((value, index) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new SnapshotError(`protocol ${index} is not an object`);
    }
    const protocol = value as Record<string, unknown>;
    if (typeof protocol.slug !== 'string' || protocol.slug.trim() === '' || /\s/.test(protocol.slug)) {
      throw new SnapshotError(`protocol ${index} has a bad slug`);
    }
    if (typeof protocol.name !== 'string' || protocol.name.trim() === '') throw new SnapshotError(`protocol ${index} has no name`);
    if (typeof protocol.tvl_usd !== 'number' || !Number.isFinite(protocol.tvl_usd)) throw new SnapshotError(`protocol ${index} has no TVL`);
    return {
      slug: protocol.slug,
      name: protocol.name,
      category: typeof protocol.category === 'string' ? protocol.category : null,
      chains: Array.isArray(protocol.chains) ? protocol.chains.filter((chain): chain is string => typeof chain === 'string') : [],
      tvl_usd: protocol.tvl_usd,
      change_7d: typeof protocol.change_7d === 'number' && Number.isFinite(protocol.change_7d) ? protocol.change_7d : null,
      mcap_usd: typeof protocol.mcap_usd === 'number' && Number.isFinite(protocol.mcap_usd) ? protocol.mcap_usd : null,
      listed_at: typeof protocol.listed_at === 'string' ? protocol.listed_at : null,
      gecko_id: typeof protocol.gecko_id === 'string' ? protocol.gecko_id : null,
      symbol: typeof protocol.symbol === 'string' ? protocol.symbol : null,
    };
  });
  return {
    as_of: doc.as_of,
    source: doc.source,
    floor_usd: doc.floor_usd,
    protocols,
    watchlist: doc.watchlist as string[],
  };
}

/** A reason the gate would refuse this board, or null when it holds. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows; need 100 to 4000`;
  const known = new Set(snapshot.protocols.map((protocol) => protocol.slug));
  const seen = new Set<string>();
  for (const row of board) {
    if (seen.has(row.slug)) return `slug ${row.slug} is repeated`;
    seen.add(row.slug);
    if (!known.has(row.slug)) return `${row.slug} is not in the snapshot`;
    if (row.name.trim() === '') return `${row.slug} has an empty name`;
    if (!Number.isSafeInteger(row.rank) || row.rank < 1) return `${row.slug} has rank ${row.rank}`;
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd < 1 || row.implied_value_usd > IMPLIED_CAP) {
      return `${row.slug} has implied value ${row.implied_value_usd}`;
    }
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `${row.slug} has ${row.farm_steps.length} farm steps`;
    for (const step of row.farm_steps) {
      const trimmed = step.trim();
      if (trimmed.length < 20 || trimmed.length > 600) return `${row.slug} has a farm step of ${trimmed.length} characters`;
    }
  }
  const missing = snapshot.watchlist.filter((slug) => !seen.has(slug));
  if (missing.length > 0) return `missing ${missing.length} watchlist slugs, including ${missing.slice(0, 5).join(', ')}`;
  const outside = board.filter((row) => !snapshot.watchlist.includes(row.slug)).length;
  if (outside < 60) return `only ${outside} rows sit outside the watchlist`;
  const ranks = board.map((row) => row.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `ranks are not 1..N at position ${i + 1}`;
  const ordered = board.slice().sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < ordered.length; i++) {
    const prev = ordered[i - 1]!;
    const curr = ordered[i]!;
    if (curr.implied_value_usd > prev.implied_value_usd) return `rank ${curr.rank} is worth more than rank ${prev.rank}`;
    if (curr.implied_value_usd === prev.implied_value_usd) return `rank ${curr.rank} ties rank ${prev.rank} at $${curr.implied_value_usd}`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

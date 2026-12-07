// Token Launch Radar — value model + farm-step engine.
//
// Everything here is derived from the snapshot itself at runtime:
//   implied_value_usd = TVL x R_category x G x A x B
//   R_category = median mcap/TVL of tokenized protocols in the same category
//                (fallback: the global median across all tokenized protocols),
//                clamped to [0.02, 2.0]. Categories with few tokenized
//                comparables are shrunk toward the global median (pseudo-count
//                3): a single $12M protocol must not set the price for a
//                $2.7B one. R = (n*median_cat + 3*global) / (n + 3), then clamped.
//   G = growth factor from the 7-day TVL change (percent units), [0.85, 1.25].
//   A = age premium: the longer a protocol has run with no token on record,
//       the more "overdue" it is, capped at 3 years.
//   B = breadth factor from the number of chains, 1 + 0.05 * ln(chains).
//
// A protocol "records no token" when the snapshot lists no market cap, no
// symbol and no CoinGecko id for it (all three null). Entries that carry a
// symbol but no market cap of their own (e.g. aave-v3 / AAVE) are versions
// of a protocol whose token already trades, so they are not pre-token.
// The calibration set is the tokenized protocols with a positive market cap
// (a zero market cap is not a market price).

export interface Protocol {
  slug: string;
  name: string;
  category: string;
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
  protocols: Protocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_years: number;
  watchlist: boolean;
  ratio: number;
  ratio_raw: number;
  ratio_n: number;
  growth: number;
  age_factor: number;
  breadth_factor: number;
}

export interface LaunchedRef {
  slug: string;
  name: string;
  category: string;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
}

export interface RadarStats {
  as_of: string;
  pre_token: number;
  watchlist: number;
  watchlist_tvl_usd: number;
  median_ratio: number;
  top_implied_usd: number;
}

export interface RadarResult {
  rows: BoardRow[];
  launched: LaunchedRef[];
  stats: RadarStats;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

export function round(value: number, places: number): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/** Whole years between a listing date and the snapshot date; null -> 0. */
export function ageYears(listedAt: string | null, asOf: string): number {
  if (!listedAt) return 0;
  const start = Date.parse(listedAt);
  const end = Date.parse(asOf);
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return 0;
  return (end - start) / (365.25 * 24 * 60 * 60 * 1000);
}

/** Growth factor. change_7d arrives as a fraction (e.g. -0.0399 = -3.99%). */
export function growthFactor(change7d: number | null): number {
  if (change7d === null || Number.isNaN(change7d)) return 1;
  const pct = change7d * 100;
  return 1 + (clamp(pct, -30, 50) / 100) * 0.5;
}

export function ageFactor(years: number): number {
  return 1 + 0.08 * Math.min(years, 3);
}

export function breadthFactor(chainCount: number): number {
  return 1 + 0.05 * Math.log(Math.max(1, chainCount));
}

// ---------------------------------------------------------------------------
// Farm-step engine: deterministic templates keyed by (category, chain, tier).
// Nothing here names a specific protocol; the protocol name is slotted in.

interface ChainProfile {
  gas: string;
}

const CHAIN_PROFILES: Record<string, ChainProfile> = {
  Ethereum: { gas: '$3–$15' },
  Solana: { gas: '~$0.01' },
  Base: { gas: '$0.05–$1' },
  Arbitrum: { gas: '$0.05–$1' },
  Optimism: { gas: '$0.05–$1' },
  Unichain: { gas: '$0.05–$1' },
  Binance: { gas: '$0.10–$0.50' },
  Polygon: { gas: '$0.01–$0.10' },
  Avalanche: { gas: '$0.20–$1' },
  Bitcoin: { gas: '$1–$5' },
  Tron: { gas: '~$0.30–$1' },
  Sui: { gas: '~$0.01–$0.05' },
  Aptos: { gas: '~$0.01–$0.05' },
  Berachain: { gas: '$0.05–$1' },
  Hyperliquid: { gas: '~$0.01–$0.10' },
  'Hyperliquid L1': { gas: '~$0.01–$0.10' },
  Sei: { gas: '~$0.01–$0.05' },
  Starknet: { gas: '$0.10–$1' },
  Linea: { gas: '$0.05–$1' },
  Scroll: { gas: '$0.05–$1' },
  'zkSync Era': { gas: '$0.10–$1' },
  Blast: { gas: '$0.05–$1' },
  Mantle: { gas: '$0.05–$1' },
  Sonic: { gas: '$0.05–$0.50' },
  TON: { gas: '~$0.01–$0.10' },
  Near: { gas: '~$0.01' },
  Cardano: { gas: '~$0.10–$0.30' },
  Cosmos: { gas: '~$0.01–$0.10' },
};

const DEFAULT_CHAIN: ChainProfile = { gas: '$0.05–$2' };

interface CategoryPlay {
  core1: string;
  core2: string;
}

// {N} = protocol name, {A} = test amount, {C} = chain.
const CATEGORY_PLAY: Record<string, CategoryPlay> = {
  Dexs: {
    core1: 'Swap a small amount through {N} and add liquidity to one of its pools with {A}',
    core2: 'Route a second swap through {N} or add liquidity to a different pool on {N}',
  },
  Lending: {
    core1: 'Supply {A} of collateral to {N} and leave it earning for at least a week',
    core2: 'Borrow a small amount against the supplied collateral on {N} and repay it the same week',
  },
  'Liquid Staking': {
    core1: 'Stake {A} through {N} and hold the liquid staking receipt it issues',
    core2: 'Use the staking receipt from {N} as collateral or in a liquidity pool elsewhere',
  },
  'Liquid Restaking': {
    core1: 'Restake {A} of liquid staking tokens through {N}',
    core2: 'Deposit a second restaking position on {N} on a different underlying asset',
  },
  Restaking: {
    core1: 'Restake {A} through {N} and delegate it to one of its operators',
    core2: 'Add a second restaking position on {N} with a different operator or asset',
  },
  'Restaked BTC': {
    core1: 'Restake {A} of BTC through {N}',
    core2: 'Try a second restaking vault on {N} with a different BTC wrapper',
  },
  Bridge: {
    core1: 'Bridge {A} across chains with {N} and confirm it arrives on the destination chain',
    core2: 'Bridge a second, different asset with {N} in the opposite direction',
  },
  'Canonical Bridge': {
    core1: 'Bridge {A} into the chain through {N} and use the bridged asset once on arrival',
    core2: 'Bridge {A} back out through {N} and note the round-trip time and fee',
  },
  'Cross Chain Bridge': {
    core1: 'Bridge {A} between two chains with {N} and check the arrival time',
    core2: 'Bridge a second asset pair with {N} on a different route',
  },
  CEX: {
    core1: 'Create an account on {N}, complete its verification, and deposit {A}',
    core2: 'Place a small spot trade on {N} and withdraw part of the balance to your own wallet',
  },
  'Risk Curators': {
    core1: 'Deposit {A} into a curated vault on {N}',
    core2: 'Allocate a second deposit on {N} to a vault with a different risk profile',
  },
  'Onchain Capital Allocator': {
    core1: 'Allocate {A} through one of {N}\u2019s strategies or vaults',
    core2: 'Move part of the allocation on {N} to a second strategy after two weeks',
  },
  RWA: {
    core1: 'Mint or buy {A} of the tokenized real-world asset offered by {N}',
    core2: 'Redeem a small part of the {N} position to confirm the redemption path works',
  },
  Yield: {
    core1: 'Deposit {A} into the highest-yield vault on {N}',
    core2: 'Compound the yield on {N} once a week instead of withdrawing it',
  },
  'Yield Aggregator': {
    core1: 'Deposit {A} into an auto-compounding vault on {N}',
    core2: 'Move the deposit on {N} to a different vault when its yield drops for two weeks',
  },
  Derivatives: {
    core1: 'Open a small leveraged position of {A} on {N} with low leverage',
    core2: 'Close the {N} position and open a second one in the opposite direction',
  },
  'Basis Trading': {
    core1: 'Enter a small basis position of {A} on {N}',
    core2: 'Roll the basis position on {N} into the next funding period',
  },
  CDP: {
    core1: 'Lock {A} of collateral in {N} and mint a small amount of its stablecoin',
    core2: 'Repay part of the {N} debt and adjust the collateral ratio once',
  },
  'CDP Manager': {
    core1: 'Open a managed CDP on {N} with {A} of collateral',
    core2: 'Rebalance the {N} position once when the collateral ratio moves',
  },
  'Staking Pool': {
    core1: 'Stake {A} in a pool on {N}',
    core2: 'Claim the staking rewards on {N} and restake them once',
  },
  'Liquidity Manager': {
    core1: 'Deposit {A} into a managed liquidity position on {N}',
    core2: 'Rebalance the {N} liquidity position once after a week of fees',
  },
  Chain: {
    core1: 'Bridge {A} onto the chain behind {N} and make one native transaction there',
    core2: 'Use one native app on the {N} chain with a second small transaction',
  },
  Launchpad: {
    core1: 'Stake or lock {A} on {N} to qualify for its next token sale',
    core2: 'Join a second sale or allocation round on {N} when one opens',
  },
  Synthetics: {
    core1: 'Mint {A} of a synthetic asset on {N}',
    core2: 'Trade the synthetic position on {N} once and close it the same week',
  },
  Indexes: {
    core1: 'Buy {A} of an index product on {N}',
    core2: 'Rebalance or add to the {N} index position once a month',
  },
  Farm: {
    core1: 'Deposit {A} into a farm on {N} and start earning its rewards',
    core2: 'Harvest the farm rewards on {N} and compound them once',
  },
  'Leveraged Farming': {
    core1: 'Open a small leveraged farm of {A} on {N} at the lowest leverage offered',
    core2: 'Close and reopen the leveraged farm on {N} once to refresh the position',
  },
  Options: {
    core1: 'Buy a small call or put option of {A} notional on {N}',
    core2: 'Sell or close the option on {N} before expiry and note the outcome',
  },
  'Options Vault': {
    core1: 'Deposit {A} into an options vault on {N}',
    core2: 'Roll the options vault position on {N} into the next epoch',
  },
  'Interest Rate Derivatives': {
    core1: 'Trade {A} of interest-rate exposure on {N}',
    core2: 'Close the rate position on {N} after one funding cycle',
  },
  Payments: {
    core1: 'Send a payment of {A} through {N} to your own second wallet',
    core2: 'Pay for a small real purchase or invoice through {N}',
  },
  'Prediction Market': {
    core1: 'Place a small prediction of {A} on {N} on a market you follow',
    core2: 'Trade out of the {N} prediction early once, win or lose',
  },
  Insurance: {
    core1: 'Buy {A} of cover on {N} for a protocol you already use',
    core2: 'Renew or extend the cover on {N} once before it lapses',
  },
  'Algo-Stables': {
    core1: 'Mint {A} of the algorithmic stablecoin on {N}',
    core2: 'Redeem part of the {N} stablecoin to test the peg mechanism',
  },
  'Dual-Token Stablecoin': {
    core1: 'Mint {A} of the stablecoin on {N} against collateral',
    core2: 'Redeem a small amount of the {N} stablecoin to confirm the exit works',
  },
  'Stablecoin Issuer': {
    core1: 'Mint {A} of the stablecoin issued by {N}',
    core2: 'Redeem part of the {N} stablecoin back to collateral',
  },
  'Stablecoin Wrapper': {
    core1: 'Wrap {A} into the wrapped stablecoin on {N}',
    core2: 'Unwrap a small amount on {N} to confirm the round trip',
  },
  'Token Locker': {
    core1: 'Lock {A} of tokens in a locker on {N}',
    core2: 'Extend the lock on {N} once or create a second smaller lock',
  },
  'Crypto Card Issuer': {
    core1: 'Order the card from {N} and load it with {A}',
    core2: 'Spend a small amount with the {N} card and check the statement',
  },
  'OTC Marketplace': {
    core1: 'List a small OTC offer of {A} on {N}',
    core2: 'Complete one small OTC trade on {N} and leave feedback',
  },
  Privacy: {
    core1: 'Make one private transaction of {A} through {N}',
    core2: 'Use a second privacy feature on {N} a week later',
  },
  'Governance Incentives': {
    core1: 'Stake {A} to vote on {N} governance',
    core2: 'Vote on a second proposal on {N} in the following cycle',
  },
  'Collateral Markets': {
    core1: 'Supply {A} of collateral to a market on {N}',
    core2: 'Borrow a small amount on {N} and repay it within a week',
  },
  'Reserve Currency': {
    core1: 'Buy {A} of the reserve asset on {N}',
    core2: 'Stake or bond the reserve asset on {N} once',
  },
  'Uncollateralized Lending': {
    core1: 'Complete the credit check on {N} and borrow a small amount of {A}',
    core2: 'Repay the {N} loan early and note the interest charged',
  },
  CeDeFi: {
    core1: 'Deposit {A} into a CeDeFi product on {N}',
    core2: 'Withdraw a small part of the {N} deposit to test the exit',
  },
  'Anchor BTC': {
    core1: 'Deposit {A} of BTC into {N}',
    core2: 'Use the BTC receipt from {N} in one DeFi position',
  },
  'Decentralized BTC': {
    core1: 'Mint {A} of decentralized BTC through {N}',
    core2: 'Redeem a small amount of BTC through {N} to confirm the peg',
  },
};

const DEFAULT_PLAY: CategoryPlay = {
  core1: 'Use the main feature of {N} with {A} and confirm the transaction settles',
  core2: 'Repeat the core action on {N} a second time with a different amount or asset',
};

function tierOf(tvlUsd: number): { label: string; amount: string } {
  if (tvlUsd >= 1_000_000_000) return { label: 'large', amount: 'about $100' };
  if (tvlUsd >= 100_000_000) return { label: 'established', amount: 'about $50' };
  if (tvlUsd >= 50_000_000) return { label: 'watchlist-scale', amount: 'about $50' };
  return { label: 'early', amount: '$25–$50' };
}

function fill(template: string, name: string, amount: string, chain: string): string {
  return template.replaceAll('{N}', name).replaceAll('{A}', amount).replaceAll('{C}', chain);
}

export function farmSteps(protocol: Protocol): string[] {
  const chain = protocol.chains[0] ?? 'Ethereum';
  const profile = CHAIN_PROFILES[chain] ?? DEFAULT_CHAIN;
  const play = CATEGORY_PLAY[protocol.category] ?? DEFAULT_PLAY;
  const tier = tierOf(protocol.tvl_usd);
  const name = protocol.name;
  const gas = profile.gas;
  const steps = [
    `Set up a fresh wallet on ${chain} for ${name} and bridge in ${tier.amount} as a test amount first; each transaction costs about ${gas} in gas, and the setup takes about 10 minutes.`,
    `${fill(play.core1, name, tier.amount, chain)} on ${chain}; keep the position small enough to exit in one transaction (about ${gas} gas) and allow about 15 minutes.`,
    `${fill(play.core2, name, tier.amount, chain)} once a week for four weeks, topping up only from the same test budget; each round costs about ${gas} in gas and takes about 10 minutes.`,
    `Check ${name}\u2019s points, quests, or rewards page every week and note any new campaign within a day of it appearing; this takes about 5 minutes a week and costs nothing but attention.`,
    `Before adding more than the test amount, confirm the exit path works by withdrawing a small sum from ${name} first, then revoke any unused token approvals and keep a record of every transaction hash; allow about 10 minutes.`,
  ];
  return steps;
}

// ---------------------------------------------------------------------------
// Board construction.

export function buildRadar(snapshot: Snapshot): RadarResult {
  const asOf = snapshot.as_of;
  const watchlist = new Set(snapshot.watchlist);

  const preToken = snapshot.protocols.filter(
    (p) => p.mcap_usd === null && p.symbol === null && p.gecko_id === null,
  );
  const tokenized = snapshot.protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );

  // Median mcap/TVL per category, from tokenized protocols only.
  const byCategory = new Map<string, number[]>();
  const allRatios: number[] = [];
  for (const p of tokenized) {
    const ratio = (p.mcap_usd as number) / p.tvl_usd;
    allRatios.push(ratio);
    const list = byCategory.get(p.category) ?? [];
    list.push(ratio);
    byCategory.set(p.category, list);
  }
  const globalMedian = median(allRatios);
  const medianByCategory = new Map<string, number>();
  for (const [category, ratios] of byCategory) {
    medianByCategory.set(category, median(ratios));
  }

  const scored = preToken.map((p) => {
    const catMedian = medianByCategory.get(p.category);
    const n = catMedian === undefined ? 0 : (byCategory.get(p.category) ?? []).length;
    const rawRatio = catMedian === undefined ? globalMedian : catMedian;
    const raw =
      catMedian === undefined
        ? globalMedian
        : (n * catMedian + 3 * globalMedian) / (n + 3);
    const ratio = clamp(raw, 0.02, 2.0);
    const years = ageYears(p.listed_at, asOf);
    const g = growthFactor(p.change_7d);
    const a = ageFactor(years);
    const b = breadthFactor(p.chains.length);
    const implied = Math.round(p.tvl_usd * ratio * g * a * b);
    return { protocol: p, ratio, rawRatio, ratioN: n, years, g, a, b, implied };
  });

  scored.sort((x, y) => {
    if (y.implied !== x.implied) return y.implied - x.implied;
    if (y.protocol.tvl_usd !== x.protocol.tvl_usd) return y.protocol.tvl_usd - x.protocol.tvl_usd;
    return x.protocol.slug < y.protocol.slug ? -1 : x.protocol.slug > y.protocol.slug ? 1 : 0;
  });

  // Strictly decreasing implied values (ties broken by a 1-dollar step down).
  let previous = Number.POSITIVE_INFINITY;
  const rows: BoardRow[] = scored.map((entry, index) => {
    let value = entry.implied;
    if (value >= previous) value = previous - 1;
    if (value < 1) value = 1;
    previous = value;
    const p = entry.protocol;
    return {
      slug: p.slug,
      name: p.name,
      rank: index + 1,
      implied_value_usd: value,
      farm_steps: farmSteps(p),
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      age_years: round(entry.years, 2),
      watchlist: watchlist.has(p.slug),
      ratio: round(entry.ratio, 4),
      ratio_raw: round(entry.rawRatio, 4),
      ratio_n: entry.ratioN,
      growth: round(entry.g, 3),
      age_factor: round(entry.a, 3),
      breadth_factor: round(entry.b, 3),
    };
  });

  const launched: LaunchedRef[] = tokenized
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd as number,
      ratio: round((p.mcap_usd as number) / p.tvl_usd, 4),
    }))
    .sort((x, y) => y.mcap_usd - x.mcap_usd);

  const watchlistTvl = preToken
    .filter((p) => watchlist.has(p.slug))
    .reduce((sum, p) => sum + p.tvl_usd, 0);

  return {
    rows,
    launched,
    stats: {
      as_of: asOf,
      pre_token: preToken.length,
      watchlist: snapshot.watchlist.length,
      watchlist_tvl_usd: watchlistTvl,
      median_ratio: round(globalMedian, 3),
      top_implied_usd: rows.length > 0 ? rows[0].implied_value_usd : 0,
    },
  };
}

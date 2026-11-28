[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/c/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/liuliuaaaa/token-launch-radar/rank.svg)](https://make.fun/c/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/liuliuaaaa/token-launch-radar/reward.svg)](https://make.fun/c/token-radar-01)

# Launch Field

A token-radar-01 entry. It reads the sealed DefiLlama snapshot, ranks protocols
that record no token by an implied value, and writes an offline dashboard with
a farm plan for every row.

Implied value is this entry's own model of what a token would be worth if the
protocol's current record were priced like live-token peers. It is not a
prediction that a token will launch, and it is not a claim by make.fun. A
protocol "records no token" when the snapshot has no CoinGecko id and no
symbol. That is the index's record, not proof that no token exists.

## Value model `peer-multiple-1`

Live-token protocols with positive market cap and TVL each give a
market-cap-to-TVL ratio clipped to 0.03–3. Bridge, canonical bridge,
cross-chain bridge, liquid staking, liquid restaking, restaked BTC, and CEX
rows are left out of the multiple, because those ratios price a wrapped or
custodial asset. A versioned protocol that has its own token still counts.

- **M** is the median of those ratios in the protocol's DefiLlama category when
  the category has at least four comps. Otherwise it is the median of a stated
  peer family (credit, capital, trading, yield, rwa, infra, stake) when that
  family has at least four comps. Otherwise it is the global median. If the
  protocol's TVL is more than five times the median TVL of the comps that set
  M, M is blended 50/50 with the global median.
- **G** is `1 + clamp(seven-day TVL change, -50%, +80%) × 0.40`. A missing
  change counts as zero.
- **A** is 0.80 plus up to 0.30 by days since listing, capped at 1,095 days. A
  missing listing date uses 400 days.
- **B** is `1 + 0.015` for each chain past the first, counting at most eight
  extra chains.

    implied = max(1, round(TVL × M × G × A × B))

The same function scores every row. No protocol name is special-cased. When two
formulas round to the same dollar, the later row (slug ascending on a tie) is
lowered by $1 until every implied value is its own positive integer.

Protocols whose token already trades stay in a comps table and are not mixed
into the ranks. The board covers every official watchlist slug, then adds every
other snapshot protocol that records no token, sits below the $50M floor and at
or above $5M TVL, and is not a wrapped, staked, bridged, CEX, or versioned
product. No slug is invented.

Farm steps name a chain, a capital size, a hold window, and a cost and a time.
They do not invent a points program the snapshot does not show.

## Run

Node 22.18 or newer. Nothing to install.

    mkdir -p out
    MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json

That writes `out/board.json`, `out/data.js`, and `out/dashboard/`. Open
`out/dashboard/index.html` in a browser. The page loads `../data.js` and does
not use the network.

Place three screenshots in `screenshots/` (the board, a protocol detail, and a
filtered view), then run the same command again so `out/dossier.json` is
written from `vendor/makefun-board.ts`.

## License

MIT. See [LICENSE](LICENSE).

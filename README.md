# Token Launch Radar

A radar for token launches that have not happened yet: every protocol in the
snapshot that records no token, ranked by an implied value derived from the
snapshot's own figures.

## Run

```sh
node main.ts --input /path/to/snapshot.json
```

Output goes to `MAKEFUN_OUTPUT_DIR` (default `/output`): `board.json`,
`data.js`, `dashboard/`, `screenshots/`, `dossier.json`. Two runs write
identical bytes. Node 22+, standard library only, no network.

## Model

```
implied_value_usd = TVL x R_category x G x A x B
```

- `R_category` — median mcap/TVL of tokenized protocols in the same category
  in the snapshot (fallback: the global median across tokenized protocols),
  shrunk toward the global median when a category has few tokenized
  comparables (pseudo-count 3), clamped to [0.02, 2.0].
- `G` — growth factor from the 7-day TVL change, [0.85, 1.25].
- `A` — age premium: longer running with no token on record, capped at 3 years.
- `B` — breadth factor from the number of chains.

The board carries all 342 pre-token protocols (40 on the watchlist plus 302
below the $50M floor). Protocols whose token already trades are not on the
board; they appear in the dashboard as a separate "Already launched" reference
table with their actual market caps. Each board row carries a 5-step farm
plan with concrete actions, gas costs, and time estimates.

## Data

Snapshot: DefiLlama protocols, fetched 2026-11-14, `as_of` 2026-11-14.
Implied values are this entry's claim, not make.fun's.

# Token Radar

![make.fun bounty](https://make.fun/badge/token-radar-01.svg)
![rank](https://make.fun/badge/token-radar-01/sore-gustian/makefun-token-radar/rank.svg)
![reward](https://make.fun/badge/token-radar-01/sore-gustian/makefun-token-radar/reward.svg)

An entry for the make.fun bounty [Build the best token launch radar](https://make.fun/bounty/token-radar-01).

Token Radar reads a sealed snapshot of the protocol universe (DefiLlama data, frozen) and ranks
every protocol that records no token yet — and is not a wrapped, staked, bridged or versioned
product of one that trades — by what its launch would be worth, each with a concrete plan for
farming it. The ranked board covers the snapshot's whole 40-protocol watchlist and 158 early
protocols below its floor: 198 rows.

## The model

Implied value is a category-comparables model; every input comes from the snapshot itself:

    implied = TVL x category multiple x growth multiplier x maturity multiplier

- **Category multiple** — what the market already pays per dollar of TVL for protocols in the same
  category whose token trades: the median mcap/TVL of the category's trading peers, winsorized at
  the universe's 95th percentile and shrunk toward the global median by a prior of 5 phantom peers,
  clamped to [0.03, 2.5]. A category with no trading peers takes the global median.
- **Growth multiplier** — the 7-day TVL change, clamped to -50%..+100% and weighted 0.6, floored
  at 0.5: a hot week moves a value, it never makes one.
- **Maturity multiplier** — rises from 0.75 to 1.20 over 1,460 days tracked with no token recorded:
  a track record is what a launch is priced on.

Protocols whose token already trades are never ranked; the dashboard shows them apart as the live
comparables the multiples are priced from. No protocol name is special-cased anywhere.

## Run it

Node 22.18 or later, standard library only:

    mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>

This writes `board.json` (the ranked board), `data.js` (the dashboard's data), `dashboard/` (a
static page that renders with no network: the board, a detail view per protocol, filters, sorting,
and a two-dial model sandbox), `screenshots/` and `dossier.json` to the output directory.

## Layout

- `main.ts` — the program: snapshot in, board, dashboard data and dossier out.
- `lib/model.ts` — the comparables model, the board builder and the farm-plan generator.
- `vendor/makefun-board.ts` — make.fun's dossier library, vendored byte for byte.
- `dashboard/` — the page: `index.html`, `app.css`, `app.js`.
- `screenshots/` — the board, one protocol's detail view, and a filtered view.

## License

MIT — see `LICENSE`.

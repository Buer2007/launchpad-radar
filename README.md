# launchpad-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Buer2007/launchpad-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Buer2007/launchpad-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A pre-token protocol radar. It reads the sealed DefiLlama snapshot, ranks 200 protocols that have not
issued a token by an implied value derived only from the snapshot's own figures, and shows each one's
costed farm plan in a filterable dashboard. Every watchlist name is covered; 160 earlier protocols are
added below the watchlist floor. Protocols whose token already trades are kept in a separate live view
and never blended into the ranking.

The value model multiplies four signals read from the snapshot: TVL scale, seven-day TVL change,
seasoning by days tracked since listing, and a comparable-sales premium — the median market-cap/TVL
ratio of the same category's protocols that already have a token. No protocol name is special-cased.

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
```

Open `out/dashboard/index.html` in a browser. `main.ts` writes `out/board.json`, `out/data.js`,
`out/dashboard/`, `out/screenshots/` and `out/dossier.json`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=d5a50dzy&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>

# Slot return report

Written by `npm run sim:slots -- --spins 10000000 --seed 42`. One observation is one paid round with all its bonus spins.

| | |
|---|---|
| Rules version | slots-2.0 |
| Strip checksum | `23b16480a7ad947090b2f6726343ce42eca55c2a20ccdcf262a56e5e189d8822` |
| Random source | mulberry32, seed 42, rejection sampling |
| Paid rounds × stake | 10,000,000 × 100 |
| Total payout | 914,738,000 |
| RTP | 91.4738% |
| 95% interval | 91.0772% – 91.8704% |
| Standard deviation per round | 6.398013 |
| Hit frequency (payout > 0) | 29.9569% (2,995,690) |
| Profit frequency (payout > stake) | 18.0515% (1,805,146) |
| Break-even rounds | 0.0230% (2,300) |
| Largest win | 3,765.6 × stake |
| Capped rounds | 0, excess 0 |

## Totals against SPEC 6.2

| Rounds | Total payout | Check |
|---:|---:|---|
| 1,000 | 77,080 | exact match |
| 10,000 | 851,320 | exact match |
| 100,000 | 9,180,240 | exact match |
| 1,000,000 | 91,667,700 | exact match |
| 10,000,000 | 914,738,000 | exact match |

## Contributions before the cap

| Part | Amount | Points of RTP |
|---|---:|---:|
| Base game after Lend-Lease | 705,670,400 | 70.5670% |
| Envelopes | 49,212,000 | 4.9212% |
| Free spins | 159,855,600 | 15.9856% |

## Features

| Feature | Rounds | One in |
|---|---:|---:|
| Free spins | 50,598 | 198 |
| Envelopes | 80,617 | 124 |
| Free spins and envelopes | 147 | 68,027 |
| Bus | 165,841 | 60 |
| Blackout | 158,946 | 63 |
| Lend-Lease | 137,034 | 73 |

## Win sizes

| Payout | Rounds | Share |
|---|---:|---:|
| 0 | 7,004,310 | 70.0431% |
| under 1× | 1,188,244 | 11.8824% |
| 1× | 2,300 | 0.0230% |
| 1–2× | 547,577 | 5.4758% |
| 2–5× | 868,147 | 8.6815% |
| 5–10× | 267,195 | 2.6719% |
| 10–20× | 71,222 | 0.7122% |
| 20–50× | 39,123 | 0.3912% |
| 50–100× | 7,378 | 0.0738% |
| 100–500× | 4,297 | 0.0430% |
| 500–5,000× | 207 | 0.0021% |
| 5,000× (cap) | 0 | 0.0000% |

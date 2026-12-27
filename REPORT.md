# CrateOrbit verification report

## The decision

Ten crates leave one depot every three days. They spend six days away and one day being washed. The average number away is 20. The next dispatch still needs ten clean crates before the first batch is ready. [This calendar](examples/overnight.json) therefore needs 30 crates, with multiple copies of the same recurring consignment already in circulation.

Reusable container pooling includes collection and cleaning before reissue. [IFCO's process description](https://www.ifco.com/blog/science-based-wash-processes/) documents that cycle. The [2023 inventory routing study](https://doi.org/10.1016/j.seps.2022.101504) describes transport item procurement, pickup and routing under uncertainty in its abstract. [OR-Tools](https://developers.google.com/optimization/flow/mincostflow) describes a general minimum-cost flow baseline. Here the planner already knows the loaded trips and delays. The questions are how many crates to rent, which empty movements and washes to start, and whether the calendar can repeat at all. Observed commercial calendars and tariffs were unavailable. All fixtures and fees are illustrative.

## From a calendar to a proof

**State.** `model.mjs` creates two nodes per depot and day, clean and dirty. Each required dispatch removes a clean crate and supplies a dirty one at the return node. Washing, holding and empty transfer are directed arcs. Capacities apply at departure. Holding advances one day. At every node, discretionary outflow minus inflow must equal the net returns less dispatches. Total dispatch quantity Q bounds useful flow on any arc. A feasible discretionary flow decomposes into paths from returns to departures plus cycles. Removing cycles preserves balance and never raises a nonnegative fee. Every cycle consumes time and hence at least one crate.

**Fleet.** For a movement starting on zero-based day t with duration d in a T-day cycle, count floor((t+d)/T) crossings of the cycle boundary per unit. Include the fixed trips. A movement of two cycles contributes twice. Each arriving crate is allocated exactly once, so occupancy after every day's departures is constant. Summing occupancy across days gives the independent identity fleet × T = sum of quantity × duration. A balanced integral flow decomposes into physical chains by pairing arrivals with departures at each node. Crates are interchangeable. The same serial number need not return to its starting site every cycle.

**Solve.** `engine.mjs` connects a temporary source to returns and departures to a sink. It augments by the residual bottleneck along shortest paths. Initial costs are nonnegative. After each search, update node potentials by the shorter of their path distance and the sink distance, including unreachable nodes at the sink distance. This keeps residual costs nonnegative. The final potentials certify there is no cheaper residual cycle. With V nodes, E arcs and K augmentations, the binary heap implementation takes O(K (V + E log E)) operations per quote. K is at most Q and often far smaller. This worst-case bound depends on order quantities.

**Prices.** For price p/q minimise q × operating + p × fleet. Multiply the variable part by one plus an upper bound on variable fleet, then add variable fleet to prefer fewer crates at an exact tie. At the opposite extreme minimise fleet then operating cost. Upper bounds come from summing arc capacities times their respective coefficients. These sums stay below the safe integer limit under the input bounds. Combined weights, distances, cross-products and displayed total costs use BigInt. The JSON total is a decimal string.

Each schedule gives a line with fleet as slope. Solve first at zero price and then for minimum fleet. For consecutive candidate lines solve at their exact intersection. If the smaller fleet wins there, the two lines meet on the lower envelope. Otherwise recurse with the strictly better intermediate line. Finite slopes and strict decreases ensure termination. At most 255 intersection solves are allowed. The implementation stops with an error if a curve exceeds this budget. A single quote remains available. The result is the set of winning cost and fleet pairs for nonnegative prices under the tie rule. It excludes collinear alternatives that win only under a different tie rule. A hard limit on fleet size is a different optimisation problem.

**Proof replay.** `verify.mjs` checks capacities, balances, all daily occupancies, exact intersections and both signs of the residual inequalities. It checks optimality at zero, every switch and the minimum-fleet endpoint. Between two prices, any competitor's difference from the winning line is affine, so endpoint checks suffice. The last line also has the least slope. Proofs may be shared across optimal flows with the same totals, since primal and dual optima obey complementary slackness. The checker reuses graph definitions and scalar weights. A separate Python formulation tests those shared assumptions.

**Blocked schedules.** The cut is the residual source-side group of depot states. Its net supply less capacity leaving the group is the unavoidable deficit. A matching partial flow proves that this gap is tight. The short example has 10 dirty returns and only 7 wash starts. The one-way example leaves 4 units with zero outgoing capacity. A second network allows extra washes at each station and day. It minimises total extra starts, then fleet, then operating cost. Each priority dominates every possible change below it. A second cut means even this relaxation fails. The repair describes one feasible way to add slots. It does not price extra equipment or optimise the repaired calendar at the selected rent. Applying a copy reruns price optimisation.

**Operational replay.** `io.mjs` builds the daily sheet and `handover.mjs` expands every batch started in earlier cycles but due on day one or later. It reconstructs arrivals, consumes that stock at each depot in the correct state, and compares pending consignments after one cycle with the starting multiset. Every hold is explicit. A lost opening crate or a swapped arrival state fails the replay. This is a consistency check for steady operation. An empty system would need its own start-up plan.

## Measurements

| Check | Observed result |
|---|---|
| [Independent SciPy HiGHS dual simplex](evidence/reference.json) | Seed 947031. 144 random calendars plus 4 fixtures. 115 feasible, 22 repairable, 11 still blocked. 2,274 LPs, 874 price checks including 167 switches, 9,621 daily headcounts. Three deliberate corruptions rejected. |
| [Node regression suite](test.mjs) | 11 groups, including whole-cycle delays, 51 individual orchard prices, rotated and scaled inputs, exact large costs, proof and flow corruption, failed overwrites, depleted or misclassified carry-in batches. |
| [Single quote or fleet endpoint](evidence/stress.json) | Four 28-day cases with 8 sites, 64 lanes and 500 trips, one core. 65.3–128.7 ms each, peak process RSS 54.63 MiB. Includes graph construction and verification. |
| [Full large curves](evidence/full.json) | Same four inputs. 47–76 plans each, 6.63–17.29 s, peak RSS 207.07 MiB rounded up. Full curves require multiple solves. No five-second guarantee for a whole curve. |
| [Browser test](browser.py) | English and Simplified Chinese at 1366, 768, 390 and 320 px in Chromium. Reload, keyboard, labels, overflow, price changes, blocked calendars, wash edits, local import, malformed files, offline interaction and four downloads compared with the CLI. Physical phones and a full assistive technology audit remain untested. |

The independent model uses unbounded storage arcs, an incidence matrix and total occupied crate-days. Integer capacities and node balances give integral LP vertices. Fixing the optimal objective value selects a face whose vertices are still integral. The script rejects infeasible rounded solutions and checks LP objective discrepancies within 10⁻⁶. It solves a second LP for ties. It checks the number of extra starts in a repair. The exact residual checker covers its secondary objectives.

### Against two fixed operating policies

[Benchmark](evidence/benchmark.json) · seed 901752. Use the orchard and long-trip examples plus 48 generated three-depot variants. Vary the wash prices, delays, dispatch volumes and transfer fees. Spare capacity was intentionally added to generated calendars to keep them feasible. The price comparisons therefore say nothing about the frequency of shortages in practice.

For every case use identical calendars, unlimited waiting, the same integer solver and no time cutoff. Compare the minimum operating spend policy and the minimum fleet policy against choosing a plan by rent. All three are scored at 0, 2, 5, 8, 10, 13, 20 and 50. Each policy uses the same precomputed choices. The comparison measures cost. It makes no claim about relative runtime. Each result row gives the plan index, chosen total, extra cost of minimum spend and extra cost of minimum fleet.

| Comparison across 400 queries | Strict improvements | Sum of cost differences |
|---|---:|---:|
| Against minimum spend | 182 | 30,256 |
| Against minimum fleet | 139 | 9,840 |

Only 29 queries strictly beat **both**. All three tied 108 times. Thirteen calendars had just one winning pair. The rounded-up mean trip occupancy understated minimum fleet on all 50 calendars. This is a lower bound that omits washing, storage and repositioning. In the orchard it gives 41, against a feasible minimum of 98. The measured [small curve runs](evidence/times.json) took at most 20.39 ms per case. No observed business outcomes or general savings rates follow from these simulations.

### Review and limitations

Review found that an extra wash could exceed the original six-digit input ceiling. Daily wash capacity now allows the entire maximum cycle quantity. Another regression rejects conflicting proof fields. Inputs reject duplicate keys, ambiguous spaces and spreadsheet formula prefixes. The browser uses a dedicated worker. Unusually large curves may need cancellation and an individual CLI quote. The model does not establish wash effectiveness or sanitation, forecast demand or vehicle availability, or account for losses, damaged crates or uncertainty. Fixed journeys are exogenous. Input errors and missing return links can dominate the choice of fleet.

## Reproduce

Use the versions in [runtime.lock](runtime.lock) and [requirements.txt](requirements.txt). These commands assume Linux, CPU 0 available and Chromium installed as `chromium`. A package source is needed for fresh Python dependencies. Node needs no installation beyond the runtime.

```sh
set -eu
out=$(mktemp -d)
python3 -m venv "$out/venv"
py="$out/venv/bin/python"
"$py" -m pip install -r requirements.txt
"$py" -m pip check
node --test test.mjs
node cli.mjs demo > "$out/demo"
cmp "$out/demo" evidence/demo.json
node cli.mjs export examples/orchard.json 8 "$out/orchard"
node cli.mjs check examples/orchard.json 8 "$out/orchard"
"$py" -I -B reference.py > "$out/reference"
cmp "$out/reference" evidence/reference.json
taskset -c 0 node --max-old-space-size=192 benchmark.mjs > "$out/results"
cmp "$out/results" evidence/benchmark.json
taskset -c 0 node --max-old-space-size=192 benchmark.mjs --times
taskset -c 0 node --max-old-space-size=192 benchmark.mjs --stress
taskset -c 0 node --max-old-space-size=96 benchmark.mjs --full
"$py" -B browser.py "$out/shots"
"$py" -I -B release.py "$out/CrateOrbit.zip"
"$py" -I -B -m zipfile -e "$out/CrateOrbit.zip" "$out/restore"
(cd "$out/restore/CrateOrbit" && sha256sum -c MANIFEST.sha256)
"$py" -I -B "$out/restore/CrateOrbit/release.py" "$out/rebuilt.zip"
cmp "$out/CrateOrbit.zip" "$out/rebuilt.zip"
```

For a local site run `mkdir "$out/web"`, then `"$py" -I -B release.py --site "$out/web/crateorbit"` and `python3 -m http.server 3000 --bind 127.0.0.1 --directory "$out/web"`. Open `http://127.0.0.1:3000/crateorbit/`. The browser script uses a temporary loopback port by default. Append `--live` with a new output directory for online checks.

Runtime tests used Linux x86-64 on an AMD EPYC 9V74. Timing excludes process launch, fixture construction and disk writes. Peak RSS is cumulative within each benchmark process. Node heap flags are not process memory limits. The Python dependencies are test-only and never distributed with the browser or archive. NumPy and SciPy use BSD terms with additional notices in their distributions, HiGHS and pyee use MIT terms, Playwright Apache-2.0, greenlet MIT and PSF, and typing_extensions PSF.

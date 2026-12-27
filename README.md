# CrateOrbit

[Open the planner](https://loaff123.github.io/crateorbit/) · [简体中文](#简体中文)

A seven-day produce network can run with 98 crates. At a rental of 8 units per crate per week, it costs less to keep **110**. The extra stock buys time to use cheaper washing and transfers. The modelled weekly total falls from 1,705 to 1,679.

CrateOrbit sizes a reusable crate pool and builds a repeating dispatch sheet. Enter the days, depot capacities, return delays and empty transfer options. See when renting another crate pays, check which batches must already be in circulation and find out whether extra washing could rescue a blocked schedule. The examples are synthetic.

## Try the orchard

Run `node cli.mjs demo` from this directory with Node 24. No packages, network or account are needed. Compare [the output](evidence/demo.json) with the table. Each interval includes its lower endpoint.

| Rent per crate per cycle | Crates | Operating cost | Total at rent 8 |
|---|---:|---:|---:|
| 0 to below 7 | 120 | 729 | 1,689 |
| 7 to below 9 | 110 | 799 | **1,679** |
| 9 to below 16 | 100 | 889 | 1,689 |
| 16 and above | 98 | 921 | 1,705 |

* In the planner, move rent from 8 to 9. The smaller of two equally priced fleets wins. Select a day in the chart to see which crates to dispatch, wash, move or hold. The bars show occupancy after that day's departures.
* Open **Day one handover** at rent 8. Of 110 crates, 94 arrive or carry over on the first day. The other 16 are due later. The plan assumes the same previous cycle. Reconcile open batches before switching schedules.
* Select **Wash bottleneck**. Three extra wash starts restore feasibility. Inspect the hypothetical plan before applying it to a copy. In **One-way route**, even unlimited washing leaves four unmatched units per cycle. A return link is missing.
* **Edit calendar** accepts local JSON. Use **Replan** to change a site's daily wash limit. Edits stay in memory. Download before changing examples or refreshing. After the app and worker load, calculations can run offline.

## Run and check

```sh
node cli.mjs solve examples/short.json 8
node cli.mjs quote examples/orchard.json 8
node cli.mjs export examples/orchard.json 8 orchard-out
node cli.mjs check examples/orchard.json 8 orchard-out
node --test test.mjs
```

`solve` gives a compact summary. `quote` computes a single price with flows and a certificate. The default rent is 8. Use whole units from 0 to 1,000,000,000. For decimals, scale all prices and fees together, for example to cents. The switch list includes exact rational prices. At most 129 supported choices can be exported in one curve. Use `quote` if the limit is reached.

Export to a new directory. Keep exactly these four files together for `check`, which replays the evidence against the supplied input and price without solving again. Use the exported calendar as input when checking browser downloads.

| File | Contents |
|---|---|
| `calendar.json` | The input, with the original key order. |
| `schedule.csv` | One row per active decision. IDs start at one within each type. Arrival day is within the cycle and `cycles` counts boundaries crossed. |
| `inventory.json` | Daily counts and the complete handover. Day zero is the previous cycle's last day. Negative departure days refer to earlier batches. |
| `proof.json` | Flows, price switches and node potentials, or cut evidence with a separate repair attempt. |

An `extra-wash-scenario` needs additional capacity. Its totals use the regular wash fee and exclude the price of acquiring extra capacity. `impossible` has no dispatch sheet, only a status row. The checker tests consistency and optimality. Keep an independent copy of the intended input.

## Calendar format

Start with [one depot](examples/overnight.json) or [three depots](examples/orchard.json). Use plain UTF-8 JSON up to 128 KiB, unique keys, integer literals and no backslash escapes. **Input indices start at zero.** The page and sheet number days from one. Each list of capacities contains one value per day.

* `days` is 2–28. Each of 1–8 `sites` has a unique `name`, daily `wash` start limits, a `delay` in days and a `fee` per crate. Names are 1–24 letters or digits (ASCII or common Chinese characters), with single interior spaces, underscores or hyphens allowed after the first character. Wash starts can range from 0 to 50 million per site and day.
* Each of 1–500 `trips` is `[dispatch site, return site, dispatch day, duration, quantity]`. A clean crate leaves and a dirty crate returns. Quantity is 1–100,000.
* Each of up to 64 directed `lanes` is `[origin, destination, "C" or "D", duration, fee, daily limits]`. Empty transfers preserve clean or dirty status. Use distinct endpoints and capacities of 0–100,000.
* All durations are 1 to twice the cycle length. All wash and transfer fees are 0–10,000 per crate. Arrivals precede decisions. Waiting costs nothing. Fixed outbound costs are omitted.

## Evidence and limits

[Technical report and reproduction](REPORT.md) · [Acceptance criteria](ACCEPTANCE.md) · [Independent reference](reference.py)

Across 400 synthetic price comparisons the selected schedule strictly beat both fixed policies 29 times. All three tied 108 times. No field savings are claimed. This is a steady-state model of interchangeable lossless crates with fixed returns, unlimited storage and separate lane capacities. It excludes vehicle routing, shared truck limits, breakdowns, late returns, uncertain demand and start-up procurement. Confirm operational constraints before use.

Original code, examples and writing © loaff123. All rights reserved. The browser and CLI ship without third-party packages. Separate verification tools retain their own licences.

## 简体中文

果园示例每周发出 130 箱次，维持周转最少需要 98 箱。若每箱每周租金为 8 个计价单位，租 110 箱能留出时间，利用较便宜的清洗和调拨方案。模拟总费用从 1,705 降到 1,679。

CrateOrbit 根据固定发货日历、归还时长、洗位和空箱调拨能力，计算可重复执行的逐日调度、最低箱量和租金切换点。

1. 在项目目录运行 `node cli.mjs demo`，需要 Node 24，无需安装依赖。网页点击“简体中文”，将租金从 8 调到 9，可观察箱量从 110 变为 100。总费相同时优先选择更少的箱子。
2. 点击图中日期查看调度单，展开“第一天交接清单”。租金为 8 时，首日到达或结转 94 箱，另有 16 箱稍后到达。方案假设上一个周期已经按相同日历运行，换方案前需核对在途批次。
3. “清洗瓶颈”示例需要额外清洗 3 箱才能周转。“单向运输”示例即使不限洗位也缺少回程通道。增洗方案按普通清洗单价计算，不含新增设备或加班溢价。
4. 从“编辑日历”导入 JSON。输入站点和日期从 0 编号，界面与 CSV 从 1 编号。发货记录依次为出发站、归还站、发货日、周转天数、箱数。调拨记录依次为起点、终点、净箱 C 或待洗箱 D、运输天数、每箱费用、逐日上限。每站的 `wash` 为每日可开始清洗的箱数。
5. 按上方命令导出至新目录，用 `check` 核验四个文件。网页只在浏览器内处理数据，刷新前请保存。详见[技术报告及复现步骤](REPORT.md)。

全部案例均为模拟，不能据此推断企业实际节省额。模型未覆盖丢箱、延误、车辆排线、共享运力、库容和冷启动采购。源代码、示例及文档保留全部权利。

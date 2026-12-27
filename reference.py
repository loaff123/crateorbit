"""Independent HiGHS check of small calendars and the shipped examples.

Every feasible model is a node incidence LP with integer bounds and balances.
Its vertices are integral. A second optimization on an optimal face preserves
that property. Compute fleet by duration and by a physical daily headcount.
"""
from collections import Counter
from copy import deepcopy
from fractions import Fraction
import json
from pathlib import Path
import random
import subprocess

import numpy as np
from scipy.optimize import linprog
from scipy.sparse import csc_matrix, vstack

SEED = 947031
ROOT = Path(__file__).resolve().parent
TOL = 1e-6


def require(ok, what):
    if not ok:
        raise ValueError(what)


def calendars():
    r = random.Random(SEED)
    for i in range(144):
        days = r.randint(2, 6)
        count = 1 + i % 4
        sites, lanes, trips = [], [], []
        for a in range(count):
            wash = [r.randint(0, 3 if i % 5 == 0 else 10) for _ in range(days)]
            sites.append(dict(name=chr(65+a), wash=wash,
                              delay=r.randint(1, 2*days), fee=r.randint(0, 36)))
            for b in range(count):
                if a == b:
                    continue
                for kind in 'CD':
                    if i % 7 == 0 or r.random() < 0.22:
                        continue
                    lanes.append([a, b, kind, r.randint(1, days), r.randint(0, 6),
                                  [r.randint(0, 6) for _ in range(days)]])
        for _ in range(r.randint(1, 2*count+2)):
            a = r.randrange(count)
            b = a if i % 3 == 0 else r.randrange(count)
            trips.append([a, b, r.randrange(days), r.randint(1, 2*days), r.randint(1, 6)])
        yield dict(days=days, sites=sites, lanes=lanes, trips=trips)


class Inventory:
    def __init__(self, j, stats, repair=False):
        self.stats = stats
        n = self.days = j['days']
        labels = [(i, kind, day) for i in range(len(j['sites']))
                  for kind in 'CD' for day in range(n)]
        index = {v: i for i, v in enumerate(labels)}
        self.rhs = np.zeros(len(labels), dtype=np.int64)
        self.busy = np.zeros(n, dtype=np.int64)
        for a, b, day, delay, qty in j['trips']:
            self.rhs[index[a, 'C', day]] -= qty
            self.rhs[index[b, 'D', (day+delay) % n]] += qty
            for t in range(day, day+delay):
                self.busy[t % n] += qty

        rows, cols, values = [], [], []
        costs, delays, extra = [], [], []
        self.bounds, self.start = [], []

        def add(i, k, day, j, l, lag, cost, limit=None, overtime=0):
            rows.extend((index[i, k, day], index[j, l, (day+lag) % n]))
            cols.extend([len(costs)]*2)
            values.extend((1, -1))
            self.start.append(day)
            costs.append(cost)
            delays.append(lag)
            extra.append(overtime)
            self.bounds.append((0, limit))

        for i, site in enumerate(j['sites']):
            for t, cap in enumerate(site['wash']):
                for kind in 'CD':
                    add(i, kind, t, i, kind, 1, 0)
                add(i, 'D', t, i, 'C', site['delay'], site['fee'], cap)
                if repair:
                    add(i, 'D', t, i, 'C', site['delay'], site['fee'], overtime=1)
        for a, b, kind, lag, cost, limits in j['lanes']:
            for t, cap in enumerate(limits):
                add(a, kind, t, b, kind, lag, cost, cap)
        self.matrix = csc_matrix((values, (rows, cols)), shape=(len(labels), len(costs)))
        self.op, self.duration, self.extra = map(np.array, (costs, delays, extra))

    def lp(self, objective, face=None):
        matrix, rhs = self.matrix, self.rhs
        if face is not None:
            row, value = face
            matrix = vstack([matrix, csc_matrix(row[None, :])])
            rhs = np.append(rhs, value)
        result = linprog(objective, A_eq=matrix, b_eq=rhs, bounds=self.bounds,
                         method='highs-ds')
        self.stats['linear_programs'] += 1
        if result.status == 2:
            return None
        require(result.success, result.message)
        x = np.rint(result.x).astype(np.int64)
        require(np.max(abs(x-result.x)) < TOL, 'nonintegral LP vertex')
        require(np.array_equal(matrix @ x, rhs), 'inventory balance')
        require(all(0 <= v and (m is None or v <= m)
                    for v, (_, m) in zip(x, self.bounds)), 'capacity')
        require(abs(result.fun-int(objective @ x)) <= TOL, 'objective tolerance')
        occupied = self.busy.copy()
        for t, lag, units in zip(self.start, self.duration, x):
            if units:
                for k in range(t, t+lag):
                    occupied[k % self.days] += units
        total = int(self.duration @ x + self.busy.sum())
        require(all(v*self.days == total for v in occupied), 'varying daily fleet')
        self.stats['daily_headcounts'] += self.days
        return x

    def optimum(self, price):
        # None means first minimize fleet, then operating cost.
        objective, secondary = self.duration, self.op
        if price is not None:
            objective = self.op * (price.denominator*self.days) + self.duration * price.numerator
            secondary = self.duration
        x = self.lp(objective)
        if x is None:
            return None
        y = self.lp(secondary, (objective, int(objective @ x)))
        require(y is not None, 'missing optimal face')
        return (int(self.duration @ y + self.busy.sum()) // self.days, int(self.op @ y))


def check(job, answer, stats):
    model = Inventory(job, stats)
    first = model.optimum(Fraction(0))
    if first is None:
        stats['blocked'] += 1
        bigger = Inventory(job, stats, repair=True)
        x = bigger.lp(bigger.extra)
        need = None if x is None else int(bigger.extra @ x)
        stats['repairable' if need is not None else 'still_blocked'] += 1
        require('extra' in answer and type(answer['extra']) is type(need)
                and answer['extra'] == need, 'infeasibility or overtime')
        return

    stats['feasible'] += 1
    require('plans' in answer and 'switches' in answer, 'false infeasibility')
    pairs = [(p['fleet'], p['operating']) for p in answer['plans']]
    require(all(type(v) is int for pair in pairs for v in pair), 'integer plan')
    require(pairs and pairs[0] == first, 'operating endpoint')
    require(pairs[-1] == model.optimum(None), 'fleet endpoint')
    prices = [Fraction(0)]
    for (f, c), (g, d) in zip(pairs, pairs[1:]):
        require(f > g and d > c, 'nonmonotone plans')
        price = Fraction(d-c, f-g)
        require(price > prices[-1], 'nonconvex switch')
        prices.append(price)
    require(answer['switches'] == [[p.numerator, p.denominator] for p in prices[1:]],
            'wrong exact switch')
    stats['switches'] += len(prices)-1
    # The optimum value is concave in price. Matching adjacent switches
    # and one interior point checks the entire affine segment between them.
    probes = {Fraction(1, 2), Fraction(2), Fraction(12), Fraction(1000)}
    probes.update(prices[1:])
    probes.update((a+b)/2 for a, b in zip(prices, prices[1:]))
    probes.add(prices[-1]+1)
    for p in sorted(probes):
        expected = min(pairs, key=lambda pair: (pair[1]+pair[0]*p, pair[0]))
        actual = model.optimum(p)
        require(actual == expected, ('price', str(p), expected, actual))
        stats['price_checks'] += 1


def main():
    jobs = list(calendars())
    files = sorted((ROOT/'examples').glob('*.json'))
    jobs.extend(json.loads(path.read_text(encoding='utf-8')) for path in files)
    result = subprocess.check_output(['node', 'bridge.mjs'], input=json.dumps(jobs),
                                     text=True, cwd=ROOT)
    answers = json.loads(result)
    require(len(answers) == len(jobs), 'bridge length')
    stats = Counter(seed=SEED, generated=len(jobs)-len(files), examples=len(files))
    damaged = set()
    for i, (job, answer) in enumerate(zip(jobs, answers)):
        try:
            check(job, answer, stats)
        except ValueError as err:
            raise ValueError(('job', i, err.args)) from err
        bad = deepcopy(answer)
        if bad.get('plans') and 'fleet' not in damaged:
            name = 'fleet'
            bad['plans'][0]['fleet'] += 1
        elif bad.get('switches') and 'switch' not in damaged:
            name = 'switch'
            bad['switches'][0][0] += 1
        elif bad.get('extra') and 'repair' not in damaged:
            name = 'repair'
            bad['extra'] -= 1
        else:
            continue
        try:
            check(job, bad, Counter())
        except ValueError:
            damaged.add(name)
        else:
            raise RuntimeError('accepted damaged '+name)
    require(damaged == {'fleet', 'switch', 'repair'}, 'missing negative control')
    print(json.dumps(dict(stats, rejected=sorted(damaged)), sort_keys=True))


if __name__ == '__main__':
    main()

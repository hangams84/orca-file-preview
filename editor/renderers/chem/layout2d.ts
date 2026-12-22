/** 2D depiction coordinates from the molecular graph (no coordinates needed): ring systems are built
 *  from regular polygons (fused rings share an edge, spiro rings an atom, bridges bend outward), chains
 *  zig-zag at 120°, triple bonds and allenes stay straight, and each branch or ring system is placed in
 *  the free direction with the fewest clashes. Disconnected parts are set side by side. Bond length 1.
 *  No DOM. */
import { adjacency, components, sssr } from './graph.ts'
import type { Bond } from './model.ts'

export interface Layout {
  x: Float64Array
  y: Float64Array
  rings: number[][]
}

type P = [number, number]
const TAU = Math.PI * 2

export function layout2d(n: number, bonds: Bond[]): Layout {
  const adj = adjacency(n, bonds)
  const rings = sssr(n, adj)
  const x = new Float64Array(n)
  const y = new Float64Array(n)
  if (!n) return { x, y, rings }
  const order = new Map<number, number>()
  for (const b of bonds) order.set(b.a < b.b ? b.a * n + b.b : b.b * n + b.a, b.order)
  const bondOrder = (a: number, b: number) => order.get(a < b ? a * n + b : b * n + a) ?? 1

  // ring systems: rings sharing atoms
  const ringOf: number[][] = Array.from({ length: n }, () => [])
  rings.forEach((r, k) => r.forEach((a) => ringOf[a].push(k)))
  const sysOfRing = new Int32Array(rings.length).fill(-1)
  const systems: number[][] = []
  for (let k = 0; k < rings.length; k++) {
    if (sysOfRing[k] >= 0) continue
    const id = systems.length
    const list: number[] = []
    const stack = [k]
    sysOfRing[k] = id
    while (stack.length) {
      const r = stack.pop()!
      list.push(r)
      for (const a of rings[r]) for (const r2 of ringOf[a]) if (sysOfRing[r2] < 0) {
        sysOfRing[r2] = id
        stack.push(r2)
      }
    }
    systems.push(list)
  }
  const sysOfAtom = new Int32Array(n).fill(-1)
  systems.forEach((list, id) => list.forEach((r) => rings[r].forEach((a) => (sysOfAtom[a] = id))))
  const templates = systems.map((list) => ringSystemTemplate(list.map((r) => rings[r])))

  const placed = new Uint8Array(n)
  const pos = (i: number): P => [x[i], y[i]]
  const { comp, count } = components(n, adj)
  const parts: number[][] = Array.from({ length: count }, () => [])
  for (let i = 0; i < n; i++) parts[comp[i]].push(i)
  // turn sign of chain atoms for the zig-zag
  const turn = new Int8Array(n).fill(1)

  const clash = (p: P, ignore: Set<number>): number => {
    let s = 0
    for (let j = 0; j < n; j++) {
      if (!placed[j] || ignore.has(j)) continue
      const d = Math.hypot(x[j] - p[0], y[j] - p[1])
      if (d < 0.9) s += (0.9 - d) * 10 + 1
    }
    return s
  }

  /** Places ring system `sys` so atom `v` lands at `at` with the system extending along `dir`. */
  const placeSystem = (sys: number, v: number, at: P, dir: number, anchor: number) => {
    const t = templates[sys]
    const tv = t.get(v)!
    // direction from v to the centre of the rings that hold v, in the template
    let cx = 0, cy = 0, k = 0
    for (const r of ringOf[v]) {
      if (sysOfRing[r] !== sys) continue
      for (const a of rings[r]) {
        const p = t.get(a)!
        cx += p[0]
        cy += p[1]
        k++
      }
    }
    cx /= k
    cy /= k
    const base = Math.atan2(cy - tv[1], cx - tv[0])
    let best: { score: number; pts: Map<number, P> } | null = null
    for (const mirror of [1, -1]) {
      const rot = dir - mirror * base
      const cos = Math.cos(rot)
      const sin = Math.sin(rot)
      const pts = new Map<number, P>()
      for (const [a, p] of t) {
        const px = p[0] - tv[0]
        const py = mirror * (p[1] - tv[1])
        pts.set(a, [at[0] + px * cos - py * sin, at[1] + px * sin + py * cos])
      }
      const ignore = new Set<number>([anchor])
      let score = 0
      for (const p of pts.values()) score += clash(p, ignore)
      if (!best || score < best.score - 1e-9) best = { score, pts }
    }
    for (const [a, p] of best!.pts) {
      x[a] = p[0]
      y[a] = p[1]
      placed[a] = 1
    }
    return [...best!.pts.keys()]
  }

  let offsetX = 0
  parts.sort((a, b) => b.length - a.length)
  for (const part of parts) {
    // root: the largest ring system, else one end of the longest chain
    let rootSys = -1
    for (const a of part) if (sysOfAtom[a] >= 0 && (rootSys < 0 || templates[sysOfAtom[a]].size > templates[rootSys].size)) rootSys = sysOfAtom[a]
    const stack: number[] = []
    if (rootSys >= 0) {
      for (const [a, p] of templates[rootSys]) {
        x[a] = p[0]
        y[a] = p[1]
        placed[a] = 1
        stack.push(a)
      }
    } else {
      const far = (s: number) => {
        const dist = new Map<number, number>([[s, 0]])
        const q = [s]
        let last = s
        for (let i = 0; i < q.length; i++) {
          last = q[i]
          for (const v of adj[q[i]]) if (!dist.has(v)) {
            dist.set(v, dist.get(q[i])! + 1)
            q.push(v)
          }
        }
        return last
      }
      const root = far(far(part[0]))
      x[root] = 0
      y[root] = 0
      placed[root] = 1
      turn[root] = 1
      stack.push(root)
    }
    // subtree sizes for ordering branches (largest in the middle / main direction)
    const size = (start: number, from: number): number => {
      const seen = new Set([from, start])
      const q = [start]
      for (let i = 0; i < q.length && q.length < 200; i++) for (const v of adj[q[i]]) if (!seen.has(v) && !placed[v]) {
        seen.add(v)
        q.push(v)
      }
      return q.length
    }
    while (stack.length) {
      const u = stack.shift()!
      const todo = adj[u].filter((v) => !placed[v])
      if (!todo.length) continue
      const done = adj[u].filter((v) => placed[v])
      const angles: number[] = []
      if (sysOfAtom[u] >= 0 && done.some((v) => sysOfAtom[v] === sysOfAtom[u])) {
        // ring atom: away from its ring neighbours
        let dx = 0, dy = 0
        for (const v of done) {
          const l = Math.hypot(x[u] - x[v], y[u] - y[v]) || 1
          dx += (x[u] - x[v]) / l
          dy += (y[u] - y[v]) / l
        }
        const out = Math.hypot(dx, dy) > 1e-6 ? Math.atan2(dy, dx) : 0
        if (todo.length === 1) angles.push(out)
        else {
          const spread = Math.min(Math.PI * 0.7, (todo.length - 1) * (Math.PI / 3.5))
          for (let i = 0; i < todo.length; i++) angles.push(out - spread / 2 + (spread * i) / (todo.length - 1))
        }
      } else if (done.length === 1) {
        const p = done[0]
        const inA = Math.atan2(y[u] - y[p], x[u] - x[p])
        const linear = bondOrder(u, p) === 3 || todo.some((v) => bondOrder(u, v) === 3) || (bondOrder(u, p) === 2 && todo.length === 1 && bondOrder(u, todo[0]) === 2)
        if (linear && todo.length === 1) angles.push(inA)
        else if (todo.length === 1) angles.push(inA + turn[u] * (Math.PI / 3))
        else if (todo.length === 2) angles.push(inA - Math.PI / 3, inA + Math.PI / 3)
        else if (todo.length === 3) angles.push(inA - Math.PI / 2, inA, inA + Math.PI / 2)
        else for (let i = 0; i < todo.length; i++) angles.push(inA - (Math.PI * 2) / 3 + ((Math.PI * 4) / 3) * (i / (todo.length - 1)))
      } else if (done.length === 0) {
        const k = todo.length
        for (let i = 0; i < k; i++) angles.push(k === 1 ? -Math.PI / 6 : -Math.PI / 6 + (TAU * i) / k)
      } else {
        // several placed neighbours (bridgeheads between systems): the widest gap
        const dirs = done.map((v) => Math.atan2(y[v] - y[u], x[v] - x[u])).sort((a, b) => a - b)
        let gapStart = dirs[dirs.length - 1]
        let gap = dirs[0] + TAU - gapStart
        for (let i = 1; i < dirs.length; i++) if (dirs[i] - dirs[i - 1] > gap) {
          gap = dirs[i] - dirs[i - 1]
          gapStart = dirs[i - 1]
        }
        for (let i = 0; i < todo.length; i++) angles.push(gapStart + (gap * (i + 1)) / (todo.length + 1))
      }
      // order branches: the largest subtree takes the middle angle
      const sorted = [...todo].sort((a, b) => size(b, u) - size(a, u))
      const slots = angles.map((a, i) => ({ a, i }))
      if (slots.length === 3) slots.unshift(slots.splice(1, 1)[0])
      const assign = new Map<number, number>()
      sorted.forEach((v, i) => assign.set(v, slots[i].a))
      // for a single chain continuation, try both zig-zag sides and keep the freer one
      for (const v of sorted) {
        let a = assign.get(v)!
        if (todo.length === 1 && done.length === 1 && sysOfAtom[u] < 0) {
          const p = done[0]
          const inA = Math.atan2(y[u] - y[p], x[u] - x[p])
          const alt = inA - turn[u] * (Math.PI / 3)
          if (Math.abs(a - inA) > 1e-6) {
            const ign = new Set([u])
            const c1 = clash([x[u] + Math.cos(a), y[u] + Math.sin(a)], ign)
            const c2 = clash([x[u] + Math.cos(alt), y[u] + Math.sin(alt)], ign)
            if (c2 < c1) a = alt
          }
        }
        const at: P = [x[u] + Math.cos(a), y[u] + Math.sin(a)]
        if (sysOfAtom[v] >= 0 && sysOfAtom[v] !== sysOfAtom[u]) {
          const atoms = placeSystem(sysOfAtom[v], v, at, a, u)
          stack.push(...atoms)
        } else {
          x[v] = at[0]
          y[v] = at[1]
          placed[v] = 1
          // zig-zag: the next turn goes the other way
          const inA = Math.atan2(y[u] - (done[0] !== undefined ? y[done[0]] : y[u]), x[u] - (done[0] !== undefined ? x[done[0]] : x[u] - 1))
          const d = normalize(a - inA)
          turn[v] = d > 0 ? -1 : 1
          stack.push(v)
        }
      }
    }
    // tidy: mirror branches that collide, straighten the long axis to a multiple of 30°, set this part beside the previous
    const ids = part.filter((a) => placed[a])
    if (ids.length <= 400) untangle(ids, adj, x, y, sysOfAtom)
    orient(ids, x, y)
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
    for (const a of ids) {
      minX = Math.min(minX, x[a])
      maxX = Math.max(maxX, x[a])
      minY = Math.min(minY, y[a])
      maxY = Math.max(maxY, y[a])
    }
    const cy = (minY + maxY) / 2
    for (const a of ids) {
      x[a] += offsetX - minX
      y[a] -= cy
    }
    offsetX += maxX - minX + 1.6
  }
  return { x, y, rings }
}

/** Removes atom collisions by mirroring the smaller side of an acyclic bond on the path between the two
 *  atoms across that bond's line (keeps 120° geometry), a few rounds, keeping only improvements. */
function untangle(ids: number[], adj: number[][], x: Float64Array, y: Float64Array, sysOfAtom: Int32Array): void {
  const near = 0.8
  const score = (): number => {
    let s = 0
    for (let p = 0; p < ids.length; p++) {
      const i = ids[p]
      for (let q = p + 1; q < ids.length; q++) {
        const j = ids[q]
        const d = Math.hypot(x[i] - x[j], y[i] - y[j])
        if (d < near) s += near - d
      }
    }
    return s
  }
  const worstPair = (): [number, number] | null => {
    let best: [number, number] | null = null
    let bd = near
    for (let p = 0; p < ids.length; p++) {
      for (let q = p + 1; q < ids.length; q++) {
        const i = ids[p]
        const j = ids[q]
        if (adj[i].includes(j)) continue
        const d = Math.hypot(x[i] - x[j], y[i] - y[j])
        if (d < bd) {
          bd = d
          best = [i, j]
        }
      }
    }
    return best
  }
  const tried = new Set<string>()
  for (let round = 0; round < 12; round++) {
    const pair = worstPair()
    if (!pair) return
    const key = pair.join(',')
    if (tried.has(key)) return
    tried.add(key)
    // path between the pair
    const prev = new Map<number, number>([[pair[0], -1]])
    const q = [pair[0]]
    for (let k = 0; k < q.length && !prev.has(pair[1]); k++) for (const v of adj[q[k]]) if (!prev.has(v)) {
      prev.set(v, q[k])
      q.push(v)
    }
    if (!prev.has(pair[1])) continue
    const path: number[] = []
    for (let v = pair[1]; v !== -1; v = prev.get(v)!) path.push(v)
    const base = score()
    let best: { s: number; atoms: number[]; px: number[]; py: number[] } | null = null
    for (let k = 0; k + 1 < path.length; k++) {
      const u = path[k]
      const v = path[k + 1]
      if (sysOfAtom[u] >= 0 && sysOfAtom[u] === sysOfAtom[v]) continue
      // side of v without u (must not reach u again: acyclic bond)
      const side = new Set([v])
      const st = [v]
      let cyclic = false
      while (st.length && !cyclic) {
        const w = st.pop()!
        for (const t of adj[w]) {
          if (w === v && t === u) continue
          if (t === u) {
            cyclic = true
            break
          }
          if (!side.has(t)) {
            side.add(t)
            st.push(t)
          }
        }
      }
      if (cyclic) continue
      let moving = [...side]
      if (moving.length > ids.length / 2) {
        // mirror the other side instead (the smaller one)
        const other = new Set(ids.filter((a) => !side.has(a)))
        moving = [...other].filter((a) => a !== u)
      }
      const ox = x[u], oy = y[u]
      const dx = x[v] - ox, dy = y[v] - oy
      const l = Math.hypot(dx, dy) || 1
      const ux = dx / l, uy = dy / l
      const sx = moving.map((a) => x[a])
      const sy = moving.map((a) => y[a])
      for (const a of moving) {
        const rx = x[a] - ox, ry = y[a] - oy
        const t = rx * ux + ry * uy
        x[a] = ox + 2 * t * ux - rx
        y[a] = oy + 2 * t * uy - ry
      }
      const s = score()
      if (s < base - 1e-6 && (!best || s < best.s)) best = { s, atoms: moving, px: moving.map((a) => x[a]), py: moving.map((a) => y[a]) }
      moving.forEach((a, m) => {
        x[a] = sx[m]
        y[a] = sy[m]
      })
    }
    if (best) {
      best.atoms.forEach((a, m) => {
        x[a] = best!.px[m]
        y[a] = best!.py[m]
      })
      tried.clear()
    }
  }
}

function normalize(a: number): number {
  while (a > Math.PI) a -= TAU
  while (a < -Math.PI) a += TAU
  return a
}

/** Rotates points so their principal axis is horizontal, in steps of 30° (rings keep a tidy look). */
function orient(ids: number[], x: Float64Array, y: Float64Array): void {
  if (ids.length < 3) return
  let mx = 0, my = 0
  for (const a of ids) {
    mx += x[a]
    my += y[a]
  }
  mx /= ids.length
  my /= ids.length
  let sxx = 0, syy = 0, sxy = 0
  for (const a of ids) {
    const dx = x[a] - mx
    const dy = y[a] - my
    sxx += dx * dx
    syy += dy * dy
    sxy += dx * dy
  }
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy)
  const step = Math.PI / 6
  const rot = -Math.round(angle / step) * step
  if (Math.abs(rot) < 1e-9) return
  const c = Math.cos(rot)
  const s = Math.sin(rot)
  for (const a of ids) {
    const dx = x[a] - mx
    const dy = y[a] - my
    x[a] = mx + dx * c - dy * s
    y[a] = my + dx * s + dy * c
  }
}

/** Local coordinates of a ring system: the largest ring as a regular polygon, then each ring that shares
 *  an edge (fused), an atom (spiro) or a path (bridged) with what is placed. */
export function ringSystemTemplate(rings: number[][]): Map<number, P> {
  const pts = new Map<number, P>()
  const order = [...rings].sort((a, b) => b.length - a.length)
  // start with the ring that shares atoms with most others (the core of fused systems), ties: largest
  const share = (r: number[]) => rings.filter((o) => o !== r && o.some((a) => r.includes(a))).length
  order.sort((a, b) => share(b) - share(a) || b.length - a.length)
  const first = order[0]
  polygon(first, [0, 0], Math.PI / 2 + Math.PI / first.length, 1, pts)
  const done = new Set<number[]>([first])
  const centres = new Map<number[], P>([[first, [0, 0]]])
  while (done.size < rings.length) {
    // the next ring: most atoms already placed, preferring a shared edge
    let next: number[] | null = null
    let bestShared = -1
    for (const r of rings) {
      if (done.has(r)) continue
      const s = r.filter((a) => pts.has(a)).length
      if (s > bestShared) {
        bestShared = s
        next = r
      }
    }
    if (!next) break
    done.add(next)
    const k = next.length
    const shared = next.map((a, i) => (pts.has(a) ? i : -1)).filter((i) => i >= 0)
    const sysCentre = centroid([...pts.values()])
    if (shared.length === 0) {
      // not connected to the placed part (should not happen inside one system): put it to the right
      const maxX = Math.max(...[...pts.values()].map((p) => p[0]))
      polygon(next, [maxX + 2, 0], Math.PI / 2, 1, pts)
      centres.set(next, [maxX + 2, 0])
      continue
    }
    if (shared.length === 1) {
      // spiro: the new ring's centre lies beyond the shared atom, away from the system
      const p = pts.get(next[shared[0]])!
      const ang = Math.atan2(p[1] - sysCentre[1], p[0] - sysCentre[0]) || 0
      const R = 1 / (2 * Math.sin(Math.PI / k))
      const c: P = [p[0] + Math.cos(ang) * R, p[1] + Math.sin(ang) * R]
      placeAround(next, shared[0], c, pts)
      centres.set(next, c)
      continue
    }
    // find a run of consecutive shared atoms (the fused edge or bridge path) and its two ends
    const isShared = next.map((a) => pts.has(a))
    let startIdx = -1
    for (let i = 0; i < k; i++) if (isShared[i] && !isShared[(i + 1) % k]) startIdx = i
    if (startIdx < 0) continue // every atom already placed
    // walk the unplaced run from startIdx+1 until the next shared atom
    const run: number[] = []
    let j = (startIdx + 1) % k
    while (!isShared[j]) {
      run.push(j)
      j = (j + 1) % k
    }
    const endIdx = j
    const a = pts.get(next[startIdx])!
    const b = pts.get(next[endIdx])!
    const chord = Math.hypot(b[0] - a[0], b[1] - a[1])
    // the placed path b … a inside this ring has `steps` bonds; a regular polygon fits when the chord matches
    const steps = k - run.length - 1
    const R = 1 / (2 * Math.sin(Math.PI / k))
    const expected = 2 * R * Math.sin((Math.PI * steps) / k)
    if (shared.length === k - run.length && steps * 2 < k && Math.abs(chord - expected) < 0.35 && chord > 1e-6) {
      const mid: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      const nx = -(b[1] - a[1]) / chord
      const ny = (b[0] - a[0]) / chord
      const apo = Math.sqrt(Math.max(0, R * R - (chord / 2) ** 2))
      // the centre lies away from the placed path: its middle atom, or (one shared edge) the ring holding the edge
      let ref: P = sysCentre
      if (steps >= 2) ref = pts.get(next[(endIdx + Math.floor(steps / 2)) % k])!
      else for (const [r, c] of centres) if (r.includes(next[startIdx]) && r.includes(next[endIdx])) ref = c
      const side = (ref[0] - mid[0]) * nx + (ref[1] - mid[1]) * ny > 0 ? -1 : 1
      const c: P = [mid[0] + side * nx * apo, mid[1] + side * ny * apo]
      centres.set(next, c)
      // run atoms follow a (index startIdx) around the circle, away from b
      const angA = Math.atan2(a[1] - c[1], a[0] - c[0])
      const angB = Math.atan2(b[1] - c[1], b[0] - c[0])
      const stepDir = normalize(angB - angA) > 0 ? -1 : 1
      for (let m = 0; m < run.length; m++) {
        const ang = angA + stepDir * (TAU / k) * (m + 1)
        pts.set(next[run[m]], [c[0] + R * Math.cos(ang), c[1] + R * Math.sin(ang)])
      }
      continue
    }
    // bridged: bend the unplaced path outward between its two placed ends
    const mid: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    let ox = mid[0] - sysCentre[0]
    let oy = mid[1] - sysCentre[1]
    const ol = Math.hypot(ox, oy)
    if (ol < 1e-6) {
      ox = -(b[1] - a[1])
      oy = b[0] - a[0]
    }
    const len = Math.hypot(ox, oy) || 1
    ox /= len
    oy /= len
    const m = run.length
    for (let q = 0; q < m; q++) {
      const t = (q + 1) / (m + 1)
      const bulge = Math.sin(Math.PI * t) * Math.max(0.8, (m + 1) * 0.45)
      pts.set(next[run[q]], [a[0] + (b[0] - a[0]) * t + ox * bulge, a[1] + (b[1] - a[1]) * t + oy * bulge])
    }
    centres.set(next, centroid(next.map((i) => pts.get(i)!)))
  }
  return pts
}

/** Regular polygon of bond length `len` around `c`, first vertex at angle `start`. */
function polygon(ring: number[], c: P, start: number, len: number, pts: Map<number, P>): void {
  const k = ring.length
  const R = len / (2 * Math.sin(Math.PI / k))
  ring.forEach((a, i) => {
    const ang = start + (TAU * i) / k
    pts.set(a, [c[0] + R * Math.cos(ang), c[1] + R * Math.sin(ang)])
  })
}

/** Places a ring's unplaced atoms on its circle around `c`, continuing from the placed atom at `fromIdx`. */
function placeAround(ring: number[], fromIdx: number, c: P, pts: Map<number, P>): void {
  const k = ring.length
  const R = 1 / (2 * Math.sin(Math.PI / k))
  const p = pts.get(ring[fromIdx])!
  const a0 = Math.atan2(p[1] - c[1], p[0] - c[0])
  for (let m = 1; m < k; m++) {
    const a = ring[(fromIdx + m) % k]
    if (pts.has(a)) continue
    const ang = a0 + (TAU * m) / k
    pts.set(a, [c[0] + R * Math.cos(ang), c[1] + R * Math.sin(ang)])
  }
}

function centroid(ps: P[]): P {
  let sx = 0, sy = 0
  for (const p of ps) {
    sx += p[0]
    sy += p[1]
  }
  return [sx / (ps.length || 1), sy / (ps.length || 1)]
}

/** Count of atom pairs closer than `min` bond lengths (a quality measure for tests). */
export function overlaps(l: Layout, n: number, min = 0.5): number {
  let c = 0
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (Math.hypot(l.x[i] - l.x[j], l.y[i] - l.y[j]) < min) c++
  return c
}

/** The SDFormat part of the robot scene (urdf.ts mountRobot → opts.extend): what makes a Gazebo world's
 *  "compound information" browsable. The panel gets a searchable tree of the file (world settings,
 *  lights, models → links → visuals, collisions, sensors, inertials; joints, frames, plugins; actors,
 *  populations, roads) whose rows highlight their link or icon in 3D, tables of sensors (type, update
 *  rate, topic, noise, link), lights and plugins (with their parameters), the include and model lists,
 *  and the elements that are not drawn. Actors walk their scripted trajectories (▶, or the time
 *  slider), with the path and waypoints drawn. A <gui> camera becomes the opening view. */
import type { PreviewContext } from '../../core/types.ts'
import { h } from '../../core/ui.ts'
import * as THREE from '../../../vendor/three.js'
import type { RobotSceneApi } from '../urdf.ts'
import { actorDuration as duration, actorPose } from './actor.ts'
import type { SdfInfo, TreeNode } from './parse.ts'

const STYLE = `
.fp-sdf-search { display: block; box-sizing: border-box; width: calc(100% - 20px); margin: 2px 10px 6px; padding: 3px 6px; font: inherit;
  color: inherit; background: var(--orca-background, #fff); border: 1px solid var(--orca-border, #ccc); border-radius: var(--orca-radius, 6px); }
.fp-sdf-tree { margin: 0 0 4px; padding: 0; font-size: 12px; }
.fp-sdf-tree details > summary { list-style: none; }
.fp-sdf-tree details > summary::-webkit-details-marker { display: none; }
.fp-sdf-row { display: flex; gap: 4px; align-items: baseline; padding: 1px 10px; white-space: nowrap; cursor: pointer; overflow: hidden; }
.fp-sdf-row:hover { background: var(--orca-accent, #e4e4e4); }
.fp-sdf-row.sel { background: #2f6bff; color: #fff; }
.fp-sdf-row .tw { width: 10px; flex: 0 0 10px; opacity: .6; font-size: 9px; }
.fp-sdf-row .ic { flex: 0 0 auto; font-size: 10px; opacity: .8; }
.fp-sdf-row .lb { overflow: hidden; text-overflow: ellipsis; }
.fp-sdf-row .tg { font-size: 10px; opacity: .7; overflow: hidden; text-overflow: ellipsis; }
.fp-sdf-row.hit .lb { font-weight: 600; }
.fp-sdf-facts { margin: 4px 10px 8px; padding: 6px 8px; border: 1px solid var(--orca-border, #ddd); border-radius: var(--orca-radius, 6px);
  display: grid; grid-template-columns: max-content 1fr; gap: 2px 8px; word-break: break-word; }
.fp-sdf-facts:empty { display: none; }
.fp-sdf-facts .k { color: var(--orca-muted-foreground, #666); }
.fp-sdf-table-wrap { overflow-x: auto; margin: 0 10px 6px; }
.fp-sdf-table { border-collapse: collapse; font-size: 11px; width: 100%; }
.fp-sdf-table th { text-align: left; font-weight: 600; color: var(--orca-muted-foreground, #666); padding: 2px 6px 2px 0; white-space: nowrap; }
.fp-sdf-table td { padding: 2px 6px 2px 0; border-top: 1px solid var(--orca-border, #e5e5e5); vertical-align: top; white-space: nowrap; max-width: 160px;
  overflow: hidden; text-overflow: ellipsis; }
.fp-sdf-table tr.click { cursor: pointer; }
.fp-sdf-table tr.click:hover td { background: var(--orca-accent, #eee); }
.fp-sdf-table tr.sel td { background: color-mix(in srgb, #2f6bff 18%, transparent); }
.fp-sdf-params { margin: 0; padding-left: 14px; font-size: 11px; }
.fp-sdf-params li { white-space: normal; word-break: break-all; }
.fp-sdf-params .k { color: var(--orca-muted-foreground, #666); }
.fp-sdf-time { display: grid; grid-template-columns: auto 1fr auto; gap: 6px; align-items: center; padding: 2px 10px 6px; }
.fp-sdf-time input { width: 100%; margin: 0; }
.fp-sdf-time button { font: inherit; cursor: pointer; color: var(--orca-secondary-foreground, inherit); background: var(--orca-secondary, #eee);
  border: 1px solid var(--orca-border, #ccc); border-radius: var(--orca-radius, 6px); padding: 1px 8px; }
.fp-sdf-time .v { font-variant-numeric: tabular-nums; color: var(--orca-muted-foreground, #666); }
`

const ICONS: Record<TreeNode['kind'], string> = {
  world: '🌐',
  group: '▤',
  physics: '⚙',
  scene: '☁',
  light: '💡',
  model: '▣',
  link: '▭',
  visual: '◆',
  collision: '◇',
  sensor: '◉',
  joint: '⟳',
  frame: '⌖',
  plugin: '⚡',
  actor: '🚶',
  population: '⁂',
  road: '═',
  include: '↪',
  inertial: '⊕'
}

const fmt = (x: number) => (Number.isInteger(x) ? String(x) : String(Number(x.toFixed(3))))

/** The extension for mountRobot. */
export function sdfScene(ctx: PreviewContext, sdf: SdfInfo): (api: RobotSceneApi) => void {
  const { tr, signal } = ctx
  return (api) => {
    const box = api.panelBox
    box.append(h('style', undefined, STYLE))
    const linkIndex = (name: string | undefined) => (name ? api.robot.linkIndex.get(name) : undefined)
    const section = (title: string, extra?: HTMLElement) => {
      const hd = h('h3', undefined, title)
      if (extra) hd.append(extra)
      box.append(hd)
      return hd
    }

    // ---- the tree ------------------------------------------------------------------------------
    const rowsByLink = new Map<string, HTMLElement>()
    let selRow: HTMLElement | null = null
    const facts = h('div', 'fp-sdf-facts')
    const showFacts = (n: TreeNode | null) => {
      facts.replaceChildren()
      if (!n) return
      const add = (k: string, v: string) => facts.append(h('span', 'k', k), h('span', undefined, v))
      add(tr('항목', 'item'), `${n.label}${n.tag ? ` (${n.tag})` : ''}`)
      for (const [k, v] of n.facts ?? []) add(k, v)
      if (n.line) add(tr('줄', 'line'), String(n.line))
    }
    const activate = (n: TreeNode, row: HTMLElement) => {
      selRow?.classList.remove('sel')
      selRow = row
      row.classList.add('sel')
      showFacts(n)
      const k = linkIndex(n.link)
      if (k != null) api.select(k)
      else if (!n.gizmo) api.select(-1)
      if (n.gizmo) {
        if (k == null) {
          // The icon's own link: found from the scene graph.
          const g = api.gizmo(n.gizmo)
          let o: THREE.Object3D | null | undefined = g
          while (o && o.userData.link == null) o = o.parent
          const lk = o?.userData.link as number | undefined
          if (lk != null && lk > 0) api.select(lk)
        }
        api.focusGizmo(n.gizmo)
      } else api.focusGizmo(null)
      // select() above may have moved the row highlight to the link's row: keep the clicked one.
      selRow?.classList.remove('sel')
      selRow = row
      row.classList.add('sel')
    }
    const total = { n: 0 }
    const build = (nodes: TreeNode[], depth: number, into: HTMLElement) => {
      for (const n of nodes) {
        if (total.n++ > 6000) return
        const row = h('div', 'fp-sdf-row')
        row.style.paddingLeft = `${6 + Math.min(depth, 12) * 12}px`
        row.dataset.kind = n.kind
        const kids = n.children?.length ? n.children : null
        row.append(h('span', 'tw', kids ? '▸' : ''), h('span', 'ic', ICONS[n.kind] ?? '•'), h('span', 'lb', n.label))
        if (n.tag) row.append(h('span', 'tg', n.tag))
        row.title = [n.label, n.tag, ...(n.facts ?? []).slice(0, 6).map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join('\n')
        ;(row as HTMLElement & { _search?: string })._search = [n.label, n.tag ?? '', n.kind, ...(n.facts ?? []).map(([k, v]) => `${k} ${v}`)].join(' ').toLowerCase()
        if (n.link && (n.kind === 'link' || n.kind === 'actor' || n.kind === 'population' || n.kind === 'road') && !rowsByLink.has(n.link)) rowsByLink.set(n.link, row)
        if (kids) {
          const det = h('details') as HTMLDetailsElement
          det.open = depth < 1 && (kids.length < 40 || n.kind === 'world')
          const sum = h('summary')
          sum.append(row)
          det.append(sum)
          const body = h('div')
          det.append(body)
          // Children are built when first opened (big worlds stay quick).
          let built = false
          const fill = () => {
            if (built) return
            built = true
            build(kids, depth + 1, body)
          }
          if (det.open) fill()
          det.addEventListener('toggle', () => {
            if (det.open) fill()
            ;(row.firstChild as HTMLElement).textContent = det.open ? '▾' : '▸'
          }, { signal })
          ;(row.firstChild as HTMLElement).textContent = det.open ? '▾' : '▸'
          ;(det as HTMLElement & { _fill?: () => void })._fill = fill
          row.addEventListener('click', (e) => {
            // The twisty opens and closes; the rest of the row selects.
            if ((e.target as HTMLElement).classList.contains('tw')) return
            e.preventDefault()
            activate(n, row)
          }, { signal })
          into.append(det)
        } else {
          row.addEventListener('click', () => activate(n, row), { signal })
          into.append(row)
        }
      }
    }
    const tree = h('div', 'fp-sdf-tree')
    tree.setAttribute('role', 'tree')
    tree.setAttribute('aria-label', tr('파일 구성', 'File contents'))
    const search = h('input', 'fp-sdf-search') as HTMLInputElement
    search.type = 'search'
    search.placeholder = tr('검색: 이름, 형식, 토픽, 값…', 'Search: name, type, topic, value…')
    search.setAttribute('aria-label', tr('구성 검색', 'Search the contents'))
    section(tr('구성 트리', 'Contents tree'))
    box.append(search, facts, tree)
    build(sdf.tree, 0, tree)
    let timer = 0
    search.addEventListener('input', () => {
      clearTimeout(timer)
      timer = window.setTimeout(() => applySearch(search.value.trim().toLowerCase()), 120)
    }, { signal })
    const applySearch = (q: string) => {
      // Build everything once, then show matches with their ancestors.
      const all = () => [...tree.querySelectorAll('details')] as (HTMLDetailsElement & { _fill?: () => void })[]
      if (q) for (let guard = 0, before = -1; guard < 20 && before !== all().length; guard++) {
        before = all().length
        for (const d of all()) d._fill?.()
      }
      const rows = [...tree.querySelectorAll('.fp-sdf-row')] as (HTMLElement & { _search?: string })[]
      let hits = 0
      for (const r of rows) {
        const hit = !!q && !!r._search?.includes(q)
        r.classList.toggle('hit', hit)
        if (hit) hits++
      }
      const visit = (el: Element): boolean => {
        let any = false
        for (const c of [...el.children]) {
          if (c.tagName === 'DETAILS') {
            const row = c.querySelector(':scope > summary > .fp-sdf-row') as HTMLElement
            const inner = visit(c.lastElementChild!)
            const show = !q || inner || row.classList.contains('hit')
            ;(c as HTMLElement).style.display = show ? '' : 'none'
            if (q && inner) (c as HTMLDetailsElement).open = true
            any ||= show && !!q
          } else if (c.classList.contains('fp-sdf-row')) {
            const show = !q || c.classList.contains('hit')
            ;(c as HTMLElement).style.display = show ? '' : 'none'
            any ||= show && !!q
          }
        }
        return any
      }
      visit(tree)
      search.dataset.hits = String(hits)
    }
    api.onSelect((k) => {
      if (k < 0) return
      const row = rowsByLink.get(api.robot.links[k]?.name ?? '')
      if (!row || row === selRow) return
      selRow?.classList.remove('sel')
      selRow = row
      row.classList.add('sel')
      if (row.offsetParent) row.scrollIntoView({ block: 'nearest' })
    })

    // ---- sensors, lights, plugins --------------------------------------------------------------
    const table = (heads: string[], rows: { cells: string[]; onClick?: () => void; title?: string }[]) => {
      const wrap = h('div', 'fp-sdf-table-wrap')
      const t = h('table', 'fp-sdf-table')
      const hr = h('tr')
      for (const c of heads) hr.append(h('th', undefined, c))
      t.append(hr)
      for (const r of rows.slice(0, 1000)) {
        const tr2 = h('tr', r.onClick ? 'click' : undefined)
        for (const c of r.cells) {
          const td = h('td', undefined, c)
          td.title = c
          tr2.append(td)
        }
        if (r.title) tr2.title = r.title
        if (r.onClick) {
          const go = r.onClick
          tr2.addEventListener('click', () => {
            for (const x of t.querySelectorAll('tr.sel')) x.classList.remove('sel')
            tr2.classList.add('sel')
            go()
          }, { signal })
        }
        t.append(tr2)
      }
      wrap.append(t)
      box.append(wrap)
      return t
    }
    const focus = (link: string | undefined, gizmo: string | undefined) => {
      const k = linkIndex(link)
      if (k != null) api.select(k)
      api.focusGizmo(gizmo ?? null)
    }
    if (sdf.sensors.length) {
      section(tr(`센서 ${sdf.sensors.length}`, `Sensors ${sdf.sensors.length}`))
      table(
        [tr('이름', 'Name'), tr('종류', 'Type'), 'Hz', tr('토픽', 'Topic'), tr('잡음', 'Noise'), tr('링크', 'Link')],
        sdf.sensors.map((s) => ({
          cells: [s.name, s.type, s.updateRate != null ? fmt(s.updateRate) : '—', s.topic ?? '—', s.noise ?? '—', s.link ?? s.owner],
          title: [`${s.name} (${s.type})`, ...s.facts.map(([k, v]) => `${k}: ${v}`)].join('\n'),
          onClick: () => focus(s.link, s.id)
        }))
      ).classList.add('fp-sdf-sensors')
    }
    if (sdf.lights.length) {
      section(tr(`조명 ${sdf.lights.length}`, `Lights ${sdf.lights.length}`))
      table(
        [tr('이름', 'Name'), tr('종류', 'Type'), tr('그림자', 'Shadows'), tr('범위', 'Range'), tr('위치', 'Owner')],
        sdf.lights.map((l) => ({
          cells: [l.name, l.type, l.castShadows == null ? '—' : l.castShadows ? '✓' : '✗', l.range != null ? `${fmt(l.range)} m` : '—', l.owner],
          title: [l.diffuse && `diffuse ${l.diffuse}`, l.intensity != null && `intensity ${l.intensity}`, l.spot].filter(Boolean).join('\n'),
          onClick: () => focus(l.link, l.id)
        }))
      )
    }
    if (sdf.plugins.length) {
      section(tr(`플러그인 ${sdf.plugins.length} (실행하지 않음)`, `Plugins ${sdf.plugins.length} (listed, not run)`))
      const ul = h('div', 'fp-sdf-plugins')
      ul.style.padding = '0 10px 6px'
      for (const p of sdf.plugins.slice(0, 500)) {
        const det = h('details')
        const sum = h('summary', undefined, `${p.name || '?'} `)
        sum.append(h('span', 'k', `— ${p.filename || '?'} · ${p.owner}`))
        sum.style.cssText = 'cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'
        det.append(sum)
        const list = (ps: typeof p.params, into: HTMLElement) => {
          const u = h('ul', 'fp-sdf-params')
          for (const x of ps) {
            const li = h('li')
            li.append(h('span', 'k', x.name), document.createTextNode(`${x.attrs ? ` [${x.attrs}]` : ''}${x.value != null ? ` = ${x.value}` : ''}`))
            if (x.children) list(x.children, li)
            u.append(li)
          }
          into.append(u)
        }
        if (p.params.length) list(p.params, det)
        else det.append(h('div', 'k', tr('매개변수 없음', 'no parameters')))
        if (p.link) sum.addEventListener('click', () => focus(p.link, undefined), { signal })
        ul.append(det)
      }
      box.append(ul)
    }

    // ---- actors --------------------------------------------------------------------------------
    const actors = sdf.actors.filter((a) => a.trajectories.length && linkIndex(a.link) != null)
    if (sdf.actors.length) {
      section(tr(`액터 ${sdf.actors.length}`, `Actors ${sdf.actors.length}`))
      const ul = h('ul', 'fp-urdf-list fp-sdf-actors')
      for (const a of sdf.actors) {
        const li = h('li')
        li.append(
          h('span', 'k', `${a.name}: `),
          document.createTextNode(a.trajectories.length ? `${a.trajectories.reduce((s, t) => s + t.waypoints.length, 0)} waypoints · ${fmt(duration(a))} s${a.loop ? ' · loop' : ''}${a.delayStart ? ` · delay ${fmt(a.delayStart)} s` : ''}` : tr('스크립트 없음', 'no script'))
        )
        li.style.cursor = 'pointer'
        li.addEventListener('click', () => focus(a.link, undefined), { signal })
        ul.append(li)
      }
      box.append(ul)
    }
    if (actors.length) {
      const end = Math.max(...actors.map((a) => a.delayStart + duration(a)), 0.001)
      // Paths and waypoints, in the world frame (the root link's group).
      const pathGroup = new THREE.Group()
      const geos: THREE.BufferGeometry[] = []
      const pathMat = new THREE.LineBasicMaterial({ color: 0xf97316 })
      const wpMat = new THREE.MeshBasicMaterial({ color: 0xf97316 })
      const s = Math.max(api.scaleOf(0) * 0.006, 0.03)
      const wpGeo = new THREE.SphereGeometry(s, 10, 6)
      geos.push(wpGeo)
      for (const a of actors) {
        const pts: number[] = []
        const all = a.trajectories.flatMap((t) => t.waypoints)
        for (let i = 0; i + 1 < all.length; i++) pts.push(...all[i].pose.p, ...all[i + 1].pose.p)
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
        geos.push(g)
        const line = new THREE.LineSegments(g, pathMat)
        line.userData.actorPath = a.name
        pathGroup.add(line)
        for (const w of all) {
          const m = new THREE.Mesh(wpGeo, wpMat)
          m.position.set(...w.pose.p)
          pathGroup.add(m)
        }
      }
      pathGroup.userData.gizmos = true
      pathGroup.name = 'actor-paths'
      api.linkGroup(0).add(pathGroup)
      api.onDispose(() => {
        for (const g of geos) g.dispose()
        pathMat.dispose()
        wpMat.dispose()
      })
      api.toggle(tr('경로', 'Paths'), tr('액터 궤적과 경유점 표시', 'Actor trajectories and waypoints'), true, (on) => (pathGroup.visible = on))

      let t = 0
      let playing = false
      let last = 0
      let raf = 0
      const slider = h('input') as HTMLInputElement
      slider.type = 'range'
      slider.min = '0'
      slider.max = String(end)
      slider.step = String(end / 1000)
      slider.value = '0'
      slider.setAttribute('aria-label', tr('액터 시간', 'Actor time'))
      const label = h('span', 'v', '0.0 s')
      const play = h('button', undefined, '▶')
      play.title = tr('액터 재생/일시정지', 'Play/pause the actors')
      const apply = () => {
        for (const a of actors) {
          const k = linkIndex(a.link)!
          const P = actorPose(a, t)
          const start = a.trajectories[0].waypoints[0].pose
          // The link hangs from the world at its start pose: move it by start⁻¹ · P.
          const m = new THREE.Matrix4().compose(new THREE.Vector3(...start.p), new THREE.Quaternion(...start.q), new THREE.Vector3(1, 1, 1)).invert()
          m.multiply(new THREE.Matrix4().compose(new THREE.Vector3(...P.p), new THREE.Quaternion(...P.q), new THREE.Vector3(1, 1, 1)))
          const g = api.linkGroup(k)
          m.decompose(g.position, g.quaternion, g.scale)
        }
        slider.value = String(t)
        label.textContent = `${t.toFixed(1)} s`
        api.stage.dataset.actorTime = t.toFixed(2)
        api.requestDraw()
      }
      const tick = (now: number) => {
        if (!playing || signal.aborted) return
        t += Math.min(0.1, (now - last) / 1000)
        last = now
        if (t > end) t = actors.some((a) => a.loop) ? t % end : end
        apply()
        if (t >= end && !actors.some((a) => a.loop)) setPlaying(false)
        else raf = requestAnimationFrame(tick)
      }
      const setPlaying = (on: boolean) => {
        playing = on
        play.textContent = on ? '⏸' : '▶'
        toolbarPlay.textContent = on ? '⏸' : '▶'
        toolbarPlay.setAttribute('aria-pressed', String(on))
        cancelAnimationFrame(raf)
        if (on) {
          last = performance.now()
          raf = requestAnimationFrame(tick)
        }
      }
      play.addEventListener('click', () => setPlaying(!playing), { signal })
      slider.addEventListener('input', () => {
        setPlaying(false)
        t = Number(slider.value)
        apply()
      }, { signal })
      const toolbarPlay = ctx.toolbar.button({ label: '▶', title: tr('액터 궤적 재생/일시정지', 'Play/pause the actor trajectories'), onClick: () => setPlaying(!playing) })
      const row = h('div', 'fp-sdf-time')
      row.append(play, slider, label)
      box.append(row)
      api.onDispose(() => cancelAnimationFrame(raf))
      apply()
    }

    // ---- includes, models, model.config, not drawn -------------------------------------------
    const incState = { missing: tr('없음', 'not found'), web: tr('웹 주소, 받지 않음', 'web URI, not fetched'), error: tr('읽을 수 없음', 'cannot be read'), loaded: '' }
    const notLoaded = sdf.includes.filter((i) => i.state !== 'loaded')
    api.list(
      tr(`불러오지 않은 include ${notLoaded.length}`, `Includes not loaded ${notLoaded.length}`),
      notLoaded.map((i) => ({ key: tr(`${i.line}행`, `line ${i.line}`), text: `${i.uri} — ${incState[i.state]}${i.detail ? ` (${i.detail})` : ''}`, cls: i.state === 'error' ? 'error' : undefined })),
      box
    )
    const webOther = sdf.web.filter((u) => !sdf.includes.some((i) => i.uri === u))
    api.list(tr(`웹 주소, 받지 않음 ${webOther.length}`, `Web URIs, not fetched ${webOther.length}`), webOther.map((u) => ({ text: u })), box)
    const loadedInc = sdf.includes.filter((i) => i.state === 'loaded')
    api.list(tr(`읽은 include ${loadedInc.length}`, `Includes loaded ${loadedInc.length}`), loadedInc.map((i) => ({ text: `${i.uri} → ${i.path ?? '?'}` })), box)
    api.list(
      tr(`모델 ${sdf.models.length}`, `Models ${sdf.models.length}`),
      sdf.models.map((m) => ({
        text: `${m.name}${m.static ? ' · static' : ''} · ${tr(`링크 ${m.links} · 조인트 ${m.joints}`, `${m.links} links · ${m.joints} joints`)}${m.uri ? ` · ${m.uri}` : ''}${m.flags?.length ? ` · ${m.flags.join(' · ')}` : ''}`
      })),
      box
    )
    if (sdf.config) {
      const c = sdf.config
      api.list(
        `model.config — ${c.path}`,
        [
          { key: tr('이름', 'name'), text: c.name || '?' },
          ...(c.version ? [{ key: tr('버전', 'version'), text: c.version }] : []),
          ...(c.description ? [{ key: tr('설명', 'description'), text: c.description }] : []),
          ...(c.authors.length ? [{ key: tr('작성자', 'authors'), text: c.authors.join(', ') }] : []),
          ...c.sdf.map((x) => ({ key: 'sdf', text: `${x.file} (${x.version || '?'})` }))
        ],
        box
      )
    }
    const nd = sdf.notDrawn.reduce((n, x) => n + x.count, 0)
    api.list(
      tr(`그리지 않은 요소 ${nd}`, `Not drawn ${nd}`),
      sdf.notDrawn.map((x) => ({ key: `<${x.tag}> × ${x.count}`, text: x.reason })),
      box
    )
    if (sdf.view) api.setHomeView(sdf.view.eye, sdf.view.dir)
  }
}

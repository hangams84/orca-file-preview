// ROS log previews (ROS1 .bag, .mcap, rosbag2 .db3) in the browser harness (Orca-like CSP, mock host):
//  - the overview: file facts, the topic table with counts, frequencies and definition sources
//  - every panel kind paints something: pictures (raw, JPEG, depth, map, H.264 video), chart, laser scan,
//    3D point cloud, trajectory, tf tree, message table
//  - synchronized playback: play advances the clock and the pictures and chart cursor follow; the scrubber
//    seeks; ←/→ step between messages; Space plays/pauses; the speed changes how fast time runs; a click
//    in a chart seeks; a click on a table row seeks
//  - panels can be added, moved and closed; the table filter works
//  - every sample opens (all containers, compressions, the unindexed bag, the Humble .db3 without
//    definitions decoding through built-ins); damaged files give a clear error
//  - ROS 2 IDL schemas (demo-ros2-idl.mcap, demo-ros2-idl.db3): fields decode from the IDL, charts and
//    pictures paint, a topic whose IDL uses a union is shown as bytes with the reason
//  - whole-file zstd (demo-ros2.db3.zstd, a compound suffix): it opens, and its overview counts equal those
//    of the uncompressed demo-ros2-jazzy.db3
//  - every page: no page errors, no CSP violations
// Screenshots and results.json go to --out (default .orca/ros-interact).
//
//   node tools/harness/ros-interact.mjs [--out dir] [--engine webkit]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, parseArgs, ROOT, serve } from './lib.mjs'
import { orcaRoute, routeQuery } from './route.mjs'

const args = parseArgs()
const engine = args.engine === 'webkit' ? 'webkit' : 'chromium'
const OUT = join(ROOT, typeof args.out === 'string' ? args.out : `.orca/ros-interact${engine === 'webkit' ? '-webkit' : ''}`)
mkdirSync(OUT, { recursive: true })
const server = await serve()
const base = `http://127.0.0.1:${server.address().port}`
const browser = engine === 'webkit' ? await (await import('playwright-core')).webkit.launch({ headless: true }) : await launch(args)
const results = []
const record = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
}
const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 })

async function open(file, theme = 'dark', locale = 'en') {
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    const t = m.text()
    if (m.type() === 'error' && !/Failed to load resource/.test(t)) errors.push(t)
    if (/Content Security Policy|Refused to/i.test(t)) errors.push(`CSP: ${t}`)
  })
  page.on('response', (r) => r.status() >= 400 && !r.url().endsWith('/favicon.ico') && errors.push(`${r.status()} ${r.url()}`))
  await page.addInitScript(() => {
    window.__csp = []
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`))
  })
  const t0 = Date.now()
  await page.goto(`${base}/harness?file=${encodeURIComponent(file)}&theme=${theme}&locale=${locale}${routeQuery(orcaRoute(ROOT, 'plugin', file))}`)
  await page.waitForFunction(() => ['ready', 'error'].includes(document.body.dataset.state ?? ''), null, { timeout: 60000, polling: 100 })
  const state = await page.evaluate(() => document.body.dataset.state)
  return { page, errors, state, ms: Date.now() - t0 }
}
const shot = async (page, name) => writeFileSync(join(OUT, `${name}.png`), await page.screenshot())
const shotEl = async (page, sel, name) => writeFileSync(join(OUT, `${name}.png`), await page.locator(sel).first().screenshot())
const finish = async (name, page, errors) => {
  const csp = await page.evaluate(() => window.__csp)
  record(`${name}: no errors, no CSP violations`, errors.length === 0 && csp.length === 0, [...errors, ...csp].slice(0, 3).join(' | '))
  await page.close()
}
const time = (page) => page.evaluate(() => Number(document.body.dataset.rosTime))
const panel = (kind, topic) => `.ros-panel[data-kind="${kind}"]${topic ? `[data-topic="${topic}"]` : ''}`

/** Pixels of the first canvas in a panel body: size, hash, distinct colours, share of non-background pixels. */
function pixels(page, sel) {
  return page.evaluate((sel) => {
    const cs = [...document.querySelectorAll(`${sel} .ros-panel-body canvas`)].filter((c) => c.width > 0)
    const c = cs[0]
    if (!c) return { w: 0, h: 0, hash: 0, colours: 0, ink: 0 }
    const w = c.width
    const h = c.height
    const tmp = document.createElement('canvas')
    tmp.width = w
    tmp.height = h
    const g = tmp.getContext('2d')
    g.drawImage(c, 0, 0)
    const d = g.getImageData(0, 0, w, h).data
    let hash = 2166136261
    const colours = new Set()
    let ink = 0
    const bg = [d[0], d[1], d[2], d[3]]
    for (let i = 0; i < d.length; i += 4) {
      hash = Math.imul(hash ^ d[i] ^ (d[i + 1] << 8) ^ (d[i + 2] << 16) ^ (d[i + 3] << 24), 16777619)
      if (colours.size < 4000) colours.add((d[i] >> 3) | ((d[i + 1] >> 3) << 5) | ((d[i + 2] >> 3) << 10) | ((d[i + 3] >> 6) << 15))
      if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) + Math.abs(d[i + 3] - bg[3]) > 30) ink++
    }
    return { w, h, hash: hash >>> 0, colours: colours.size, ink: ink / (w * h) }
  }, sel)
}
const fmt = (p) => `${p.w}×${p.h} colours ${p.colours} ink ${(p.ink * 100).toFixed(1)}%`
/** Waits until data-<attr> of `sel` equals `want` (a string), or (want = null) is set and not in `not`. */
const waitAttr = (page, sel, attr, want, not = [], timeout = 20000) =>
  page
    .waitForFunction(
      ([sel, attr, want, not]) => {
        const v = document.querySelector(sel)?.dataset[attr]
        return want != null ? v === want : v != null && !not.includes(v)
      },
      [sel, attr, want, not],
      { timeout, polling: 100 }
    )
    .catch(() => {})

// ---- the main sample: MCAP with ROS 2 CDR, zstd chunks, JSON and H.264 ---------------------------
{
  const { page, errors, state, ms } = await open('samples/ros/demo-ros2-zstd.mcap')
  record(`demo-ros2-zstd.mcap: opens with panels (${ms} ms)`, state === 'ready' && (await page.locator('.ros-panel').count()) >= 8, `${await page.locator('.ros-panel').count()} panels`)
  const kinds = await page.$$eval('.ros-panel', (ps) => ps.map((p) => `${p.dataset.kind}:${p.dataset.topic}`))
  record('auto layout: images, cloud, scan, trajectory, charts, log table, map, tf', ['image:/camera/image_raw', 'image:/camera/image_raw/compressed', 'cloud:/points', 'scan:/scan', 'traj:/odom', 'plot:/imu', 'table:/rosout', 'image:/map', 'tf:/tf'].every((k) => kinds.includes(k)), kinds.join(' '))
  // wait for the background loads
  await waitAttr(page, `${panel('plot', '/imu')} .ros-panel-body`, 'ready', '1')
  await waitAttr(page, `${panel('traj', '/odom')} .ros-panel-body`, 'ready', '1')
  await waitAttr(page, `${panel('cloud', '/points')} .ros-panel-body`, 'index', '0')
  await waitAttr(page, `${panel('table', '/rosout')} .ros-panel-body`, 'ready', '1')
  await page.waitForTimeout(400)
  await shot(page, 'panels-start')
  const raw0 = await pixels(page, panel('image', '/camera/image_raw'))
  record('raw rgb8 image paints (96×72, many colours)', raw0.w === 96 && raw0.h === 72 && raw0.colours > 100, fmt(raw0))
  const jpg0 = await pixels(page, panel('image', '/camera/image_raw/compressed'))
  record('JPEG CompressedImage decodes (160×120)', jpg0.w === 160 && jpg0.h === 120 && jpg0.colours > 100, fmt(jpg0))
  const dep = await pixels(page, panel('image', '/camera/depth/image_raw'))
  const depMeta = await page.locator(`${panel('image', '/camera/depth/image_raw')} .ros-img-meta`).textContent()
  record('32FC1 depth image with a colour map and its range', dep.w === 64 && dep.colours > 10 && /32fc1 · 0\.8–4 m/.test(depMeta), `${fmt(dep)} · ${depMeta}`)
  const map = await pixels(page, panel('image', '/map'))
  record('OccupancyGrid map image (100×80: free, occupied, unknown)', map.w === 100 && map.h === 80 && map.colours >= 3, fmt(map))
  const cloud = await pixels(page, panel('cloud', '/points'))
  const cloudFoot = await page.locator(`${panel('cloud', '/points')} .ros-panel-foot`).textContent()
  record('PointCloud2 draws 1,200 points in 3D', cloud.ink > 0.01 && cloud.colours > 20 && /1,200 points/.test(cloudFoot), `${fmt(cloud)} · ${cloudFoot} · ${await page.locator(panel('cloud')).first().locator('.ros-panel-body').getAttribute('data-renderer')}`)
  await shotEl(page, panel('cloud', '/points'), 'panel-cloud')
  const scan = await pixels(page, panel('scan', '/scan'))
  record('LaserScan polar plot paints returns', scan.ink > 0.005 && scan.colours > 3, fmt(scan))
  const traj = await pixels(page, panel('traj', '/odom'))
  record('Odometry trajectory paints', traj.ink > 0.01, fmt(traj))
  const plot0 = await pixels(page, panel('plot', '/imu'))
  const series = await page.locator(`${panel('plot', '/imu')} .ros-panel-body`).getAttribute('data-series')
  const legend = await page.locator(`${panel('plot', '/imu')} .ros-legend`).textContent()
  record('Imu chart: 3 series (linear acceleration) with a legend', plot0.ink > 0.01 && series === '3' && /linear_acceleration\.x/.test(legend) && /linear_acceleration\.z/.test(legend), `${fmt(plot0)} · ${legend}`)
  await shotEl(page, panel('plot', '/imu'), 'panel-chart')
  const tf = await page.locator(`${panel('tf')} .ros-tf`).textContent()
  record('tf tree lists map → odom → base_link → laser/camera', /map/.test(tf) && /└ odom/.test(tf) && /└ base_link/.test(tf) && /laser \(static\)/.test(tf) && /camera_depth/.test(tf), tf.split('\n').slice(0, 4).join(' | '))
  const logRows = await page.locator(`${panel('table', '/rosout')} .ros-row`).count()
  const logText = await page.locator(`${panel('table', '/rosout')} .ros-msgs-list`).textContent()
  record('log table: 12 rows with levels', logRows === 12 && /\[WARN\] demo_robot: battery below 80 %/.test(logText), `${logRows} rows`)

  // ---- playback --------------------------------------------------------------------------------
  const idx0 = await page.locator(`${panel('image', '/camera/image_raw')} .ros-panel-body`).getAttribute('data-index')
  const cur0 = await page.locator(`${panel('plot', '/imu')} .ros-panel-body`).getAttribute('data-cursor')
  await page.locator('.ros-play').click()
  await page.waitForTimeout(1200)
  const playing = await page.evaluate(() => document.body.dataset.rosPlaying)
  await page.keyboard.press('Space')
  await page.waitForTimeout(250)
  const t1 = await time(page)
  const paused = await page.evaluate(() => document.body.dataset.rosPlaying)
  const idx1 = await page.locator(`${panel('image', '/camera/image_raw')} .ros-panel-body`).getAttribute('data-index')
  const raw1 = await pixels(page, panel('image', '/camera/image_raw'))
  const cur1 = await page.locator(`${panel('plot', '/imu')} .ros-panel-body`).getAttribute('data-cursor')
  record('play advances the clock about 1 s; Space pauses', playing === 'true' && paused === 'false' && t1 > 0.7 && t1 < 2.5, `t=${t1}`)
  record('the image follows playback (another frame, other pixels)', idx1 !== idx0 && Number(idx1) >= 7 && raw1.hash !== raw0.hash, `#${idx0} → #${idx1}`)
  record('the chart cursor follows playback', cur1 !== cur0 && Math.abs(Number(cur1) - Number(cur0) - t1) < 0.05, `${cur0} → ${cur1}`)
  await shot(page, 'panels-playing')
  // scrubber
  const box = await page.locator('.ros-scrub').boundingBox()
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height / 2)
  await page.waitForTimeout(400)
  const ts = await time(page)
  const idxS = await page.locator(`${panel('image', '/camera/image_raw')} .ros-panel-body`).getAttribute('data-index')
  record('clicking the scrubber at 50 % seeks to the middle', Math.abs(ts - 2.995) < 0.1 && Math.abs(Number(idxS) - 29) <= 1, `t=${ts} image #${idxS}`)
  // step keys
  await page.locator('.ros-main').click({ position: { x: 5, y: 5 } }).catch(() => {})
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(100)
  const tr1 = await time(page)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(100)
  const tr2 = await time(page)
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(100)
  const tl1 = await time(page)
  record('→ steps to the next message, ← back (IMU at 100 Hz: 10 ms apart)', tr1 > ts && tr1 - ts <= 0.011 && tr2 > tr1 && tr2 - tr1 <= 0.011 && Math.abs(tl1 - tr1) < 1e-6, `${ts} → ${tr1} → ${tr2} ← ${tl1}`)
  // speed
  await page.selectOption('.ros-speed', '4')
  await page.locator('.ros-scrub').click({ position: { x: 2, y: 10 } })
  const tStart = await time(page)
  await page.locator('.ros-play').click()
  await page.waitForTimeout(600)
  await page.locator('.ros-play').click()
  const tEnd = await time(page)
  record('speed 4×: 0.6 s of wall time plays about 2.4 s', tEnd - tStart > 1.6 && tEnd - tStart < 3.6, `${tStart} → ${tEnd}`)
  await page.selectOption('.ros-speed', '1')
  // click in the chart seeks
  const pb = await page.locator(`${panel('plot', '/imu')} .ros-panel-body canvas`).boundingBox()
  const plotLeft = 54
  const plotRight = 10
  const fx = 0.75
  await page.mouse.click(pb.x + plotLeft + (pb.width - plotLeft - plotRight) * fx, pb.y + pb.height / 2)
  await page.waitForTimeout(300)
  const tc = await time(page)
  record('clicking in the chart seeks the clock there', Math.abs(tc - 5.99 * fx) < 0.08, `t=${tc} (want ≈ ${(5.99 * fx).toFixed(2)})`)
  await page.mouse.move(pb.x + pb.width * 0.4, pb.y + pb.height / 2)
  await page.waitForTimeout(200)
  const tip = await page.locator(`${panel('plot', '/imu')} .ros-tip`).textContent()
  record('hovering the chart shows a crosshair tooltip with the values', /linear_acceleration\.x: -?\d/.test(tip ?? ''), tip ?? '')
  await shotEl(page, panel('plot', '/imu'), 'panel-chart-hover')
  // field picker: add angular_velocity.z
  await page.locator(`${panel('plot', '/imu')} .ros-fields > summary`).click()
  await page.locator(`${panel('plot', '/imu')} .ros-fields input[value="angular_velocity.z"]`).check()
  await page.waitForTimeout(200)
  const series2 = await page.locator(`${panel('plot', '/imu')} .ros-panel-body`).getAttribute('data-series')
  record('the field picker adds a series', series2 === '4', `series ${series2}`)
  await page.locator(`${panel('plot', '/imu')} .ros-fields > summary`).click()
  // table row seeks
  const row = page.locator(`${panel('table', '/rosout')} .ros-row`).nth(3)
  await row.click()
  await page.waitForTimeout(300)
  const tRow = await time(page)
  const current = await page.locator(`${panel('table', '/rosout')} .ros-row[aria-current="true"]`).getAttribute('data-index')
  record('clicking a table row seeks to that message', Math.abs(tRow - 1.5) < 0.01 && current === '3', `t=${tRow} current #${current}`)
  await page.locator(`${panel('table', '/rosout')} input[type="search"]`).fill('WARN')
  await page.waitForTimeout(200)
  const warn = await page.locator(`${panel('table', '/rosout')} .ros-row`).count()
  record('the table filter keeps matching rows only', warn === 3, `${warn} rows`)
  await shotEl(page, panel('table', '/rosout'), 'panel-log')
  // video through WebCodecs
  await page.selectOption('.fp-toolbar select[title="Add panel"]', { label: 'Image · /camera/h264' })
  await waitAttr(page, `${panel('image', '/camera/h264')} .ros-panel-body`, 'index', null, ['-1'], 20000)
  const hasCodecs = await page.evaluate(() => typeof VideoDecoder !== 'undefined')
  const vid = await pixels(page, panel('image', '/camera/h264'))
  const vidIdx = await page.locator(`${panel('image', '/camera/h264')} .ros-panel-body`).getAttribute('data-index')
  const vidMsg = await page.locator(`${panel('image', '/camera/h264')} .ros-empty`).textContent()
  record(`H.264 video frame (${hasCodecs ? 'WebCodecs' : 'no WebCodecs: a notice'})`, hasCodecs ? vid.w === 160 && vid.colours > 50 && vidIdx !== 'error' : /WebCodecs/.test(vidMsg), `${fmt(vid)} #${vidIdx} ${vidIdx === 'error' ? vidMsg : ''}`)
  await page.locator(panel('image', '/camera/h264')).scrollIntoViewIfNeeded()
  await shotEl(page, panel('image', '/camera/h264'), 'panel-video')
  // panel management
  const n0 = await page.locator('.ros-panel').count()
  const firstBefore = await page.locator('.ros-panel').first().getAttribute('data-topic')
  await page.locator('.ros-panel').first().locator('button[title^="Move later"]').click()
  const secondAfter = await page.locator('.ros-panel').nth(1).getAttribute('data-topic')
  await page.locator('.ros-panel').first().locator('button[title^="Close panel"]').click()
  const n1 = await page.locator('.ros-panel').count()
  record('panels move and close', secondAfter === firstBefore && n1 === n0 - 1, `${n0} → ${n1}, moved ${firstBefore}`)
  // overview
  await page.locator('.fp-toolbar button', { hasText: 'Overview' }).click()
  await page.waitForTimeout(200)
  const rows = await page.locator('.ros-topics tbody tr').count()
  const imu = await page.locator('.ros-topics tr[data-topic="/imu"]').textContent()
  const facts = await page.locator('.ros-kv').textContent()
  record('overview: 21 topics, /imu 600 messages at 100 Hz, file facts', rows === 21 && /600/.test(imu) && /100(\.0)? Hz/.test(imu) && /Messages1,424/.test(facts) && /Compressionzstd/.test(facts) && /MCAP/.test(facts) && /2024-01-01 00:00:00\.000 UTC/.test(facts), `${rows} rows · ${imu} · ${facts.slice(0, 160)}`)
  await shot(page, 'overview')
  await page.locator('.ros-topics tr[data-topic="/battery"] button', { hasText: 'Chart' }).click()
  await waitAttr(page, `${panel('plot', '/battery')} .ros-panel-body`, 'ready', '1')
  const bat = await page.locator(`${panel('plot', '/battery')} .ros-panel-foot`).textContent()
  record('overview "+ Chart" adds a chart panel (battery voltage) and returns to the panels', (await page.locator(panel('plot', '/battery')).count()) === 1 && (await page.evaluate(() => document.body.dataset.rosView)) === 'panels' && /battery\.voltage/.test(bat), bat)
  await finish('demo-ros2-zstd.mcap', page, errors)
}

// ---- ROS 2 IDL schemas -------------------------------------------------------------------------------
{
  const { page, errors, state, ms } = await open('samples/ros/demo-ros2-idl.mcap')
  await waitAttr(page, `${panel('plot', '/imu')} .ros-panel-body`, 'ready', '1')
  await waitAttr(page, `${panel('image', '/camera/image_raw/compressed')} .ros-panel-body`, 'index', '0')
  await waitAttr(page, `${panel('cloud', '/points')} .ros-panel-body`, 'index', '0')
  await page.waitForTimeout(300)
  const raw = await pixels(page, panel('image', '/camera/image_raw'))
  const jpg = await pixels(page, panel('image', '/camera/image_raw/compressed'))
  const plot = await pixels(page, panel('plot', '/imu'))
  const legend = await page.locator(`${panel('plot', '/imu')} .ros-legend`).textContent()
  const info = await page.locator('.fp-toolbar .fp-info').textContent()
  record(`demo-ros2-idl.mcap: opens (${ms} ms); IDL-decoded images and Imu chart paint`, state === 'ready' && raw.w === 96 && raw.colours > 100 && jpg.w === 160 && jpg.colours > 100 && plot.ink > 0.01 && /linear_acceleration\.x/.test(legend) && /1,358/.test(info), `${info} · raw ${fmt(raw)} · jpeg ${fmt(jpg)} · chart ${fmt(plot)}`)
  const cloud = await pixels(page, panel('cloud', '/points'))
  record('demo-ros2-idl.mcap: PointCloud2 (PointField[] sequence from IDL) draws', cloud.ink > 0.01, fmt(cloud))
  await shot(page, 'idl-mcap-panels')
  await shotEl(page, panel('plot', '/imu'), 'idl-mcap-chart')
  // the union topic: bytes with the reason
  await page.selectOption('.fp-toolbar select[title="Add panel"]', { label: 'Messages · /demo/tagged' })
  await page.waitForFunction(() => /unsupported IDL construct/.test(document.querySelector('.ros-panel[data-topic="/demo/tagged"]')?.textContent ?? ''), null, { timeout: 15000, polling: 100 }).catch(() => {})
  const tagged = (await page.locator(`${panel('table', '/demo/tagged')} .ros-tree`).first().textContent().catch(() => '')) ?? ''
  record('demo-ros2-idl.mcap: a union in the IDL → bytes with "unsupported IDL construct: union"', /unsupported IDL construct: union/.test(tagged) && /shown as bytes/.test(tagged), tagged.slice(0, 200))
  await page.locator(panel('table', '/demo/tagged')).scrollIntoViewIfNeeded()
  await shotEl(page, panel('table', '/demo/tagged'), 'idl-mcap-union')
  await page.locator('.fp-toolbar button', { hasText: 'Overview' }).click()
  await page.waitForTimeout(200)
  const rows = await page.locator('.ros-topics tbody tr').allTextContents()
  const defs = await page.locator('.ros-topics td:nth-child(6)').allTextContents()
  const encs = await page.locator('.ros-topics td:nth-child(5)').allTextContents()
  const notes = await page.locator('.ros-notes').textContent()
  record('demo-ros2-idl.mcap overview: 19 topics defined from the file (cdr · ros2idl), the union topic shown as bytes, a note', rows.length === 20 && defs.filter((d) => d === 'file').length === 19 && defs.filter((d) => /none/.test(d)).length === 1 && encs.every((e) => e === 'cdr · ros2idl') && /union/.test(notes), `${defs.join(',')} · ${notes}`)
  await shot(page, 'idl-mcap-overview')
  await finish('demo-ros2-idl.mcap', page, errors)
}
{
  const { page, errors, state, ms } = await open('samples/ros/demo-ros2-idl.db3', 'light', 'ko')
  await waitAttr(page, `${panel('plot', '/imu')} .ros-panel-body`, 'ready', '1')
  await waitAttr(page, `${panel('image', '/camera/image_raw/compressed')} .ros-panel-body`, 'index', '0')
  await page.waitForTimeout(300)
  const raw = await pixels(page, panel('image', '/camera/image_raw'))
  const plot = await pixels(page, panel('plot', '/imu'))
  const dep = await page.locator(`${panel('image', '/camera/depth/image_raw')} .ros-img-meta`).textContent()
  record(`demo-ros2-idl.db3: opens (${ms} ms); IDL message_definitions decode (image, chart, 16UC1 depth)`, state === 'ready' && raw.colours > 100 && plot.ink > 0.01 && /16uc1/.test(dep), `raw ${fmt(raw)} · chart ${fmt(plot)} · ${dep}`)
  await shot(page, 'idl-db3-panels')
  await page.locator('.fp-toolbar button', { hasText: '개요' }).click()
  const defs = await page.locator('.ros-topics td:nth-child(6)').allTextContents()
  const encs = await page.locator('.ros-topics td:nth-child(5)').allTextContents()
  record('demo-ros2-idl.db3 overview: every topic defined from the file (ros2idl)', defs.length === 19 && defs.every((d) => d === '파일') && encs.every((e) => e === 'cdr · ros2idl'), `${defs.join(',')} · ${encs[0]}`)
  await shot(page, 'idl-db3-overview')
  await finish('demo-ros2-idl.db3', page, errors)
}

// ---- whole-file zstd: .db3.zstd against the uncompressed .db3 ------------------------------------------
{
  const counts = async (o) => {
    await o.page.locator('.fp-toolbar button', { hasText: 'Overview' }).click()
    await o.page.waitForTimeout(200)
    const rows = await o.page.$$eval('.ros-topics tbody tr', (trs) => trs.map((tr) => `${tr.dataset.topic}=${tr.querySelector('td:nth-child(3)')?.textContent}`))
    const facts = await o.page.locator('.ros-kv').textContent()
    return { rows, facts }
  }
  const p = await open('samples/ros/demo-ros2-jazzy.db3')
  const plain = await counts(p)
  await p.page.close()
  const z = await open('samples/ros/demo-ros2.db3.zstd')
  await waitAttr(z.page, `${panel('plot', '/imu')} .ros-panel-body`, 'ready', '1')
  await waitAttr(z.page, `${panel('image', '/camera/image_raw/compressed')} .ros-panel-body`, 'index', '0')
  await z.page.waitForTimeout(300)
  const raw = await pixels(z.page, panel('image', '/camera/image_raw'))
  const plot = await pixels(z.page, panel('plot', '/imu'))
  record('demo-ros2.db3.zstd: images and chart paint', raw.colours > 100 && plot.ink > 0.01, `raw ${fmt(raw)} · chart ${fmt(plot)}`)
  await shot(z.page, 'db3-zstd-panels')
  const zc = await counts(z)
  record(`demo-ros2.db3.zstd: opens (${z.ms} ms) through the compound suffix; overview counts equal demo-ros2-jazzy.db3's`, z.state === 'ready' && zc.rows.length === 19 && zc.rows.join() === plain.rows.join() && /Messages1,352/.test(zc.facts) && /zstd \(whole file\)/.test(zc.facts) && /Compressed file/.test(zc.facts), `${zc.rows.slice(0, 4).join(' ')} … · ${zc.facts.slice(0, 220)}`)
  await shot(z.page, 'db3-zstd-overview')
  await finish('demo-ros2.db3.zstd', z.page, z.errors)
}

// ---- every sample opens and decodes -------------------------------------------------------------
for (const [f, theme] of [
  ['demo-ros1.bag', 'light'],
  ['demo-ros1-bz2.bag', 'dark'],
  ['demo-ros1-lz4.bag', 'dark'],
  ['demo-ros1-unindexed.bag', 'dark'],
  ['demo-ros1-lz4.mcap', 'light'],
  ['demo-ros2-jazzy.db3', 'dark'],
  ['demo-ros2-humble.db3', 'light'],
  ['demo-ros2-zstd-msg.db3', 'dark']
]) {
  const { page, errors, state, ms } = await open(`samples/ros/${f}`, theme, f.includes('humble') ? 'ko' : 'en')
  await waitAttr(page, `${panel('plot', '/imu')} .ros-panel-body`, 'ready', '1')
  await waitAttr(page, `${panel('image', '/camera/image_raw/compressed')} .ros-panel-body`, 'index', '0')
  const raw = await pixels(page, panel('image', '/camera/image_raw'))
  const jpg = await pixels(page, panel('image', '/camera/image_raw/compressed'))
  const plot = await pixels(page, panel('plot', '/imu'))
  const info = await page.locator('.fp-toolbar .fp-info').textContent()
  record(`${f}: opens (${ms} ms), images and chart paint`, state === 'ready' && raw.colours > 100 && jpg.colours > 100 && plot.ink > 0.01 && /1,352/.test(info), `${info} · raw ${fmt(raw)} · jpeg ${fmt(jpg)}`)
  if (f.includes('humble')) {
    await page.locator('.fp-toolbar button', { hasText: '개요' }).click()
    const defs = await page.locator('.ros-topics td:nth-child(6)').allTextContents()
    const notes = await page.locator('.ros-notes').textContent()
    record('demo-ros2-humble.db3: no definitions in the file — every type decodes with built-in definitions', defs.length === 19 && defs.every((d) => d === '내장') && /내장 ROS 2 정의/.test(notes), `${defs.join(',')} · ${notes}`)
    await shot(page, 'humble-overview')
    await page.locator('.fp-toolbar button', { hasText: '패널' }).click()
    await page.waitForTimeout(300)
    const dep = await page.locator(`${panel('image', '/camera/depth/image_raw')} .ros-img-meta`).textContent()
    record('demo-ros2-humble.db3: 16UC1 depth in millimetres', /16uc1 · 800–4000 mm/.test(dep), dep)
    await shot(page, 'humble-panels')
  }
  if (f === 'demo-ros1-unindexed.bag') {
    const t = await page.locator('.fp-toolbar .fp-info').textContent()
    record('demo-ros1-unindexed.bag: scanned without an index (⚠ in the info)', /⚠/.test(t), t)
  }
  if (f === 'demo-ros1.bag') {
    // ROS1 Log levels and the seq field of the ROS1 header
    await page.locator('.fp-toolbar button', { hasText: 'Overview' }).click()
    const facts = await page.locator('.ros-kv').textContent()
    record('demo-ros1.bag: overview names ROS1 bag 2.0, its chunks and the index', /ROS1 bag 2\.0/.test(facts) && /Chunks\d+/.test(facts) && /present/.test(facts), facts.slice(0, 200))
    await page.locator('.fp-toolbar button', { hasText: 'Panels' }).click()
    await shot(page, 'ros1-light')
  }
  await finish(f, page, errors)
}

// ---- damaged files ---------------------------------------------------------------------------------
for (const f of ['broken.bag', 'broken.mcap', 'broken.db3', 'broken.db3.zstd']) {
  const { page, errors, state } = await open(`samples/${f}`)
  const msg = await page.evaluate(() => document.querySelector('.fp-state')?.textContent ?? '')
  record(`${f}: a clear error`, state === 'error' && msg.length > 30 && !/undefined|TypeError/.test(msg) && (f !== 'broken.db3.zstd' || /cut short/.test(msg)), msg.slice(0, 160))
  await shot(page, f.replace('.', '-'))
  await finish(f, page, errors)
}

writeFileSync(join(OUT, 'results.json'), JSON.stringify({ engine, date: new Date().toISOString(), results }, null, 2))
const failed = results.filter((r) => !r.ok).length
console.log(`${results.length - failed}/${results.length} passed (${engine}) → ${OUT}`)
await browser.close()
server.close()
process.exit(failed ? 1 : 0)

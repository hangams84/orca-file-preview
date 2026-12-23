// Builds the project documentation from the evidence folders:
//   docs/evidence/round-<n>/summary.json   (tools/verify.mjs)
//   docs/evidence/round-<n>/issues.json    (problems found in that round and how they were fixed)
//   docs/evidence/<area>/NOTES.md          (development notes per area)
// Writes docs/README.md, docs/index.html and SVG charts under docs/evidence/charts/.
//   node tools/build-docs.mjs
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DOCS = join(ROOT, 'docs')
const EV = join(DOCS, 'evidence')
mkdirSync(join(EV, 'charts'), { recursive: true })

// The format list comes from the READMEs ("Details by format"), so this document cannot fall behind them:
// field names from README.md (Korean) and README.en.md, one row per format from the English detail tables.
const readmeEn = readFileSync(join(ROOT, 'README.en.md'), 'utf8')
const readmeKo = readFileSync(join(ROOT, 'README.md'), 'utf8')
const fieldNames = (text) => [...text.matchAll(/<details><summary><b>([^<]+)<\/b>/g)].map((m) => m[1])
const fieldsKo = fieldNames(readmeKo)
const FIELDS = readmeEn
  .split('<details><summary><b>')
  .slice(1)
  .map((block, i) => {
    const en = block.slice(0, block.indexOf('</b>'))
    const rows = block
      .slice(0, block.indexOf('</details>'))
      .split('\n')
      .filter((l) => l.startsWith('| ') && !l.startsWith('| Format |') && !l.startsWith('| ---'))
      .map((l) => l.slice(2, -2).split(' | '))
      .filter((c) => c.length >= 3)
      .map(([format, exts, ...rest]) => ({ format, exts, what: rest.join(' | ').replace(/\]\(#/g, '](../README.en.md#') }))
    return { ko: fieldsKo[i] ?? en, en, rows }
  })
const formatCount = FIELDS.reduce((n, f) => n + f.rows.length, 0)
// Every extension the plugin registers must appear in the table.
const manifest = JSON.parse(readFileSync(join(ROOT, 'plugin', 'orca-plugin.json'), 'utf8'))
const registered = new Set(
  (manifest.contributes?.customEditors ?? []).flatMap((e) => e.extensions ?? [])
)
const listed = new Set(FIELDS.flatMap((f) => f.rows.flatMap((r) => [...r.exts.matchAll(/`(\.[^`]+)`/g)].map((m) => m[1]))))
const missing = [...registered].filter((x) => x && !listed.has(x))
if (!FIELDS.length || missing.length) {
  console.error(`build-docs: ${FIELDS.length} fields read from README.en.md; registered but not listed: ${missing.join(' ') || '-'}`)
  process.exit(1)
}

const rounds = existsSync(EV)
  ? readdirSync(EV)
      .filter((d) => /^round-\d+$/.test(d) && existsSync(join(EV, d, 'summary.json')))
      .map((d) => {
        const s = JSON.parse(readFileSync(join(EV, d, 'summary.json'), 'utf8'))
        const issuesPath = join(EV, d, 'issues.json')
        s.issues = existsSync(issuesPath) ? JSON.parse(readFileSync(issuesPath, 'utf8')) : []
        s.dir = d
        return s
      })
      .sort((a, b) => a.round - b.round)
  : []
// Real Orca installs on other operating systems (tools/platform-test).
const PLAT = join(EV, 'platforms')
const platforms = existsSync(PLAT)
  ? readdirSync(PLAT)
      .filter((d) => existsSync(join(PLAT, d, 'results.json')))
      .map((d) => ({ dir: d, ...JSON.parse(readFileSync(join(PLAT, d, 'results.json'), 'utf8')) }))
  : []
const platformHow = (p) => (p.dir.startsWith('macos') ? 'GitHub Actions macOS runner' : 'Docker on WSL2 (Xvfb)')
const areas = existsSync(EV)
  ? readdirSync(EV).filter((d) => existsSync(join(EV, d, 'NOTES.md')))
  : []

const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : 0)
function stats(r) {
  const h = r.harness ?? []
  const o = (r.orca ?? []).filter((x) => x.ok !== null)
  return {
    harnessPass: h.filter((x) => x.pass).length,
    harnessTotal: h.length,
    orcaPass: o.filter((x) => x.ok).length,
    orcaTotal: o.length,
    checksPass: r.checks.filter((c) => c.ok).length,
    checksTotal: r.checks.length,
    issues: r.issues.length,
    fixed: r.issues.filter((i) => i.status === 'fixed').length
  }
}

// ---- charts (static SVG, readable in both themes) ----
function barChart({ title, series, labels, max, unit, file }) {
  const W = 640
  const H = 280
  const pad = { l: 48, r: 16, t: 40, b: 48 }
  const iw = W - pad.l - pad.r
  const ih = H - pad.t - pad.b
  const group = iw / Math.max(1, labels.length)
  const bw = Math.min(36, (group - 16) / series.length)
  const y = (v) => pad.t + ih - (v / max) * ih
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="system-ui, sans-serif" font-size="12">`
  s += `<rect width="${W}" height="${H}" fill="#ffffff"/><text x="${pad.l}" y="22" font-size="14" font-weight="600" fill="#111827">${title}</text>`
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i
    s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="#e5e7eb"/><text x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end" fill="#6b7280">${Math.round(v)}${unit}</text>`
  }
  labels.forEach((lab, gi) => {
    const gx = pad.l + gi * group + (group - bw * series.length) / 2
    series.forEach((se, si) => {
      const v = se.values[gi] ?? 0
      const x = gx + si * bw
      s += `<rect x="${x + 2}" y="${y(v)}" width="${bw - 4}" height="${pad.t + ih - y(v)}" rx="3" fill="${se.color}"><title>${se.name}: ${v}${unit}</title></rect>`
      s += `<text x="${x + bw / 2}" y="${y(v) - 4}" text-anchor="middle" fill="#374151" font-size="10">${v}</text>`
    })
    s += `<text x="${pad.l + gi * group + group / 2}" y="${H - pad.b + 18}" text-anchor="middle" fill="#374151">${lab}</text>`
  })
  series.forEach((se, si) => {
    const lx = pad.l + si * 170
    s += `<rect x="${lx}" y="${H - 18}" width="10" height="10" rx="2" fill="${se.color}"/><text x="${lx + 16}" y="${H - 9}" fill="#374151">${se.name}</text>`
  })
  s += '</svg>\n'
  writeFileSync(join(EV, 'charts', file), s)
  return `evidence/charts/${file}`
}

const labels = rounds.map((r) => `Round ${r.round}`)
const st = rounds.map(stats)
const passChart = rounds.length
  ? barChart({
      title: 'Pass rate per verification round',
      labels,
      max: 100,
      unit: '%',
      file: 'pass-rate.svg',
      series: [
        { name: 'Browser harness', color: '#2563eb', values: st.map((x) => pct(x.harnessPass, x.harnessTotal)) },
        { name: 'Orca app shots', color: '#16a34a', values: st.map((x) => pct(x.orcaPass, x.orcaTotal)) },
        { name: 'Static checks', color: '#9333ea', values: st.map((x) => pct(x.checksPass, x.checksTotal)) }
      ]
    })
  : null
const issueChart = rounds.length
  ? barChart({
      title: 'Issues found and fixed per round',
      labels,
      max: Math.max(4, ...st.map((x) => x.issues)),
      unit: '',
      file: 'issues.svg',
      series: [
        { name: 'Found', color: '#f59e0b', values: st.map((x) => x.issues) },
        { name: 'Fixed', color: '#16a34a', values: st.map((x) => x.fixed) }
      ]
    })
  : null

// ---- Markdown ----
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, '<br>')
const md = []
md.push('# File Preview for Orca — 개발 문서 / Development docs', '')
md.push('Orca 데스크톱(Windows · macOS · Linux)과 브라우저/모바일 클라이언트에서 문서 · 이미지 · 3D/CAD · 전자 설계 · 로봇/시뮬레이션 · 게임 엔진 · 데이터/AI · 화학 · 의료 영상 파일을 **읽기 전용으로 미리보기** 하는 Orca 플러그인입니다.', '')
md.push('> HTML 버전: [index.html](index.html) · 원본 증빙 자료: [evidence/](evidence/)', '')
md.push('## 지원 형식 / Supported formats', '')
md.push(`${FIELDS.length}개 분야, ${formatCount}개 형식 / ${FIELDS.length} fields, ${formatCount} formats. 같은 확장자를 여러 분야가 쓰면(\`.sdf\` \`.xml\` \`.proto\` \`.mdl\` \`.bin\`) 미리보기 도구 막대의 분야 메뉴로 고릅니다 / Suffixes shared by several fields are switched with the preview's field menu ([README](../README.en.md#field-menu)).`, '')
md.push('| 분야 / Field | 형식 / Format | 확장자 / Extensions | 엔진 · 기능 / Engine · what you see |', '| --- | --- | --- | --- |')
for (const f of FIELDS) for (const [i, r] of f.rows.entries()) md.push(`| ${i ? '' : `**${f.ko}** / ${f.en}`} | ${r.format} | ${r.exts} | ${r.what} |`)
md.push('')
md.push('## 검증 라운드 요약 / Verification rounds', '')
if (rounds.length) {
  md.push(`![pass rate](${passChart})`, '', `![issues](${issueChart})`, '')
  md.push('| Round | 날짜 | 커밋 | 정적 검사 | 브라우저 하네스 | Orca 앱 | 발견/수정 |', '| --- | --- | --- | --- | --- | --- | --- |')
  rounds.forEach((r, i) => {
    const x = st[i]
    md.push(
      `| [${r.round}](#round-${r.round}) | ${r.date.slice(0, 16).replace('T', ' ')} | \`${r.commit}\` | ${x.checksPass}/${x.checksTotal} | ${x.harnessPass}/${x.harnessTotal} | ${x.orcaPass}/${x.orcaTotal} | ${x.issues}/${x.fixed} |`
    )
  })
  md.push('')
  for (const [i, r] of rounds.entries()) {
    md.push(`### Round ${r.round}`, '')
    md.push(`커밋 \`${r.commit}\` · ${r.date} · Orca ${r.orcaVersion} · ${r.platform}`, '')
    md.push('| 검사 | 결과 | 상세 |', '| --- | --- | --- |')
    for (const c of r.checks) md.push(`| ${c.name} | ${c.ok ? '✅' : '❌'} | ${esc(c.detail).slice(0, 300)} |`)
    md.push('')
    if (r.issues.length) {
      md.push('**발견된 문제와 조치 / Issues and fixes**', '', '| ID | 심각도 | 영역 | 문제 | 원인 | 조치 | 상태 |', '| --- | --- | --- | --- | --- | --- | --- |')
      for (const is of r.issues)
        md.push(`| ${is.id} | ${is.severity} | ${is.area} | ${esc(is.title)} | ${esc(is.cause)} | ${esc(is.fix)} | ${is.status} |`)
      md.push('')
    }
    const failed = (r.harness ?? []).filter((h) => !h.pass)
    if (failed.length) {
      md.push('<details><summary>하네스 실패 항목</summary>', '')
      for (const h of failed) md.push(`- ${h.profile} \`${h.file}\`: ${h.state} ${esc(h.checkError ?? '')} ${esc((h.errors ?? []).join('; ')).slice(0, 200)}`)
      md.push('', '</details>', '')
    }
    md.push(`증빙: [harness](evidence/${r.dir}/harness/) · [orca](evidence/${r.dir}/orca/) · [summary.json](evidence/${r.dir}/summary.json)`, '')
    void i
  }
} else {
  md.push('_아직 실행된 검증 라운드가 없습니다._', '')
}
if (platforms.length) {
  md.push('## 운영체제별 Orca 설치 테스트 / Platform tests', '')
  md.push('각 환경에 Orca를 새로 설치하고 플러그인을 폴더에서 설치(승인 포함)한 뒤 검사·단위 테스트·전 픽스처 마운트·실제 렌더 캡처를 수행했습니다.', '')
  md.push('| 환경 | 방식 | Orca | 검사 | 렌더 |', '| --- | --- | --- | --- | --- |')
  for (const p of platforms)
    md.push(`| ${p.os} | ${platformHow(p)} | ${p.orcaVersion} | ${p.checks.filter((c) => c.ok).length}/${p.checks.length} | [contact sheet](evidence/platforms/${p.dir}/contact-sheet.png) · [summary](evidence/platforms/${p.dir}/summary.md) |`)
  md.push('')
  const inst = readdirSync(PLAT).filter((d) => existsSync(join(PLAT, d, 'installer.md')) || existsSync(join(PLAT, d, 'installer', 'installer.md')))
  if (inst.length) {
    md.push('설치/제거 스크립트(`installer/`) 테스트: ' + inst.map((d) => `[${d}](evidence/platforms/${d}/${existsSync(join(PLAT, d, 'installer.md')) ? 'installer.md' : 'installer/installer.md'})`).join(' · '), '')
  }
}
if (areas.length) {
  md.push('## 영역별 개발 노트 / Development notes', '')
  for (const a of areas) md.push(`- [${a}](evidence/${a}/NOTES.md)`)
  md.push('')
}
md.push('## 구조 / Architecture', '')
md.push(
  '```text',
  'plugin/                     # 배포되는 Orca 플러그인 (orca-plugin.json, editor/, panel/, vendor/)',
  '  editor/main.ts · app.ts   # 확장자 · 내용 판별 → 렌더러 디스패처, 분야 메뉴, 파일 변경 시 재렌더',
  '  editor/core/              # 툴바, 줌/핀치, 인코딩 감지, i18n, 분야 정의(fields.ts), Rust 코어 로더(wasm.ts)',
  '  editor/renderers/*.ts     # 형식별 렌더러 (지연 로딩)',
  '  panel/                    # File Preview 패널 (큰 파일 · 작업 공간 밖 파일, 범위 읽기)',
  '  vendor/                   # esbuild 로 번들한 서드파티 ESM과 fpcore.wasm (네트워크 없음)',
  'rust/fpcore/                # Rust 계산 코어 (tools/build-rust.mjs → WebAssembly)',
  'largefile-plugin/           # Large File 확장 (별도 플러그인)',
  'dwg-plugin/                 # File Preview DWG (별도 플러그인, GPL)',
  'installer/                  # Windows · macOS · Linux 설치 스크립트',
  'samples/                    # 테스트 픽스처 · 샘플 갤러리',
  'tools/harness/              # Orca 유사 CSP + 모의 호스트 브라우저 하네스 (Playwright)',
  'tools/verify.mjs            # 검증 라운드 실행기',
  'tools/build-docs.mjs        # 이 문서 생성기 (지원 형식 표는 README에서 읽음)',
  'docs/evidence/              # 라운드별 스크린샷 · 결과 · 차트',
  '```',
  ''
)
writeFileSync(join(DOCS, 'README.md'), md.join('\n'))

// ---- HTML ----
const h = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
// Inline Markdown of the README cells (code spans, bold, links) as HTML.
const inl = (s) =>
  h(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
const gallery = (r) => {
  const items = []
  for (const x of r.harness ?? [])
    items.push({ src: `evidence/${r.dir}/harness/${x.shot}`, cap: `${x.file} · ${x.profile}`, ok: x.pass, kind: x.profile })
  for (const x of r.orca ?? [])
    if (x.shot) items.push({ src: `evidence/${r.dir}/orca/${x.shot}`, cap: `${x.file} · Orca ${x.size}`, ok: x.ok, kind: `orca-${x.size}` })
  return items
}
const roundHtml = rounds
  .map((r, i) => {
    const x = st[i]
    const items = gallery(r)
    const kinds = [...new Set(items.map((it) => it.kind))]
    return `<section class="round" id="round-${r.round}">
  <h3>Round ${r.round} <small>${h(r.date.slice(0, 16).replace('T', ' '))} · <code>${h(r.commit)}</code> · Orca ${h(r.orcaVersion)}</small></h3>
  <div class="kpis">
    <div><b>${x.checksPass}/${x.checksTotal}</b><span>정적 검사</span></div>
    <div><b>${x.harnessPass}/${x.harnessTotal}</b><span>브라우저 하네스</span></div>
    <div><b>${x.orcaPass}/${x.orcaTotal}</b><span>Orca 앱</span></div>
    <div><b>${x.issues}/${x.fixed}</b><span>발견 / 수정</span></div>
  </div>
  <table><thead><tr><th>검사</th><th>결과</th><th>상세</th></tr></thead><tbody>
  ${r.checks.map((c) => `<tr><td>${h(c.name)}</td><td>${c.ok ? '✅' : '❌'}</td><td><pre>${h(c.detail).slice(0, 600)}</pre></td></tr>`).join('')}
  </tbody></table>
  ${
    r.issues.length
      ? `<h4>발견된 문제와 조치</h4><table><thead><tr><th>ID</th><th>심각도</th><th>영역</th><th>문제</th><th>원인</th><th>조치</th><th>상태</th></tr></thead><tbody>${r.issues
          .map(
            (is) =>
              `<tr><td>${h(is.id)}</td><td><span class="sev ${h(is.severity)}">${h(is.severity)}</span></td><td>${h(is.area)}</td><td>${h(is.title)}</td><td>${h(is.cause)}</td><td>${h(is.fix)}</td><td>${h(is.status)}</td></tr>`
          )
          .join('')}</tbody></table>`
      : ''
  }
  <details><summary>스크린샷 ${items.length}장</summary>
    <div class="filters">${['all', ...kinds].map((k) => `<button data-k="${h(k)}">${h(k)}</button>`).join('')}</div>
    <div class="grid">${items
      .map(
        (it) =>
          `<figure data-k="${h(it.kind)}" class="${it.ok ? '' : 'bad'}"><a href="${h(it.src)}" target="_blank"><img loading="lazy" src="${h(it.src)}" alt="${h(it.cap)}"></a><figcaption>${it.ok ? '✅' : '❌'} ${h(it.cap)}</figcaption></figure>`
      )
      .join('')}</div>
  </details>
</section>`
  })
  .join('\n')

const html = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>File Preview Docs</title>
<style>
:root { --bg:#ffffff; --fg:#111827; --muted:#6b7280; --card:#f9fafb; --border:#e5e7eb; --accent:#2563eb; --ok:#16a34a; --bad:#dc2626; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --bg:#0b0f17; --fg:#e5e7eb; --muted:#9ca3af; --card:#111827; --border:#1f2937; --accent:#60a5fa; } }
:root[data-theme="dark"] { --bg:#0b0f17; --fg:#e5e7eb; --muted:#9ca3af; --card:#111827; --border:#1f2937; --accent:#60a5fa; }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--fg); font:15px/1.6 system-ui, -apple-system, "Segoe UI", "Malgun Gothic", sans-serif; }
main { max-width: 1120px; margin: 0 auto; padding: 24px 16px 64px; }
h1 { font-size: 28px; margin: 0 0 4px; } h2 { margin-top: 40px; border-bottom: 1px solid var(--border); padding-bottom: 6px; }
h3 small { font-weight: 400; color: var(--muted); font-size: 13px; }
p.lead { color: var(--muted); margin-top: 0; }
table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 14px; display: block; overflow-x: auto; }
th, td { border: 1px solid var(--border); padding: 6px 8px; text-align: left; vertical-align: top; }
th { background: var(--card); }
pre { margin: 0; white-space: pre-wrap; font-size: 12px; }
code { font-size: 13px; }
.kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; margin: 12px 0; }
.kpis div { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; }
.kpis b { display: block; font-size: 22px; } .kpis span { color: var(--muted); font-size: 13px; }
.charts { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; }
.charts img { width: 100%; height: auto; border: 1px solid var(--border); border-radius: 10px; background: #fff; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; margin-top: 10px; }
figure { margin: 0; background: var(--card); border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
figure.bad { border-color: var(--bad); }
figure img { width: 100%; height: 150px; object-fit: cover; object-position: top; display: block; background: #fff; }
figcaption { font-size: 12px; padding: 4px 8px; color: var(--muted); word-break: break-all; }
.filters { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.filters button { border: 1px solid var(--border); background: var(--card); color: var(--fg); border-radius: 999px; padding: 2px 10px; cursor: pointer; }
.filters button.on { background: var(--accent); color: #fff; border-color: var(--accent); }
.sev { padding: 1px 6px; border-radius: 4px; font-size: 12px; background: var(--card); }
.sev.high { color: #fff; background: var(--bad); } .sev.medium { background: #f59e0b; color: #111; }
details summary { cursor: pointer; color: var(--accent); }
.toggle { position: fixed; top: 10px; right: 12px; border:1px solid var(--border); background: var(--card); color: var(--fg); border-radius: 8px; padding: 4px 10px; cursor: pointer; }
</style></head>
<body><button class="toggle" id="theme" type="button">◐</button><main>
<h1>File Preview for Orca</h1>
<p class="lead">Orca 데스크톱(Windows · macOS · Linux)과 브라우저/모바일 클라이언트에서 문서 · 이미지 · 3D/CAD · 전자 설계 · 로봇/시뮬레이션 · 게임 엔진 · 데이터/AI · 화학 · 의료 영상 파일을 읽기 전용으로 미리보기 하는 플러그인 — 개발 및 검증 기록</p>
<h2>지원 형식</h2>
<p>${FIELDS.length}개 분야, ${formatCount}개 형식. 같은 확장자를 여러 분야가 쓰면(<code>.sdf</code> <code>.xml</code> <code>.proto</code> <code>.mdl</code> <code>.bin</code>) 미리보기 도구 막대의 분야 메뉴로 고릅니다.</p>
${FIELDS.map((f) => `<details${f === FIELDS[0] ? ' open' : ''}><summary>${h(f.ko)} / ${h(f.en)} (${f.rows.length})</summary><table><thead><tr><th>형식</th><th>확장자</th><th>엔진 · 기능</th></tr></thead><tbody>${f.rows.map((r) => `<tr><td>${inl(r.format)}</td><td>${r.exts.split(/\s+/).filter((x) => x.startsWith('`')).map((x) => `<code>${h(x.replace(/`/g, ''))}</code>`).join(' ')}</td><td>${inl(r.what)}</td></tr>`).join('')}</tbody></table></details>`).join('\n')}
<h2>검증 라운드</h2>
${rounds.length ? `<div class="charts"><img src="${passChart}" alt="pass rate per round"><img src="${issueChart}" alt="issues per round"></div>` : '<p>아직 실행된 검증 라운드가 없습니다.</p>'}
${roundHtml}
${platforms.length ? `<h2>운영체제별 Orca 설치 테스트</h2><p>각 환경에 Orca를 새로 설치하고 플러그인을 설치(승인 포함)한 뒤 검사 · 단위 테스트 · 전 픽스처 마운트 · 실제 렌더 캡처를 수행했습니다.</p>
<div class="kpis">${platforms.map((p) => `<div><b>${p.checks.filter((c) => c.ok).length}/${p.checks.length}</b><span>${h(p.os)} · ${h(platformHow(p))} · Orca ${h(p.orcaVersion)}</span></div>`).join('')}</div>
<div class="grid">${platforms.map((p) => `<figure><a href="evidence/platforms/${h(p.dir)}/contact-sheet.png" target="_blank"><img loading="lazy" src="evidence/platforms/${h(p.dir)}/contact-sheet.png" alt="${h(p.os)}"></a><figcaption>${h(p.os)} · <a href="evidence/platforms/${h(p.dir)}/summary.md">summary</a></figcaption></figure>`).join('')}</div>` : ''}
${areas.length ? `<h2>영역별 개발 노트</h2><ul>${areas.map((a) => `<li><a href="evidence/${a}/NOTES.md">${h(a)}</a> · <a href="evidence/${a}/results.md">results</a></li>`).join('')}</ul>` : ''}
<p style="color:var(--muted);font-size:13px;margin-top:40px">Generated by tools/build-docs.mjs · ${new Date().toISOString()}</p>
</main>
<script>
document.querySelectorAll('.round').forEach((sec) => {
  const btns = sec.querySelectorAll('.filters button');
  const set = (k) => { btns.forEach((b) => b.classList.toggle('on', b.dataset.k === k));
    sec.querySelectorAll('figure').forEach((f) => { f.style.display = k === 'all' || f.dataset.k === k ? '' : 'none'; }); };
  btns.forEach((b) => b.addEventListener('click', () => set(b.dataset.k))); if (btns.length) set('all');
});
document.getElementById('theme').addEventListener('click', () => {
  const r = document.documentElement; const dark = r.dataset.theme ? r.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  r.dataset.theme = dark ? 'light' : 'dark';
});
</script>
</body></html>
`
writeFileSync(join(DOCS, 'index.html'), html)
console.log(`docs: ${rounds.length} rounds, ${areas.length} area notes → docs/README.md, docs/index.html`)

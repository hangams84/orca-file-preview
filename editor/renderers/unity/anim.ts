/** Animation clips (.anim, AnimationClip class 74) and animator controllers (.controller: AnimatorController
 *  91, AnimatorStateMachine 1107, AnimatorState 1102, AnimatorStateTransition 1101, BlendTree 206). Pure data. */
import { isList, isMap, num, ref, str, type Ref, type UnityDoc, type UnityFile, type YValue } from './yaml.ts'

export interface Key {
  time: number
  /** One value per component (1 for float curves, 3 for vectors, 4 for quaternions). */
  value: number[]
  inSlope: number[]
  outSlope: number[]
}

export type CurveKind = 'position' | 'rotation' | 'euler' | 'scale' | 'float' | 'pptr'

export interface Curve {
  kind: CurveKind
  path: string
  attribute: string
  classId: number
  keys: Key[]
  /** PPtr curves: the referenced objects (sprites …) per key. */
  refs?: (Ref | null)[]
}

export interface ClipInfo {
  name: string
  sampleRate: number
  wrapMode: number
  legacy: boolean
  start: number
  stop: number
  loop: boolean
  length: number
  curves: Curve[]
  /** Scalar curves for the plot: editor curves when stored, else the vector curves split per axis. */
  plot: { label: string; keys: Key[] }[]
  events: { time: number; functionName: string; data: string }[]
}

const COMPONENTS: Record<CurveKind, string[]> = {
  position: ['x', 'y', 'z'],
  euler: ['x', 'y', 'z'],
  scale: ['x', 'y', 'z'],
  rotation: ['x', 'y', 'z', 'w'],
  float: [],
  pptr: []
}

const ATTR: Record<CurveKind, string> = {
  position: 'm_LocalPosition',
  rotation: 'm_LocalRotation',
  euler: 'localEulerAnglesRaw',
  scale: 'm_LocalScale',
  float: '',
  pptr: ''
}

function values(v: YValue | undefined, comps: string[]): number[] {
  if (!comps.length) return [num(v)]
  if (!isMap(v)) return comps.map(() => NaN)
  return comps.map((c) => num(v[c]))
}

function readCurves(list: YValue | undefined, kind: CurveKind, max: number): Curve[] {
  if (!isList(list)) return []
  const out: Curve[] = []
  for (const item of list.slice(0, max)) {
    if (!isMap(item)) continue
    const comps = COMPONENTS[kind]
    const keys: Key[] = []
    const refs: (Ref | null)[] = []
    if (kind === 'pptr') {
      const c = item.curve
      if (isList(c)) {
        for (const k of c) {
          if (!isMap(k)) continue
          keys.push({ time: num(k.time), value: [NaN], inSlope: [0], outSlope: [0] })
          refs.push(ref(k.value))
        }
      }
    } else {
      const curve = isMap(item.curve) ? item.curve.m_Curve : undefined
      if (isList(curve)) {
        for (const k of curve) {
          if (!isMap(k)) continue
          keys.push({ time: num(k.time), value: values(k.value, comps), inSlope: values(k.inSlope, comps), outSlope: values(k.outSlope, comps) })
        }
      }
    }
    out.push({
      kind,
      path: str(item.path),
      attribute: str(item.attribute) || ATTR[kind],
      classId: Number(str(item.classID)) || (kind === 'float' || kind === 'pptr' ? 0 : 4),
      keys,
      refs: kind === 'pptr' ? refs : undefined
    })
  }
  return out
}

export function clipInfo(d: UnityDoc, maxCurves = 2000): ClipInfo {
  const b = d.body
  const curves = [
    ...readCurves(b.m_PositionCurves, 'position', maxCurves),
    ...readCurves(b.m_RotationCurves, 'rotation', maxCurves),
    ...readCurves(b.m_EulerCurves, 'euler', maxCurves),
    ...readCurves(b.m_ScaleCurves, 'scale', maxCurves),
    ...readCurves(b.m_FloatCurves, 'float', maxCurves),
    ...readCurves(b.m_PPtrCurves, 'pptr', maxCurves)
  ]
  const editor = readCurves(b.m_EditorCurves, 'float', maxCurves)
  const plot: ClipInfo['plot'] = []
  const label = (c: Curve, attr: string) => (c.path ? `${c.path} : ${attr}` : attr)
  if (editor.length) for (const c of editor) plot.push({ label: label(c, c.attribute), keys: c.keys })
  else {
    for (const c of curves) {
      if (c.kind === 'pptr') continue
      const comps = COMPONENTS[c.kind]
      if (!comps.length) plot.push({ label: label(c, c.attribute), keys: c.keys })
      else
        comps.forEach((axis, i) =>
          plot.push({
            label: label(c, `${c.attribute}.${axis}`),
            keys: c.keys.map((k) => ({ time: k.time, value: [k.value[i]], inSlope: [k.inSlope[i]], outSlope: [k.outSlope[i]] }))
          })
        )
    }
  }
  const s = isMap(b.m_AnimationClipSettings) ? b.m_AnimationClipSettings : undefined
  let maxTime = 0
  for (const c of curves) for (const k of c.keys) if (Number.isFinite(k.time) && k.time > maxTime) maxTime = k.time
  const start = num(s?.m_StartTime)
  const stop = num(s?.m_StopTime)
  const events: ClipInfo['events'] = []
  if (isList(b.m_Events)) {
    for (const e of b.m_Events) if (isMap(e)) events.push({ time: num(e.time), functionName: str(e.functionName), data: str(e.data) })
  }
  return {
    name: str(b.m_Name),
    sampleRate: num(b.m_SampleRate),
    wrapMode: num(b.m_WrapMode),
    legacy: b.m_Legacy === '1',
    start: Number.isFinite(start) ? start : 0,
    stop: Number.isFinite(stop) ? stop : maxTime,
    loop: s?.m_LoopTime === '1',
    length: Number.isFinite(stop) && Number.isFinite(start) && stop > start ? stop - start : maxTime,
    curves,
    plot,
    events
  }
}

/** Value of a scalar curve at `t`: cubic Hermite between keys with their slopes (infinite slopes step). */
export function evaluate(keys: Key[], t: number): number {
  if (!keys.length) return NaN
  if (t <= keys[0].time) return keys[0].value[0]
  const last = keys[keys.length - 1]
  if (t >= last.time) return last.value[0]
  let i = 0
  while (i < keys.length - 2 && keys[i + 1].time < t) i++
  const a = keys[i]
  const b = keys[i + 1]
  const dt = b.time - a.time
  if (!(dt > 0)) return b.value[0]
  const m0 = a.outSlope[0]
  const m1 = b.inSlope[0]
  if (!Number.isFinite(m0) || !Number.isFinite(m1)) return a.value[0]
  const s = (t - a.time) / dt
  const s2 = s * s
  const s3 = s2 * s
  return (2 * s3 - 3 * s2 + 1) * a.value[0] + (s3 - 2 * s2 + s) * dt * m0 + (-2 * s3 + 3 * s2) * b.value[0] + (s3 - s2) * dt * m1
}

// ------------------------------------------------------------------------------------- animator controllers

export const PARAM_TYPES: Record<string, string> = { '1': 'Float', '3': 'Int', '4': 'Bool', '9': 'Trigger' }
export const CONDITION_MODES: Record<string, string> = { '1': 'is true', '2': 'is false', '3': '>', '4': '<', '6': '==', '7': '!=' }

export interface Condition {
  mode: string
  parameter: string
  threshold: string
}

export interface Transition {
  id: string
  name: string
  /** Destination state fileID, or '' (exit / state machine). */
  to: string
  toMachine: string
  exit: boolean
  hasExitTime: boolean
  exitTime: number
  duration: number
  conditions: Condition[]
  muted: boolean
  solo: boolean
}

export interface StateInfo {
  id: string
  name: string
  x: number
  y: number
  speed: number
  tag: string
  motion: Ref | null
  motionName: string
  blendTree: boolean
  transitions: Transition[]
}

export interface MachineInfo {
  id: string
  name: string
  states: StateInfo[]
  machines: { id: string; name: string; x: number; y: number }[]
  defaultState: string
  any: Transition[]
  entry: Transition[]
  anyPos: [number, number]
  entryPos: [number, number]
  exitPos: [number, number]
}

export interface LayerInfo {
  name: string
  weight: number
  blending: string
  machine: MachineInfo | null
}

export interface ControllerInfo {
  name: string
  parameters: { name: string; type: string; value: string }[]
  layers: LayerInfo[]
}

function pos(v: YValue | undefined): [number, number] {
  if (!isMap(v)) return [0, 0]
  const x = num(v.x)
  const y = num(v.y)
  return [Number.isFinite(x) ? x : 0, Number.isFinite(y) ? y : 0]
}

function transition(file: UnityFile, id: string): Transition | null {
  const d = file.byId.get(id)
  if (!d) return null
  const b = d.body
  const conditions: Condition[] = []
  if (isList(b.m_Conditions)) {
    for (const c of b.m_Conditions) {
      if (!isMap(c)) continue
      conditions.push({ mode: CONDITION_MODES[str(c.m_ConditionMode)] ?? str(c.m_ConditionMode), parameter: str(c.m_ConditionEvent), threshold: str(c.m_EventTreshold ?? c.m_EventThreshold) })
    }
  }
  return {
    id,
    name: str(b.m_Name),
    to: ref(b.m_DstState)?.fileID ?? '0',
    toMachine: ref(b.m_DstStateMachine)?.fileID ?? '0',
    exit: b.m_IsExit === '1',
    hasExitTime: b.m_HasExitTime === '1',
    exitTime: num(b.m_ExitTime),
    duration: num(b.m_TransitionDuration),
    conditions,
    muted: b.m_Mute === '1',
    solo: b.m_Solo === '1'
  }
}

function transitions(file: UnityFile, v: YValue | undefined): Transition[] {
  if (!isList(v)) return []
  const out: Transition[] = []
  for (const r of v.slice(0, 5000)) {
    const id = ref(r)?.fileID
    const t = id ? transition(file, id) : null
    if (t) out.push(t)
  }
  return out
}

function machine(file: UnityFile, id: string, nameOf: (r: Ref | null) => string, depth = 0): MachineInfo | null {
  const d = file.byId.get(id)
  if (!d || depth > 32) return null
  const b = d.body
  const states: StateInfo[] = []
  if (isList(b.m_ChildStates)) {
    for (const cs of b.m_ChildStates.slice(0, 5000)) {
      if (!isMap(cs)) continue
      const sid = ref(cs.m_State)?.fileID
      const s = sid ? file.byId.get(sid) : undefined
      if (!s || !sid) continue
      const [x, y] = pos(cs.m_Position)
      const motion = ref(s.body.m_Motion)
      const md = motion && !motion.guid ? file.byId.get(motion.fileID) : undefined
      states.push({
        id: sid,
        name: str(s.body.m_Name),
        x,
        y,
        speed: num(s.body.m_Speed),
        tag: str(s.body.m_Tag),
        motion,
        motionName: md ? `${str(md.body.m_Name)}${md.classId === 206 ? ' (Blend Tree)' : ''}` : nameOf(motion),
        blendTree: md?.classId === 206 || md?.type === 'BlendTree',
        transitions: transitions(file, s.body.m_Transitions)
      })
    }
  }
  const machines: MachineInfo['machines'] = []
  if (isList(b.m_ChildStateMachines)) {
    for (const cm of b.m_ChildStateMachines.slice(0, 1000)) {
      if (!isMap(cm)) continue
      const mid = ref(cm.m_StateMachine)?.fileID
      const md = mid ? file.byId.get(mid) : undefined
      if (!md || !mid) continue
      const [x, y] = pos(cm.m_Position)
      machines.push({ id: mid, name: str(md.body.m_Name), x, y })
    }
  }
  return {
    id,
    name: str(b.m_Name),
    states,
    machines,
    defaultState: ref(b.m_DefaultState)?.fileID ?? '0',
    any: transitions(file, b.m_AnyStateTransitions),
    entry: transitions(file, b.m_EntryTransitions),
    anyPos: pos(b.m_AnyStatePosition),
    entryPos: pos(b.m_EntryPosition),
    exitPos: pos(b.m_ExitPosition)
  }
}

export function controllerInfo(file: UnityFile, d: UnityDoc, nameOf: (r: Ref | null) => string): ControllerInfo {
  const b = d.body
  const parameters: ControllerInfo['parameters'] = []
  if (isList(b.m_AnimatorParameters)) {
    for (const p of b.m_AnimatorParameters) {
      if (!isMap(p)) continue
      const type = PARAM_TYPES[str(p.m_Type)] ?? str(p.m_Type)
      const value = type === 'Float' ? str(p.m_DefaultFloat) : type === 'Int' ? str(p.m_DefaultInt) : type === 'Bool' ? (p.m_DefaultBool === '1' ? 'true' : 'false') : ''
      parameters.push({ name: str(p.m_Name), type, value })
    }
  }
  const layers: LayerInfo[] = []
  if (isList(b.m_AnimatorLayers)) {
    for (const l of b.m_AnimatorLayers) {
      if (!isMap(l)) continue
      const mid = ref(l.m_StateMachine)?.fileID
      layers.push({
        name: str(l.m_Name),
        weight: num(l.m_DefaultWeight),
        blending: l.m_BlendingMode === '1' ? 'Additive' : 'Override',
        machine: mid ? machine(file, mid, nameOf) : null
      })
    }
  }
  return { name: str(b.m_Name), parameters, layers }
}

/** A sub-state machine by id (for drilling into nested machines). */
export function subMachine(file: UnityFile, id: string, nameOf: (r: Ref | null) => string): MachineInfo | null {
  return machine(file, id, nameOf)
}

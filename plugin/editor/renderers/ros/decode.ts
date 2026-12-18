/** One decoder per topic, chosen by its message encoding: ROS1 / CDR through the definitions, JSON,
 *  protobuf through the channel's FileDescriptorSet. Topics without a usable definition decode to a
 *  byte view (shown as hex). */
import { decodeJson, makeDecoder, type Decoder, type Msg } from './deserialize.ts'
import type { Topic } from './model.ts'
import { decodeProto, parseDescriptorSet } from './protobuf.ts'

/** A message whose type could not be decoded. */
export interface RawMsg {
  __raw: Uint8Array
  __why: string
}

export const isRaw = (m: unknown): m is RawMsg => !!m && typeof m === 'object' && '__raw' in (m as object)

const cache = new WeakMap<Topic, Decoder>()

export function decoderFor(topic: Topic): Decoder {
  const hit = cache.get(topic)
  if (hit) return hit
  let d: Decoder
  const raw = (why: string): Decoder => (bytes) => ({ __raw: bytes, __why: why }) as unknown as Msg
  if ((topic.encoding === 'ros1' || topic.encoding === 'cdr') && topic.registry?.complete) {
    d = makeDecoder(topic.registry, topic.encoding)
  } else if (topic.encoding === 'json') {
    d = decodeJson
  } else if (topic.encoding === 'protobuf' && topic.protoSchema) {
    try {
      const types = parseDescriptorSet(topic.protoSchema)
      d = (bytes) => decodeProto(types, topic.type, bytes)
    } catch {
      d = (bytes) => decodeProto(new Map(), '', bytes)
    }
  } else if (topic.encoding === 'ros1' || topic.encoding === 'cdr') {
    d = raw(topic.registry?.unsupported ? `idl:${topic.registry.unsupported}` : topic.registry?.missing.size ? `missing:${[...topic.registry.missing].join(', ')}` : 'no-definition')
  } else d = raw(`encoding:${topic.encoding}`)
  cache.set(topic, d)
  return d
}

/** True when the topic decodes into fields (not bytes). */
export const decodable = (t: Topic) => t.defSource !== 'none'

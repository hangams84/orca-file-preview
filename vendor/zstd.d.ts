/** fzstd 0.1 (MIT): Zstandard decompression. `buf`: an output buffer of the exact decompressed size when known. */
export function decompress(dat: Uint8Array, buf?: Uint8Array): Uint8Array
/** fzstd's streaming decompressor: push compressed chunks (several frames and skippable frames included);
 *  `ondata` receives each decompressed block (valid only during the call: copy it) and finally `final`. */
export class Decompress {
  constructor(ondata?: (data: Uint8Array, final: boolean) => void)
  ondata: (data: Uint8Array, final: boolean) => void
  push(chunk: Uint8Array, final?: boolean): void
}

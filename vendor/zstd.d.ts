/** fzstd 0.1 (MIT): Zstandard decompression. `buf`: an output buffer of the exact decompressed size when known. */
export function decompress(dat: Uint8Array, buf?: Uint8Array): Uint8Array

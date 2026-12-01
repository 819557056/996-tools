export function convertHexToBin(hex: string): string {
  return (
    hex
      .match(/.{1}/g)
      ?.map((d) => parseInt(d, 16).toString(2).padStart(4, '0'))
      .join('') ?? ''
  )
}

// ============================================================================
// Pure TypeScript Keccak-f[1600] sponge for genuine NIST FIPS 202 SHA-3 (0x06)
// and legacy Keccak (0x01)
// ============================================================================

const KECCAK_RC: readonly bigint[] = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
]

const KECCAK_ROTC = [
  1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 2, 14,
  27, 41, 56, 8, 25, 43, 62, 18, 39, 61, 20, 44,
]

const KECCAK_PILN = [
  10, 7, 11, 17, 18, 3, 5, 16, 8, 21, 24, 4,
  15, 23, 19, 13, 12, 2, 20, 14, 22, 9, 6, 1,
]

const MASK_64 = 0xffffffffffffffffn

function rotl64(x: bigint, n: number): bigint {
  return ((x << BigInt(n)) | (x >> BigInt(64 - n))) & MASK_64
}

function keccakF1600(state: BigUint64Array) {
  const bc = new BigUint64Array(5)
  for (let round = 0; round < 24; round++) {
    // Theta
    for (let i = 0; i < 5; i++) {
      bc[i] = state[i] ^ state[i + 5] ^ state[i + 10] ^ state[i + 15] ^ state[i + 20]
    }
    for (let i = 0; i < 5; i++) {
      const t = bc[(i + 4) % 5] ^ rotl64(bc[(i + 1) % 5], 1)
      for (let j = 0; j < 25; j += 5) {
        state[j + i] ^= t
      }
    }
    // Rho & Pi
    let t = state[1]
    for (let i = 0; i < 24; i++) {
      const j = KECCAK_PILN[i]
      const tmp = state[j]
      state[j] = rotl64(t, KECCAK_ROTC[i])
      t = tmp
    }
    // Chi
    for (let j = 0; j < 25; j += 5) {
      for (let i = 0; i < 5; i++) bc[i] = state[j + i]
      for (let i = 0; i < 5; i++) {
        state[j + i] ^= (~bc[(i + 1) % 5] & MASK_64) & bc[(i + 2) % 5]
      }
    }
    // Iota
    state[0] ^= KECCAK_RC[round]
  }
}

function keccakSponge(input: Uint8Array, rateBytes: number, outputBytes: number, suffix: number): string {
  const state = new BigUint64Array(25)
  const stateBytes = new Uint8Array(state.buffer) // Note: Little-Endian on all modern JS engines; use DataView for endian safety
  const view = new DataView(state.buffer)

  const absorbBlock = (block: Uint8Array, offset: number) => {
    for (let i = 0; i < rateBytes; i += 8) {
      const lo =
        block[offset + i] |
        (block[offset + i + 1] << 8) |
        (block[offset + i + 2] << 16) |
        ((block[offset + i + 3] << 24) >>> 0)
      const hi =
        block[offset + i + 4] |
        (block[offset + i + 5] << 8) |
        (block[offset + i + 6] << 16) |
        ((block[offset + i + 7] << 24) >>> 0)
      const lane = (BigInt(hi >>> 0) << 32n) | BigInt(lo >>> 0)
      state[i >>> 3] ^= lane
    }
    keccakF1600(state)
  }

  let offset = 0
  while (offset + rateBytes <= input.length) {
    absorbBlock(input, offset)
    offset += rateBytes
  }

  const tail = new Uint8Array(rateBytes)
  tail.set(input.subarray(offset))
  tail[input.length - offset] = suffix
  tail[rateBytes - 1] |= 0x80
  absorbBlock(tail, 0)

  // Squeeze (single block suffices since outputBytes <= rateBytes for SHA3-256/512)
  const out = new Uint8Array(outputBytes)
  for (let i = 0; i < 25; i++) {
    view.setBigUint64(i * 8, state[i], true)
  }
  out.set(stateBytes.subarray(0, outputBytes))

  let hex = ''
  for (let i = 0; i < out.length; i++) {
    hex += out[i].toString(16).padStart(2, '0')
  }
  return hex
}

export function sha3_256(text: string): string {
  return keccakSponge(new TextEncoder().encode(text), 136, 32, 0x06)
}

export function sha3_512(text: string): string {
  return keccakSponge(new TextEncoder().encode(text), 72, 64, 0x06)
}

export function keccak_512(text: string): string {
  return keccakSponge(new TextEncoder().encode(text), 72, 64, 0x01)
}

/** SHA1 of a byte string, in hex. Redis names a cached script by it. */
export function sha1hex(s: string): string {
  const n = s.length;
  const words = new Uint32Array((((n + 8) >> 6) + 1) * 16);
  for (let i = 0; i < n; i++) words[i >> 2] |= (s.charCodeAt(i) & 0xff) << (24 - (i % 4) * 8);
  words[n >> 2] |= 0x80 << (24 - (n % 4) * 8);
  words[words.length - 1] = n * 8;
  const h = new Uint32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]);
  const w = new Uint32Array(80);
  const rol = (x: number, k: number) => (x << k) | (x >>> (32 - k));
  for (let at = 0; at < words.length; at += 16) {
    let [a, b, c, d, e] = h;
    for (let t = 0; t < 80; t++) {
      w[t] = t < 16 ? words[at + t] : rol(w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16], 1);
      const [f, k] = t < 20 ? [(b & c) | (~b & d), 0x5a827999] : t < 40 ? [b ^ c ^ d, 0x6ed9eba1] : t < 60 ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc] : [b ^ c ^ d, 0xca62c1d6];
      const next = (rol(a, 5) + f + e + k + w[t]) >>> 0;
      [e, d, c, b, a] = [d, c, rol(b, 30) >>> 0, a, next];
    }
    [a, b, c, d, e].forEach((x, i) => (h[i] += x));
  }
  return [...h].map((x) => x.toString(16).padStart(8, "0")).join("");
}

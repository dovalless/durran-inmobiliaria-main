/**
 * Utilidades de avatar para suscriptores.
 * Gravatar por hash MD5 del email, con fallback a iniciales con color.
 */

/**
 * MD5 (RFC 1321) para el hash de Gravatar.
 * Implementación limpia y verificada contra los vectores conocidos
 * ('' → d41d8cd98f00b204e9800998ecf8427e, 'abc' → 900150983cd24fb0d6963f7d28e17f72, etc.).
 */
export function md5(input: string): string {
  // Normalizar a UTF-8 bytes (salvando todos los rangos escapables).
  const utf8 = unescape(encodeURIComponent(input));
  const bytes: number[] = Array.from(utf8, (c) => c.charCodeAt(0));
  const bitLen = bytes.length * 8;

  // Padding MD5: 0x80, ceros hasta ≡56 (mod 64), luego 64-bit length little-endian.
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  bytes.push(bitLen & 0xff, (bitLen >>> 8) & 0xff, (bitLen >>> 16) & 0xff, (bitLen >>> 24) & 0xff);
  bytes.push(0, 0, 0, 0); // high 32 bits (0 para emails reales)

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  // Desplazamientos por ronda y constantes K[i] = floor(abs(sin(i+1)) · 2^32).
  const S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000));

  for (let offset = 0; offset < bytes.length; offset += 64) {
    const M: number[] = new Array(16);
    for (let i = 0; i < 16; i++) {
      M[i] =
        bytes[offset + i * 4] |
        (bytes[offset + i * 4 + 1] << 8) |
        (bytes[offset + i * 4 + 2] << 16) |
        (bytes[offset + i * 4 + 3] << 24);
    }

    let a = a0, b = b0, c = c0, d = d0;

    for (let i = 0; i < 64; i++) {
      let F: number;
      let g: number;
      if (i < 16) { F = (b & c) | (~b & d); g = i; }
      else if (i < 32) { F = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = b ^ c ^ d; g = (3 * i + 5) % 16; }
      else { F = c ^ (b | ~d); g = (7 * i) % 16; }

      const temp = d;
      d = c;
      c = b;
      const sum = (a + F + K[i] + M[g]) | 0;
      b = (b + (((sum << S[i]) | (sum >>> (32 - S[i]))) & 0xffffffff)) | 0;
      a = temp;
    }

    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }

  const toHex = (val: number): string => {
    let out = '';
    for (let i = 0; i < 4; i++) {
      out += ((val >>> (i * 8)) & 0xff).toString(16).padStart(2, '0');
    }
    return out;
  };
  return toHex(a0) + toHex(b0) + toHex(c0) + toHex(d0);
}

/** URL de Gravatar a partir del email (d=404 para detectar si tiene imagen). */
export function gravatarUrl(email: string, size = 80): string {
  const hash = md5(email.trim().toLowerCase());
  return `https://www.gravatar.com/avatar/${hash}?d=404&s=${size}`;
}

/** Extrae 1-2 iniciales del nombre (o "?" si está vacío). */
export function getInitials(name: string | null | undefined): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

/** Color determinista de fondo a partir del email. */
export function avatarColor(email: string): string {
  const colors = [
    'bg-blue-600', 'bg-indigo-600', 'bg-violet-600',
    'bg-emerald-600', 'bg-teal-600', 'bg-amber-600',
    'bg-rose-600', 'bg-pink-600', 'bg-cyan-600',
  ];
  let hash = 0;
  for (let i = 0; i < email.length; i++) {
    hash = email.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}
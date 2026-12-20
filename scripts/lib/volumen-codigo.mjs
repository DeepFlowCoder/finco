// The recovery code of the encrypted household volume, and the volume's passphrase: they are the same 160 bits.
//
// 160 random bits as 32 Crockford base32 characters, shown as 8 groups of 4. The canonical form (32 characters, no
// hyphens, upper case) is the passphrase the volume is created with; nothing derives it, so the code alone opens the
// volume on any other Mac. Crockford's alphabet has no I, L, O or U: what a person misreads (I, L as 1, O as 0) is
// accepted on input and means the character it looks like.
import { randomBytes } from "node:crypto";

const ALFABETO = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const LARGO = 32;
const PARECIDOS = Object.freeze({ O: "0", I: "1", L: "1" });

/** A new code in its canonical form: 32 characters, no separators. */
export function codigoNuevo(azar = randomBytes) {
  const bytes = azar(20);
  let bits = 0n;
  for (const b of bytes) bits = (bits << 8n) | BigInt(b);
  let canonico = "";
  for (let i = LARGO - 1; i >= 0; i--) canonico += ALFABETO[Number((bits >> BigInt(i * 5)) & 31n)];
  return canonico;
}

/** The form a person reads and types: `XXXX-XXXX-…`, eight groups of four. */
export function codigoParaMostrar(canonico) {
  return canonico.match(/.{4}/g).join("-");
}

/**
 * What the person typed, as the canonical code, or null when it cannot be one: wrong length, or a character outside
 * the alphabet. Hyphens, spaces and case do not matter; a typo that lands inside the alphabet is not caught here, it
 * simply fails to open the volume.
 */
export function normalizarCodigo(texto) {
  if (typeof texto !== "string") return null;
  const limpio = [...texto.toUpperCase().replace(/[\s-]/g, "")].map((c) => PARECIDOS[c] ?? c).join("");
  return limpio.length === LARGO && [...limpio].every((c) => ALFABETO.includes(c)) ? limpio : null;
}

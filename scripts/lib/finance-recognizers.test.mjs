// Tests de finance-recognizers — node:test, sin deps.
//
// REGLA (heredada del proyecto hermano): todo token de prueba se CONSTRUYE en runtime por
// concatenación, para que el literal del archivo trackeado NO auto-dispare el
// gate cuando éste escanea su propio test. Ningún run de dígitos sensible existe
// como literal contiguo acá.
//
// Correr: node --test scripts/lib/finance-recognizers.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  scanLine,
  countHits,
  isPlaceholder,
  hasSensitive,
} from "./finance-recognizers.mjs";

// --- Constructores sintéticos (nada de valores reales) -----------------------
// CLABE 18 dígitos, mezcla (no run ≥6 idénticos → no exenta).
const synthClabe = "146" + "18" + "0127" + "8901" + "23456"; // 3+2+4+4+5 = 18
// RFC persona física: 4 letras + AAMMDD + homoclave 3.
const synthRfc = "GAR" + "C" + "850312" + "H" + "K9";
// CURP 18 chars.
const synthCurp = "GARC" + "850312" + "H" + "DFRMN" + "0" + "4";
// Tarjeta 16 dígitos con check Luhn calculado en runtime (garantiza validez).
function withLuhn(fifteen) {
  let sum = 0;
  let alt = true;
  for (let i = fifteen.length - 1; i >= 0; i--) {
    let d = fifteen.charCodeAt(i) - 48;
    if (alt) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    alt = !alt;
  }
  return fifteen + String((10 - (sum % 10)) % 10);
}
const synthCard = withLuhn("453" + "9148" + "8034" + "6467"); // 15 → +check = 16
// Cuenta 11 dígitos, mezcla.
const synthAccount = "30" + "5178" + "9024"; // 10 dígitos

test("CLABE sintética dispara [clabe]", () => {
  assert.ok(scanLine(`clabe destino: ${synthClabe}`).includes("clabe"));
});

test("RFC sintético dispara [rfc]", () => {
  assert.ok(scanLine(`rfc titular ${synthRfc}`).includes("rfc"));
});

test("CURP sintética dispara [curp]", () => {
  assert.ok(scanLine(`curp ${synthCurp}`).includes("curp"));
});

test("Tarjeta Luhn-válida dispara [card]", () => {
  assert.ok(scanLine(`tarjeta ${synthCard}`).includes("card"));
});

test("Cuenta de 10-11 dígitos dispara [account]", () => {
  assert.ok(scanLine(`cuenta ${synthAccount}`).includes("account"));
});

test("Credencial (AKIA) sintética dispara [aws-access-key-id]", () => {
  const synthAkia = "AKIA" + "IOSFODNN7EXAMPL0"; // 16 tras AKIA, sin EXAMPLE completo
  assert.ok(scanLine(`aws ${synthAkia}`).includes("aws-access-key-id"));
});

test("Placeholder de 18 ceros NO dispara (exención acotada)", () => {
  const zeros = "0".repeat(18);
  assert.equal(scanLine(`ejemplo CLABE ${zeros}`).length, 0);
});

test("Token marcado SYNTHETIC/EXAMPLE se exime", () => {
  assert.ok(isPlaceholder("AKIAIOSFODNN7EXAMPLE"));
  assert.ok(isPlaceholder("000000000000000000"));
});

test("Línea limpia no dispara nada", () => {
  assert.equal(hasSensitive("El ledger normaliza transacciones por categoría."), false);
  assert.equal(scanLine("saldo total del mes, sin cifras").length, 0);
});

test("countHits devuelve conteo + categorías, nunca el match", () => {
  const r = countHits(`a ${synthClabe}\nb ${synthRfc}`);
  assert.ok(r.total >= 2);
  assert.ok(r.categories.includes("clabe"));
  assert.ok(r.categories.includes("rfc"));
  // La forma no expone ningún substring del token.
  assert.equal(typeof r.total, "number");
  assert.ok(Array.isArray(r.categories));
  assert.ok(!JSON.stringify(r).includes(synthClabe) && !JSON.stringify(r).includes(synthRfc));
});

// --- números financieros adyacentes a hex ------------------------------------
// La adyacencia a a-f no puede eximir por sí sola: permite envolver una cuenta o
// CLABE y evadir el gate. La exención conservada es la forma completa de un hash,
// no cualquier token hexadecimal inventado alrededor del número.

test("SHA git (hex) NO dispara [account] — anti-regresión del falso positivo", () => {
  // hash git público, no sensible; el run de 10 díg va pegado a letras hex (a-f).
  const sha = "62994936d47" + "55773681" + "bfdc92c6c80b2457d4881";
  assert.ok(!scanLine(sha).includes("account"));
  assert.equal(scanLine(sha).length, 0); // 0 hits totales
});

test("Identificadores/digests hex completos de 16/32/64 chars NO disparan", () => {
  const run10 = "30" + "5178" + "9024";
  const run18 = "146" + "18" + "0127" + "8901" + "23456";
  const hexTail = "01234" + "56789";
  const id16 = `abcdef${run10}`;
  const digest32 = `cafe${run10}abcdef${hexTail}ab`;
  const digest64 = `deadbeef${run18}abcdef${hexTail}abcdef${hexTail}abcdef`;
  assert.equal(id16.length, 16);
  assert.equal(digest32.length, 32);
  assert.equal(digest64.length, 64);
  assert.deepEqual(scanLine(id16), []);
  assert.deepEqual(scanLine(digest32), []);
  assert.deepEqual(scanLine(digest64), []);
});

test("Cuenta de 10-11 díg en prosa SIGUE disparando [account] (NO se debilitó)", () => {
  const acc10 = "30" + "5178" + "9024"; // 10 díg
  const acc11 = "30" + "5178" + "90241"; // 11 díg
  assert.ok(scanLine(`cuenta ${acc10} saldo`).includes("account")); // delimitado por espacio
  assert.ok(scanLine(`deposito a ${acc11}.`).includes("account")); // seguido de puntuación
  assert.ok(scanLine(acc10).includes("account")); // sola en la línea (bordes)
});

test("Cuenta pegada a letras hex SIGUE disparando [account]", () => {
  const acc = "30" + "5178" + "9024";
  assert.ok(scanLine(`id=ff${acc}aa`).includes("account"));
});

test("CLABE pegada a letras hex SIGUE disparando [clabe]", () => {
  const hexToken = "cafe" + "314159" + "265358" + "979323" + "beef"; // 18 díg entre hex
  assert.ok(scanLine(hexToken).includes("clabe"));
});

test("Hex legítimo sin corrida financiera NO dispara", () => {
  assert.deepEqual(scanLine("cafe12ab34cd56ef78"), []);
});

test("CLABE de 18 díg en prosa SIGUE disparando [clabe] (NO se debilitó)", () => {
  assert.ok(scanLine(`clabe destino: ${synthClabe}`).includes("clabe")); // delimitada por no-hex
  assert.ok(scanLine(synthClabe).includes("clabe")); // sola en la línea (bordes)
});

// --- A UUID is not an RFC ----------------------------------------------------------------------
// Intent: GitHub names each attachment with a random UUID, and about one in 320 ends in a group
// shaped like an RFC; an address like that in a pull request body turned the text check red. The
// UUID values are invented.
const uuidHead = "4b7e2c9a" + "-" + "d13f" + "-" + "4a6e" + "-" + "9c05" + "-";
const rfcShapedTail = "fac" + "310529" + "e07";
const attachment = (uuid) => `https://github.com/user-attachments/assets/${uuid}`;

test("an RFC-shaped last group of a UUID is not reported, in an attachment address or bare", () => {
  assert.deepEqual(scanLine(`rfc ${rfcShapedTail}`), ["rfc"], "the invented tail must read as an RFC alone");
  for (const uuid of [uuidHead + rfcShapedTail, (uuidHead + rfcShapedTail).toUpperCase()]) {
    const url = attachment(uuid);
    assert.deepEqual(scanLine(`<a href="${url}"><img src="${url}" alt="Antes" width="320"></a>`), [], uuid);
    assert.deepEqual(scanLine(`![captura](${url})`), [], uuid);
    assert.deepEqual(scanLine(`id ${uuid}, done`), [], uuid);
  }
});

test("an RFC beside a UUID or after part of one is still reported as [rfc]", () => {
  const uuid = uuidHead + rfcShapedTail;
  assert.deepEqual(scanLine(`${attachment(uuid)} rfc ${rfcShapedTail}`), ["rfc"]);
  assert.deepEqual(scanLine(`ref ${uuidHead.slice(9)}${rfcShapedTail}`), ["rfc"]);
  assert.deepEqual(scanLine(`ref ${uuidHead.replace("d13f", "d13g")}${rfcShapedTail}`), ["rfc"]);
  assert.deepEqual(scanLine(`ref x${uuid}`), ["rfc"]);
  assert.deepEqual(scanLine(`ref ${uuidHead}${synthRfc.toLowerCase()}`), ["rfc"]);
});

// --- A UUID is not an account or a card number ---------------------------------------------------
// Intent: about one random UUID in 80 holds ten or eleven digits in a row in its last group, and
// about one in 2400 a run of digits across its groups that passes Luhn; an attachment address like
// that in a pull request body turned the text check red. The UUID values are invented.
const accountShapedTail = "a" + synthAccount + "f";
const accountUuid = uuidHead + accountShapedTail;
const cardShapedDigits = withLuhn("45391488" + "0346" + "467");
const cardShapedGroups = `${cardShapedDigits.slice(0, 8)}-${cardShapedDigits.slice(8, 12)}-${cardShapedDigits.slice(12)}`;
const cardUuid = `${cardShapedGroups}-a1b2-` + "c3d4" + "e5f6" + "a7b8";

test("the digits of a whole UUID are not reported as [account] or [card], in an attachment address or bare", () => {
  assert.deepEqual(scanLine(`cuenta ${accountShapedTail}`), ["account"], "the invented last group must read as an account alone");
  assert.deepEqual(scanLine(`tarjeta ${cardShapedGroups}`), ["card"], "the invented groups must read as a card alone");
  for (const uuid of [accountUuid, accountUuid.toUpperCase(), cardUuid, cardUuid.toUpperCase()]) {
    const url = attachment(uuid);
    assert.deepEqual(scanLine(`<a href="${url}"><img src="${url}" alt="Antes" width="320"></a>`), [], uuid);
    assert.deepEqual(scanLine(`![captura](${url})`), [], uuid);
    assert.deepEqual(scanLine(`id ${uuid}, done`), [], uuid);
  }
  const lastGroupsCard = withLuhn("605" + "17890" + "245391");
  const cardAtEndUuid = "4b7e2c9a" + "-" + "d13f" + "-" + "4a6e" + "-a" + lastGroupsCard.slice(0, 3) + "-" + lastGroupsCard.slice(3);
  assert.deepEqual(scanLine(`tarjeta ${lastGroupsCard.slice(0, 3)}-${lastGroupsCard.slice(3)}`), ["card"]);
  assert.deepEqual(scanLine(`see ${cardAtEndUuid} for the log`), [], "a card that ends where the UUID ends, before a space");
});

test("an account or a card beside a UUID, after part of one or glued to one is still reported", () => {
  assert.deepEqual(scanLine(`${attachment(accountUuid)} cuenta ${synthAccount}`), ["account"]);
  assert.deepEqual(scanLine(`${attachment(cardUuid)} tarjeta ${synthCard}`), ["card"]);
  assert.deepEqual(scanLine(`ref ${uuidHead.slice(9)}${accountShapedTail}`), ["account"]);
  assert.deepEqual(scanLine(`ref ${accountUuid}0`), ["account"], "a last group of 13 characters is not a UUID");
  assert.deepEqual(scanLine(`ref x${accountUuid}`), ["account"]);
  assert.deepEqual(scanLine(`ref x${cardUuid}`), ["card"]);
  assert.deepEqual(scanLine(`ref ${cardUuid.replace("a1b2", "g1b2")}`), ["card"], "g is not a hex digit");
  assert.deepEqual(
    scanLine(`ref ${uuidHead}c3de${cardShapedDigits.slice(0, 8)} ${cardShapedDigits.slice(8)}`),
    ["card"],
    "a card that starts inside a UUID and runs past its end",
  );
});

// --- A commit ID is not an RFC, an account or a card number ---------------------------------------
// Intent: release notes cite each commit whole and by its declared line's name,
// `releases/lineas/<first 12 hex digits>.md`. About one random name in 65 read as an account or an
// RFC and about one whole ID in 1600 as a card, which refused the notes; the maintainer approved
// exempting these two forms and nothing near them. The commit IDs are invented.
const accountShapedName = "a" + synthAccount + "f";
const rfcShapedName = rfcShapedTail;
const cardShapedId = "cafeba" + cardShapedDigits + "bedeadbeefcafebabe";
const declaredLineLink = (name) => `(../releases/lineas/${name}.md)`;

test("a declared line's name and a whole commit ID are not reported as [rfc], [account] or [card]", () => {
  assert.deepEqual(scanLine(`cuenta ${accountShapedName}`), ["account"], "the invented name must read as an account alone");
  assert.deepEqual(scanLine(`rfc ${rfcShapedName}`), ["rfc"], "the invented name must read as an RFC alone");
  assert.deepEqual(scanLine(`tarjeta ${cardShapedDigits}`), ["card"], "the invented digits must read as a card alone");
  assert.equal(cardShapedId.length, 40);
  for (const name of [accountShapedName, rfcShapedName]) {
    assert.equal(name.length, 12);
    assert.deepEqual(scanLine(`- Cards no longer jump. ([${name.slice(0, 7)}]${declaredLineLink(name)})`), [], name);
    assert.deepEqual(scanLine(`a declared line \`releases/lineas/${name}.md\` with \`commit:\``), [], name);
  }
  for (const line of [`hasta: ${cardShapedId}`, `Range: v1.8 → ${cardShapedId}.`, `commit: ${cardShapedId}`]) {
    assert.deepEqual(scanLine(line), [], line);
  }
});

test("an RFC, an account or a card beside a commit ID, glued to one or in a near form is still reported", () => {
  assert.deepEqual(scanLine(`${declaredLineLink(accountShapedName)} cuenta ${synthAccount}`), ["account"]);
  assert.deepEqual(scanLine(`${declaredLineLink(rfcShapedName)} rfc ${synthRfc}`), ["rfc"]);
  assert.deepEqual(scanLine(`ref ${accountShapedName}`), ["account"], "twelve hex digits outside a declared line's path");
  assert.deepEqual(scanLine(`(../releases/otras/${accountShapedName}.md)`), ["account"]);
  assert.deepEqual(scanLine(`(../xreleases/lineas/${accountShapedName}.md)`), ["account"]);
  assert.deepEqual(scanLine(declaredLineLink(`${accountShapedName}0`)), ["account"], "a name of 13 hex digits");
  assert.deepEqual(scanLine(declaredLineLink(rfcShapedName.toUpperCase())), ["rfc"], "git writes a name in lowercase");
  assert.deepEqual(scanLine(`(../releases/lineas/${accountShapedName}.mdx)`), ["account"]);
  assert.deepEqual(scanLine(`commit: ${cardShapedId} tarjeta ${synthCard}`), ["card"]);
  assert.deepEqual(scanLine(`commit: ${cardShapedId}a`), ["card"], "41 hex digits");
  assert.deepEqual(scanLine(`commit: ${cardShapedId.slice(1)}`), ["card"], "39 hex digits");
  assert.deepEqual(scanLine(`commit: ${cardShapedId.toUpperCase()}`), ["card"], "git writes a commit ID in lowercase");
  assert.deepEqual(scanLine(`commit: g${cardShapedId}`), ["card"]);
  const endsInCard = "cafebabedeadbeefcafebabedead" + cardShapedDigits.slice(0, 12);
  assert.equal(endsInCard.length, 40);
  assert.deepEqual(scanLine(`commit: ${endsInCard} ${cardShapedDigits.slice(12)}`), ["card"], "a card that starts inside a commit ID and runs past its end");
  assert.deepEqual(scanLine(`id a${withLuhn("4539" + "1488" + "0346" + "46")}`), ["card"], "a card in a 16-digit hex token");
});

test("a line holding thousands of numbers is scanned in linear time", () => {
  const line = Array.from({ length: 5000 }, (_, i) => String(10 ** 9 + 2468013 + i * 7919)).join(" ");
  const t0 = process.hrtime.bigint();
  assert.equal(scanLine(line).length, 5000);
  assert.ok(Number(process.hrtime.bigint() - t0) / 1e6 < 500);
});

// --- Identity: e-mail, home folder and private-network host --------------------
// Intent: the detector reports what identifies a person or a machine (FINC-50, part
// detector-identidad). Every "real" value is built at run time with `join`, so the file's own
// text does not trip the gate.
const join = (...parts) => parts.join("");
const REAL_EMAIL = join("alguien", "@", "gmail", ".com");
const CORPORATE_EMAIL = join("nombre.apellido", "@", "empresa-real", ".mx");
const MAC_PATH = join("/Us", "ers/", "juana", "/Documents");
const LINUX_PATH = join("/ho", "me/", "carlos", "/finco");
const WINDOWS_PATH = join("C:", "\\Us", "ers\\", "Pepe", "\\Desktop");
const REAL_HOST = join("mac-de-juana", ".tail", "1a2b3", ".ts.", "net");

test("an e-mail outside the closed list is reported as [email], a corporate one too", () => {
  assert.deepEqual(scanLine(`escribe a ${REAL_EMAIL} mañana`), ["email"]);
  assert.deepEqual(scanLine(`<${CORPORATE_EMAIL}>`), ["email"]);
});

test("invented addresses, noreply hosts and naming conventions are NOT reported", () => {
  for (const ok of [
    "pareja@ejemplo.invalid", "capitan@sintetico.example", "uno@ejemplo.test", "otra@ejemplo.org", "alguien@example.com",
    "199417395+DeepFlowCoder@users.noreply.github.com", "noreply@github.com", "git@github.com:DeepFlowCoder/finco.git",
    "icon_16x16@2x.png", "CAPITAN@EJEMPLO.INVALID",
  ]) assert.deepEqual(scanLine(ok), [], ok);
});

test("version pins that look like user@host are NOT e-mails", () => {
  for (const ok of ["uses: actions/checkout@v4.2.2", "typescript@5.6.3", "python@3.12", "node@26"]) assert.deepEqual(scanLine(ok), [], ok);
});

test("a fake suffix on an invented domain does not save it, and another user at github.com is an e-mail", () => {
  assert.deepEqual(scanLine(join("capitan@ejemplo.invalid", ".com")), ["email"]);
  assert.deepEqual(scanLine(join("juana", "@", "github.com")), ["email"]);
});

test("a personal folder on macOS, Linux or Windows is reported as [home-path]", () => {
  for (const path of [MAC_PATH, LINUX_PATH, WINDOWS_PATH]) assert.deepEqual(scanLine(`abre ${path}`), ["home-path"], path);
});

test("invented names, the CI runner and a placeholder are NOT reported as [home-path]", () => {
  for (const ok of ["/Users/x/.compuerta/ab.git", "/Users/sint/fc", "/Users/alguien/Descargas/a.pdf", "/home/runner/work/finco", "/Users/<nombre>/Library", "/Users/$USER/", "~/Documents", "/opt/home/x"]) {
    assert.deepEqual(scanLine(ok), [], ok);
  }
});

test("a machine on a real tailnet is reported as [private-host]; the fixtures' are not", () => {
  assert.deepEqual(scanLine(`ssh ${REAL_HOST}`), ["private-host"]);
  assert.deepEqual(scanLine(join("tail", "1a2b3", ".ts.", "net")), ["private-host"]);
  for (const ok of ["maquina-sint.tail0000.ts.net", "mac-sint.tailnet-sint.ts.net", "evil.maquina-sint.tail0000.ts.net", "*.ts.net"]) {
    assert.deepEqual(scanLine(ok), [], ok);
  }
});

test("a very long dotted line is scanned in linear time", () => {
  const line = "a.".repeat(20000) + "ts.nex"; // no match at the end: a prefixed pattern retries from every dot
  const t0 = process.hrtime.bigint();
  scanLine(line);
  assert.ok(Number(process.hrtime.bigint() - t0) / 1e6 < 500);
});

test("identity output carries only the category, never the value", () => {
  const r = countHits(`${REAL_EMAIL}\n${MAC_PATH}\n${REAL_HOST}`);
  assert.equal(r.total, 3);
  assert.deepEqual(r.categories.sort(), ["email", "home-path", "private-host"]);
  assert.ok(!JSON.stringify(r).includes("juana"));
});

// --- Forms the detector missed ----------------------------------------------------------------
// Intent: a CLABE, account or Luhn-valid card number holding a run of six equal digits, an RFC or a
// CURP typed in lowercase and a card number separated by dots went unreported, though each is the
// same identifier as the form the detector reports.

test("a CLABE or an account holding a run of six equal digits is still reported", () => {
  const clabe = join("146", "180", "000000", "12345", "7");
  const account10 = join("30", "555555", "12");
  const account11 = join("3", "777777", "1234");
  assert.deepEqual([clabe.length, account10.length, account11.length], [18, 10, 11]);
  assert.deepEqual(scanLine(`clabe ${clabe}`), ["clabe"]);
  assert.deepEqual(scanLine(`cuenta ${account10}`), ["account"]);
  assert.deepEqual(scanLine(`cuenta ${account11}`), ["account"]);
});

test("a number that one digit fills except for at most two places stays a placeholder", () => {
  // The padded references of the card-activity fixture and the repeated-digit folios of the PDF fixtures.
  for (const ok of ["0".repeat(17) + "1", "0".repeat(16) + "42", "7".repeat(10), "0".repeat(8) + "42"]) {
    assert.deepEqual(scanLine(`ref ${ok}`), [], ok);
  }
});

test("an RFC typed in lowercase or mixed case is reported as [rfc]", () => {
  const legalEntity = join("ABC", "850312", "K9A");
  for (const rfc of [synthRfc.toLowerCase(), legalEntity.toLowerCase(), join("Garc", "850312", "Hk9")]) {
    assert.deepEqual(scanLine(`rfc ${rfc}`), ["rfc"], rfc);
  }
});

test("a Luhn-valid card separated by dots is reported as [card], at the end of a sentence too", () => {
  const dotted = synthCard.match(/.{4}/g).join(".");
  assert.deepEqual(scanLine(`tarjeta ${dotted}`), ["card"]);
  assert.deepEqual(scanLine(`pagué con la ${dotted}.`), ["card"]);
});

test("a CURP typed in lowercase or mixed case is reported as [curp], and only as [curp]", () => {
  const mixed = synthCurp.slice(0, 4) + synthCurp.slice(4).toLowerCase();
  for (const curp of [synthCurp.toLowerCase(), mixed]) {
    assert.deepEqual(scanLine(`curp ${curp}`), ["curp"], curp);
  }
});

test("a Luhn-valid card holding six equal digits is reported as [card], with or without separators", () => {
  const card16 = withLuhn("453914" + "000000" + "123");
  const card15 = withLuhn("37" + "8282" + "999999" + "12");
  assert.deepEqual([card16.length, card15.length], [16, 15]);
  const separated = [card16.slice(0, 6), card16.slice(6, 12), card16.slice(12)].join(" ");
  for (const card of [card16, card15, separated]) {
    assert.deepEqual(scanLine(`tarjeta ${card}`), ["card"], card);
  }
});

test("a Luhn-valid card that one digit fills except for at most two places stays a placeholder only when written without separators", () => {
  const zeros = withLuhn("0".repeat(15));
  const ones = withLuhn("4" + "1".repeat(14));
  for (const line of [`tarjeta ${zeros}`, `tarjeta ${ones}`, `pagué con la ${ones}.`]) {
    assert.deepEqual(scanLine(line), [], line);
  }
  for (const card of [zeros.match(/.{4}/g).join(" "), ones.match(/.{4}/g).join(" "), ones.match(/.{4}/g).join("-")]) {
    assert.deepEqual(scanLine(`tarjeta ${card}`), ["card"], card);
  }
});

// Intent: an RFC or a CURP dated 11/11/11, the one date made of six equal digits, went unreported
// because the run-of-six placeholder exemption covered it; people born on 11 November 2011 hold one.

test("an RFC or a CURP dated 11/11/11 is reported", () => {
  const person = join("GARC", "11", "1111", "HK9");
  const company = join("ABC", "11", "1111", "K9A");
  const curp = join("GARC", "11", "1111", "H", "DFRMN", "0", "4");
  assert.deepEqual(scanLine(`rfc ${person}`), ["rfc"]);
  assert.deepEqual(scanLine(`rfc ${company.toLowerCase()}`), ["rfc"]);
  assert.deepEqual(scanLine(`curp ${curp}`), ["curp"]);
});

test("a run of six equal characters around a real date does not exempt an RFC or a CURP", () => {
  const rfcIntoHomoclave = join("GARC", "99", "1111", "11", "A");
  const curpLetters = join("GARC", "050312", "H", "CCCCC", "C", "4");
  assert.deepEqual(scanLine(`rfc ${rfcIntoHomoclave}`), ["rfc"]);
  assert.deepEqual(scanLine(`curp ${curpLetters}`), ["curp"]);
});

test("an RFC or a CURP whose six equal date digits hold no month stays a placeholder", () => {
  // The documents fixtures' RFC marker, with six zeros.
  for (const ok of [join("XAXX", "000", "000", "XXX"), join("XAXX", "999", "999", "XXX"), join("GARC", "000", "000", "H", "DFRMN", "0", "4")]) {
    assert.deepEqual(scanLine(`id ${ok}`), [], ok);
  }
});

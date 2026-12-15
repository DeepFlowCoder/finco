// The one reader of a launchd plist (an XML property list) for «Lo que corre solo» and `ops/*.sh`: it turns the text into
// values and answers the few questions the agents need — which folder the job runs from, its days, its schedule and, for the
// app's Info.plist, its bundle identity. PURE: text in, values out. Text that is not a well-formed property list is `null`,
// never a partial answer, so a question is never answered from a fragment of a broken file.
const TOKEN = /\s*(?:<(\/?)(dict|array)\s*>|<key>([^<]*)<\/key>|<string>([^<]*)<\/string>|(<string\s*\/>)|<integer>\s*(-?\d+)\s*<\/integer>|<real>\s*(-?[\d.eE+]+)\s*<\/real>|<(true|false)\s*\/>|<(?:date|data)>[^<]*<\/(?:date|data)>)/y;

const unescapeXml = (s) => s.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&apos;", "'").replaceAll("&amp;", "&");

/** The root value of an XML plist as plain values (dictionaries without a prototype), or `null` when it is not well formed. */
export function parsePlist(xml) {
  const text = String(xml)
    .replace(/<\?xml[\s\S]*?\?>/g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/<!DOCTYPE[^>]*>/g, "").trim();
  const open = /^<plist(?:\s[^>]*)?>/.exec(text);
  if (!open || !text.endsWith("</plist>")) return null;
  const body = text.slice(open[0].length, text.length - "</plist>".length);
  const tokens = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < body.length) {
    const before = TOKEN.lastIndex;
    const m = TOKEN.exec(body);
    if (!m) return body.slice(before).trim() === "" ? finish(tokens) : null;
    tokens.push(m);
  }
  return finish(tokens);
}

function finish(tokens) {
  let at = 0;
  const value = () => {
    const m = tokens[at++];
    if (!m) throw new Error("end");
    if (m[2]) {
      if (m[1]) throw new Error("unexpected close");
      if (m[2] === "array") {
        const list = [];
        while (!(tokens[at]?.[1] && tokens[at][2] === "array")) list.push(value());
        at++;
        return list;
      }
      const dict = Object.create(null);
      while (!(tokens[at]?.[1] && tokens[at][2] === "dict")) {
        const key = tokens[at++];
        if (!key || key[3] === undefined) throw new Error("key expected");
        const name = unescapeXml(key[3]);
        if (name in dict) throw new Error("duplicate key");
        dict[name] = value();
      }
      at++;
      return dict;
    }
    if (m[4] !== undefined) return unescapeXml(m[4]);
    if (m[5] !== undefined) return "";
    if (m[6] !== undefined) return Number(m[6]);
    if (m[7] !== undefined) return Number(m[7]);
    if (m[8] !== undefined) return m[8] === "true";
    if (m[3] !== undefined) throw new Error("key without a dictionary");
    return null;
  };
  try {
    const root = value();
    return at === tokens.length ? root : null;
  } catch { return null; }
}

const isDict = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** The string value of `wanted` in the ROOT dictionary (the bundle's own identity, never the one of a nested dictionary). */
export function rootString(xml, wanted) {
  const root = parsePlist(xml);
  return isDict(root) && typeof root[wanted] === "string" ? root[wanted] : null;
}

/** The folder a job runs from: the one before `/scripts/<script>` in its program arguments. `null` when it names none. */
export function folderOfPlist(xml, script) {
  const root = parsePlist(xml);
  const args = isDict(root) && Array.isArray(root.ProgramArguments) ? root.ProgramArguments : [];
  const suffix = `/scripts/${script}`;
  const path = args.find((x) => typeof x === "string" && x.endsWith(suffix) && x.length > suffix.length);
  return path ? path.slice(0, -suffix.length) : null;
}

/** The days an avisos plist was installed with (`--dias N` in its program arguments), or `null`. */
export function daysOfPlist(xml) {
  const root = parsePlist(xml);
  const args = isDict(root) && Array.isArray(root.ProgramArguments) ? root.ProgramArguments : [];
  const i = args.indexOf("--dias");
  return i >= 0 && /^\d{1,2}$/.test(String(args[i + 1] ?? "")) ? Number(args[i + 1]) : null;
}

// Keys that start a job besides the calendar: any of them makes «every day at nine» an incomplete description.
const OTHER_TRIGGERS = ["StartInterval", "WatchPaths", "QueueDirectories", "StartOnMount", "Sockets", "MachServices"];

/**
 * The weekday, hour and minute a plist fires at, and whether that is the one shape the screen can state: a single
 * `StartCalendarInterval` dictionary holding only an hour and a minute in range and, optionally, a weekday 0–6, with no other
 * trigger — no interval, watched path, mount, socket or Mach service, and neither `RunAtLoad` nor `KeepAlive` switched on (they start the job outside
 * the calendar). Any other shape is `horarioVerificado: false` with `null`s, so nothing is made up.
 */
export function scheduleOfPlist(xml) {
  const none = { diaDeSemana: null, hora: null, minuto: null, horarioVerificado: false };
  const root = xml == null ? null : parsePlist(xml);
  if (!isDict(root)) return none;
  if (OTHER_TRIGGERS.some((k) => k in root)) return none;
  if ((root.RunAtLoad ?? false) !== false || (root.KeepAlive ?? false) !== false) return none;
  const at = root.StartCalendarInterval;
  if (!isDict(at)) return none;
  const keys = Object.keys(at);
  if (keys.some((k) => !["Hour", "Minute", "Weekday"].includes(k) || !Number.isInteger(at[k]))) return none;
  if (!(at.Hour >= 0 && at.Hour <= 23 && at.Minute >= 0 && at.Minute <= 59) || (at.Weekday !== undefined && !(at.Weekday >= 0 && at.Weekday <= 6))) return none;
  return { diaDeSemana: at.Weekday ?? null, hora: at.Hour, minuto: at.Minute, horarioVerificado: true };
}

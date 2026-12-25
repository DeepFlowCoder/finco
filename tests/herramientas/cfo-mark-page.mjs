// cfo-mark-page — the «Tu CFO» page in each state of its mark, and what the mark draws, read from the page.
//
// No ledger is opened: the screen is a function of what the chat holds, and every word here is invented.
import assert from "node:assert/strict";
import { cfoPage } from "../../scripts/lib/app-local/pantallas/cfo.mjs";

const TURN = { pregunta: "¿Me alcanza este mes?", respuesta: "Respuesta inventada para un hogar sintético." };
const THREAD = "a".repeat(32);
const RESTING = { conversation: null, proposals: [], busy: false, progress: [], reference: null, threadId: null, revision: "1", count: 3, model: "default", notice: null, warning: null };

/** The page with nothing asked yet, after an answer, and while the CFO works on a question. */
export const cfoPages = () => ({
  empty: cfoPage(RESTING),
  conversation: cfoPage({ ...RESTING, threadId: THREAD, conversation: { ok: true, hilo: THREAD, vueltas: [TURN], sobres: 1, herramientas: ["alcanza-este-mes"] } }),
  working: cfoPage({ ...RESTING, busy: true, proposals: null, pendingQuestion: TURN.pregunta, progress: ["alcanza-este-mes"] }),
});

/** The words of the page's state as it is served, before a person writes: what its `role="status"` line shows. */
export function statusOf(page) {
  const words = /<p role="status"><span class="cf-default">([^<]*)<\/span>/.exec(page);
  assert.ok(words, "the page says its state in a status line");
  return words[1];
}

/** Seconds after which the page asks the browser for itself again, or null when it does not. */
export const reloadOf = (page) => {
  const line = /<meta http-equiv="refresh" content="(\d+)">/.exec(page);
  return line ? Number(line[1]) : null;
};

const seconds = (style, name) => {
  const value = new RegExp(`--${name}:([\\d.]+)s(?:;|$)`).exec(style);
  assert.ok(value, `the orbit says its --${name} in seconds`);
  return Number(value[1]);
};

/**
 * The orbits of the page's mark, inner first: `{ level, half, points, turn, busyTurn, sense, ink }`. `points` are the
 * `[x, y]` of its wave in the orbit's own drawing, which spans `half` units each way from the centre; `turn` and
 * `busyTurn` are seconds for one turn at rest and while the CFO works.
 */
export function orbitsOf(page) {
  const marks = page.match(/<span class="cf-mark"[^>]*>[\s\S]*?<\/span><\/span>/g) ?? [];
  assert.equal(marks.length, 1, "the page carries one mark");
  return [...marks[0].matchAll(/<svg class="cf-orbit" viewBox="(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+)"[^>]*? data-level="(\d+)" style="([^"]*)"><path d="M([^"]*)Z"\/><\/svg>/g)]
    .map(([, left, top, width, height, level, style, d]) => {
      assert.ok(Number(left) === -width / 2 && Number(top) === -height / 2 && width === height, "the orbit's drawing is a square around its centre");
      const numbers = d.trim().split(/\s+/).map(Number);
      assert.ok(numbers.length % 2 === 0 && numbers.every(Number.isFinite), "the wave is a list of points");
      return {
        level: Number(level), half: width / 2,
        points: Array.from({ length: numbers.length / 2 }, (_, i) => [numbers[2 * i], numbers[2 * i + 1]]),
        turn: seconds(style, "turn"), busyTurn: seconds(style, "busy-turn"),
        sense: /--sense:(normal|reverse)(?:;|$)/.exec(style)?.[1], ink: Number(/--ink:([\d.]+)(?:;|$)/.exec(style)?.[1]),
      };
    });
}

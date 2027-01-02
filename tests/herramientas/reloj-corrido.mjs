// reloj-corrido — test PRELOAD (`node --import tests/herramientas/reloj-corrido.mjs …`): moves the process's calendar
// by `FC_RELOJ_DIAS` whole days and lets the clock run. As in `reloj-fijo.mjs`, only `new Date()` with no arguments
// and `Date.now()` change. A frozen clock would stop every wait that counts with `Date.now()`; whole days keep the time
// of day, so a minute read on another process's clock still matches. It lives in `tests/` for the reason
// `reloj-fijo.mjs` does: the repo's code has no knob to move the clock (receipt 0309).
const dias = process.env.FC_RELOJ_DIAS;
if (dias) {
  if (!/^-?\d+$/.test(dias)) throw new Error(`reloj-corrido: FC_RELOJ_DIAS is not a whole number of days: ${dias}`);
  const corrimiento = Number(dias) * 86_400_000;
  const Real = Date;
  class Corrido extends Real {
    constructor(...a) { if (a.length === 0) super(Real.now() + corrimiento); else super(...a); }
    static now() { return Real.now() + corrimiento; }
  }
  globalThis.Date = Corrido;
}

// reloj-fijo — PRELOAD de prueba (`node --import tests/herramientas/reloj-fijo.mjs …`): congela el
// reloj del proceso en el instante ISO de `FC_RELOJ_FIJO`. Sólo `new Date()` sin argumentos y
// `Date.now()` cambian; toda fecha construida con argumentos es la de siempre. Vive en `tests/`
// a propósito: el código del repo NO tiene una perilla para mover el reloj (recibo 0309).
const fijo = process.env.FC_RELOJ_FIJO;
if (fijo) {
  const t = Date.parse(fijo);
  if (Number.isNaN(t)) throw new Error(`reloj-fijo: FC_RELOJ_FIJO no es un instante ISO: ${fijo}`);
  const Real = Date;
  class Fijo extends Real {
    constructor(...a) { if (a.length === 0) super(t); else super(...a); }
    static now() { return t; }
  }
  globalThis.Date = Fijo;
}

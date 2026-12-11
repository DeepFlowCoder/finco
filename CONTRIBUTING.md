# Cómo contribuir a finco

Gracias por querer mejorar finco. Es una herramienta personal para llevar las finanzas del hogar desde los
estados de cuenta de tus bancos, y vive en este repositorio: el trabajo diario, la discusión y las
versiones suceden aquí, a la vista de todas las personas que lo lean. Eso tiene una consecuencia que importa más que todo lo demás:

**nunca pegues datos reales en un issue, un PR, un comentario ni un commit.** Ni estados de cuenta, ni
cifras de tu libro, ni cuentas, nombres o correos de tu hogar. Para reproducir un problema usa una fixture
sintética (`tests/fixtures/`) o describe la forma del dato sin su valor. Lo que se publica aquí no se
deshace: borrar el comentario o la rama no lo saca de la historia ni de las copias que ya se hicieron.

## Antes de escribir código

- **Un cambio pequeño** (una errata, un arreglo de una línea, una prueba que falta) puede ir directo en un
  pull request.
- **Un cambio grande** (una pantalla nueva, otro banco, otro formato de estado de cuenta, tocar el modelo
  del libro o el instalador) necesita un issue **antes**. Ahí se acuerda si encaja y cómo. Un PR grande sin
  issue previo se cierra con una invitación a abrirlo.
- ¿Una duda o una idea suelta? Hay formularios de issue para un **problema**, una **idea** y una
  **pregunta**. Los problemas de seguridad no van en un issue: ver `SECURITY.md`.

## Cómo preparar el cambio

1. Haz un fork y una rama con un nombre corto (`fix-redondeo-pagos`).
2. Lee `AGENTS.md` y el `docs/agentes/` del área que tocas: son las reglas del proyecto y su porqué.
3. Corre las pruebas, que no necesitan datos reales ni red:

   ```sh
   node --test $(node scripts/tandas.mjs rapidas)
   node --test $(node scripts/tandas.mjs lentas)
   ```

4. Si tu cambio pide un recibo (la prueba de que verificaste algo), acuña el número con
   `node scripts/recibo.mjs nuevo <slug>`; nunca lo teclees.
5. Turn on the hooks from your main checkout with
   `git config core.hooksPath "$(git rev-parse --show-toplevel)/.githooks"`. The path is absolute so that every
   worktree of your clone runs the same hooks, whatever its own branch holds. On your fork the pre-push checks that
   what you push descends from finco's history and runs the privacy detector on it; it is a mechanical floor, not a
   permission to paste data.
6. Commit messages and PR titles use the form `type(scope): summary` (`fix`, `feat`, `docs`, `test`,
   `refactor`, `chore`), in English.

## Cómo se revisa un aporte

- Un PR de una cuenta que no ha contribuido antes espera a que el mantenedor **apruebe la corrida del CI**;
  hasta entonces no corre nada. No hace falta que lo pidas.
- El CI del PR corre la suite rápida, el detector de privacidad sobre las líneas que añade el PR y sobre su
  título y cuerpo; la suite lenta corre al fusionar en `main`. Si el detector acusa, el check queda en rojo y se corrige en el mismo PR; si acusa algo
  que ya subiste, avisa por el canal privado de `SECURITY.md` antes de seguir.
- El mantenedor lee el diff completo contra el issue o la descripción. Pide cambios o acepta, y fusiona con
  squash. Lo que no encaja se cierra con el motivo.
- Una regla nueva o un cambio de comportamiento viene con la prueba que fallaría sin él.

## Límites para que la revisión sea posible

- **Máximo 3 PR abiertos por cuenta** al mismo tiempo. Cierra o termina uno para abrir otro.
- **A los 14 días sin actividad** el mantenedor deja un recordatorio en el PR; si pasan 14 más sin respuesta,
  se cierra y puedes reabrirlo cuando retomes.
- No hay CLA ni formulario de cesión: tu aporte se publica bajo la misma licencia MIT del proyecto (`LICENSE`).

## Qué no se acepta

Datos reales de cualquier persona, dependencias de npm (el proyecto no tiene `package.json`; the only exception is `.github/tipos/package.json`, used only by CI for type checking), cambios que
manden datos del hogar fuera de la Mac, y cambios que apaguen o rodeen el detector de privacidad.

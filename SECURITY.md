# Seguridad

finco runs on your Mac, keeps everything in a local file and sends no data to any finco server. Toward Anthropic, only the advisor's envelope leaves, when the optional advisor runs (the scheduled meeting included, with no typed question), plus what you type when you ask the CFO; a follow-up question resends the earlier turns of its thread. The `claude` program the advisor runs through also adds its own request metadata (the working-folder path, the operating system version, the date and a device id); finco starts it with an explicit environment and asks it to skip its non-essential traffic, but it is Anthropic's program, not finco, that sends that metadata. Even so,
a defect can expose financial data: a route of the local app that answers whoever it should not, a file with real data that reaches this public repository, an installer dependency.

## Threat model

The threat model, with the attackers considered, the doors finco has, and a STRIDE table per door naming each control
and its residual risk, is in [docs/security/threat-model.md](docs/security/threat-model.md).

## Cómo reportar una vulnerabilidad

**No abras un issue público.** Usa el reporte privado de GitHub:
[Reportar una vulnerabilidad](https://github.com/DeepFlowCoder/finco/security/advisories/new)
(pestaña *Security* › *Report a vulnerability*). Solo el mantenedor lo ve.

Incluye qué versión, qué pasos reproducen el problema y qué dato quedaría expuesto, **sin** pegar datos
reales: describe su forma, no su valor.

## Si subiste datos reales por error

Dilo por el mismo reporte privado, aunque ya hayas borrado el comentario o el commit: en un repositorio
público lo publicado puede haberse copiado. El mantenedor decide con tu ayuda qué hay que reescribir o
rotar. Nunca «arregles» el problema subiendo un segundo commit que lo menciona con el valor.

## Qué esperar

El mantenedor acusa recibo del reporte y te dice si lo considera una vulnerabilidad. Cuando hay una
corrección se publica en una versión nueva y las notas lo mencionan sin los datos del reporte. finco es un
proyecto personal sin garantía (licencia MIT): no hay plazos comprometidos.

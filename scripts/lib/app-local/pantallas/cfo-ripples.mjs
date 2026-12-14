const rings = [[20, .85], [32, .55], [44, .3], [56, .14]];

export function ripples() {
  const circle = (radius, opacity, end, target, initial = 1) => `<circle class="cf-ring" r="${radius}" style="--from:${initial};--to:${end / radius};--ink:${opacity};--fade:${target}"/>`;
  return `<svg class="cf-ripples" viewBox="-70 -70 140 140" aria-hidden="true" focusable="false"><circle r="56" opacity=".08"/>${circle(20, 0, 20, .85, .45)}${rings.map(([r, opacity], i) => circle(r, opacity, (rings[i+1]?.[0] ?? 68), (rings[i+1]?.[1] ?? 0))).join('')}<circle class="cf-dot" r="9"/></svg>`;
}

export const RIPPLE_CSS = `
.cf-ripples{display:block;width:144px;height:144px;color:var(--t-acento);fill:currentColor}
.cf-empty .cf-ripples{width:200px;height:200px}.cf-ring{fill:none;stroke:currentColor;stroke-width:2;vector-effect:non-scaling-stroke;transform-box:fill-box;transform-origin:center;transform:scale(var(--from));opacity:var(--ink)}
.cf-dot{transform-box:fill-box;transform-origin:center}.cf-listening{display:none}.cf-chat:has(input[name=pregunta]:not(:placeholder-shown)) .cf-listening{display:inline}.cf-chat:has(input[name=pregunta]:not(:placeholder-shown)) .cf-default{display:none}
@media(prefers-reduced-motion:no-preference){
 @keyframes cf-idle{0%,66.66%{opacity:var(--ink);transform:scale(var(--from))}100%{opacity:var(--fade);transform:scale(var(--to))}}
 @keyframes cf-wave{to{opacity:var(--fade);transform:scale(var(--to))}}@keyframes cf-pulse{40%{transform:scale(.8)}}
 .cf-ring{animation:cf-idle 6s linear infinite}.cf-chat:has(input[name=pregunta]:not(:placeholder-shown)) .cf-ring{animation:cf-wave 1s ease-in-out infinite reverse}
 .cf-busy .cf-ring{animation:cf-wave 1s ease-in-out infinite}.cf-busy .cf-dot{animation:cf-pulse 1s ease-in-out infinite}
}`;

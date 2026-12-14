// Scope assertions to an actual account row; a name also occurs in the suggested step and editor.
export const accountRows = html => [...html.matchAll(/<tr class="pap-cuenta"[^>]*>([\s\S]*?)<\/tr>/g)].map(match => match[1]);
export const accountName = row => /<summary><span class="reg-nombre">([^<]+)<\/span>/.exec(row)?.[1];
export const accountRow = (html, name) => accountRows(html).find(row => accountName(row) === name) ?? "";
export const stepCell = (row, step) => [...row.matchAll(/<td data-paso="([^"]+)"[^>]*>([\s\S]*?)<\/td>/g)].find(m => m[1] === step)?.[2] ?? "";

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The line where a symbol is defined in a Redis checkout, or -1. */
export function findSymbol(root, file, sym) {
  const path = file.includes("/") || file.endsWith(".conf") ? file : `src/${file}`;
  if (!existsSync(join(root, path))) return -1;
  const lines = readFileSync(join(root, path), "utf8").split("\n");
  const esc = sym.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tests = file.endsWith(".conf")
    ? [new RegExp(`^(# )?${esc}\\b(?!.*[.]$)`)]
    : [
        new RegExp(`^[A-Za-z_][\\w\\s*]*\\b${esc}\\([^;]*$`), // function definition
        new RegExp(`^(typedef )?(struct|union|enum)\\b.*\\b${esc}\\b\\s*\\{`),
        new RegExp(`^\\s*#define ${esc}\\b`),
        new RegExp(`^\\} ${esc};`),
        new RegExp(`^(static |const |int |dictType )*.*\\b${esc}(\\[\\])? = `),
      ];
  let line = -1;
  for (const t of tests) if (line === -1) line = lines.findIndex((l) => t.test(l));
  return line === -1 ? -1 : line + 1;
}

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("documentation links in the npm package resolve to shipped files or repository URLs", () => {
  const packed: [{ files: { path: string }[] }] = JSON.parse(
    execFileSync("npm", ["pack", "--dry-run", "--ignore-scripts", "--offline", "--json"], {
      encoding: "utf8",
      timeout: 30_000,
    }),
  );
  const files = new Set(packed[0].files.map((file) => file.path));
  const missing: string[] = [];
  for (const file of ["README.md", "README_ZHTW.md", "llms.txt"]) {
    const content = readFileSync(file, "utf8");
    const links = file === "llms.txt" ? /^- .*?: (\S+)$/gm : /\]\(([^)]+)\)/g;
    for (const [, target] of content.matchAll(links)) {
      if (target && !target.startsWith("https://") && !files.has(target)) {
        missing.push(`${file} -> ${target}`);
      }
    }
  }
  expect(missing).toEqual([]);
});

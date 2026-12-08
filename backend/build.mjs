// Bundles each Lambda handler into dist/<name>/index.mjs.
// The AWS SDK v3 ships with the Node.js Lambda runtime, so it is left out of the bundles.
import { build } from "esbuild";
import { readdirSync } from "node:fs";

const handlers = readdirSync("src/handlers").filter((f) => f.endsWith(".ts")).map((f) => f.slice(0, -3));
await Promise.all(
  handlers.map((name) =>
    build({
      entryPoints: [`src/handlers/${name}.ts`],
      outfile: `dist/${name}/index.mjs`,
      bundle: true,
      platform: "node",
      target: "node22",
      format: "esm",
      minify: true,
      sourcemap: "inline",
      external: ["@aws-sdk/*"],
    }),
  ),
);
console.log(`built ${handlers.length} handlers: ${handlers.join(", ")}`);

import { mkdirSync, writeFileSync } from "node:fs";
import { getPixelConfigJsonSchema } from "../src/engine.ts";

mkdirSync("dist", { recursive: true });
writeFileSync("dist/schema.json", `${JSON.stringify(getPixelConfigJsonSchema(), null, 2)}\n`, "utf8");

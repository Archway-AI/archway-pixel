// Writes dist/schema.json: the Archway Event Spec as JSON Schema, from the one definition in src/spec/schema.ts.
import { mkdirSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { Batch, Event, EVENT_PROPERTIES, SCHEMA_ID, PROTOCOL_VERSION } from "../src/spec/schema.ts";

const out = {
  $id: SCHEMA_ID, protocol_version: PROTOCOL_VERSION,
  event: z.toJSONSchema(Event, { target: "draft-2020-12" }),
  batch: z.toJSONSchema(Batch, { target: "draft-2020-12" }),
  properties: Object.fromEntries(Object.entries(EVENT_PROPERTIES).map(([name, s]) => [name, z.toJSONSchema(s, { target: "draft-2020-12" })])),
};
mkdirSync("dist", { recursive: true });
writeFileSync("dist/schema.json", `${JSON.stringify(out, null, 2)}\n`);

// Types of the Archway Event Spec, derived from schema.ts (type-only imports: zod never reaches a browser bundle).
import type { z } from "zod";
import type { Batch, Consent, Context, EventEnvelope, EVENT_PROPERTIES, Identity, Product } from "./schema.ts";

export type ArchwayEvent = z.infer<typeof EventEnvelope>;
export type ArchwayBatch = Omit<z.infer<typeof Batch>, "events"> & { events: ArchwayEvent[] };
export type ConsentBlock = z.infer<typeof Consent>;
export type EventContext = z.infer<typeof Context>;
export type Identity = z.infer<typeof Identity>;
export type Product = z.infer<typeof Product>;
export type EventType = ArchwayEvent["type"];
/** Documented event names and their properties. */
export type EventProperties = { [N in keyof typeof EVENT_PROPERTIES]: z.infer<(typeof EVENT_PROPERTIES)[N]> };
export type FamilyEventName = keyof EventProperties;

// IAB TCF v2.4 readiness. Nothing here installs a public CMP API on import.
export { createTcfPreview } from "./tcf/index.mjs";
export { choicesFromModel, prepareDisclosure } from "./tcf/model.mjs";
export { applyPublisherRestrictions } from "./tcf/publisher.mjs";
export { createLoadingInterface } from "./tcf/listeners.mjs";
export { handleFrameCall } from "./tcf/frame-bridge.mjs";
export { createValidationLifecycle, startValidationInstallation } from "./tcf/validation.mjs";
export { openReceiptHost } from "./tcf/receipt-host.mjs";

import type { SignalInstaller } from "./cmp.ts";
import { startValidationInstallation } from "./tcf/validation.mjs";

/**
 * A `publish.tcf` installer around the enrolled validation installation. It installs `__tcfapi` only when the build carries
 * IAB enrollment data (`tcf/validation-installation.mjs`); this package ships none, so it rejects and nothing is installed.
 * `receiptService` is the authenticated `{ read, commit }` service described in tcf/receipt-integration.md.
 */
export function tcfInstaller(receiptService: { read: () => unknown; commit: (proposal: unknown) => unknown }): SignalInstaller {
  return () => startValidationInstallation(receiptService);
}

---
title: Web CMP evidence workbook
owner: privacy-engineering
last_reviewed: 2026-11-28
---

# Web CMP evidence workbook

**Release decision: open.** This workbook describes how to qualify a commercial, service-specific web CMP. In the tables below, each row is an acceptance test awaiting evidence from a release candidate. A code review, a synthetic GVL fixture and a successful library test each answer different questions from an audit of the configured publisher installation.

## Which checks are covered

Every numbered row below was checked against the machine-readable check table IAB Europe shipped in its desktop Chrome Validator v2.4.0 on 2026-11-03. The table contains 45 controls. T4–T13 are automated and T1–T3 plus P1–P32 require operator input. T and P distinguish its technical and policy groups. The April 2025 catalogue and February 2026 notice explain the earlier numbering. The separately listed November catalogue PDF could not be inspected; comparison of its policy references, conditions and enforcement notes remains open. [April catalogue, pp. 4–20](https://iabeurope.eu/wp-content/uploads/250412-Controls-Catalogue-TCFv2.2.pdf) · [February addition](https://iabeurope.eu/wp-content/uploads/TCF_V-CMP_comms_UpdatedControlsCatalogueAndCMPvalidatorForTCF2.3_270226_IABEurope.pdf) · [Current resources and November catalogue](https://iabeurope.eu/tcf-supporting-resources/)

Run `python3 packages/cmp/src/conformance/check-validator.py` from the repository root to reproduce the inventory comparison against the official extension distribution. It inspects the checklist data in memory and prints its SHA-256. The optional path argument accepts a previously downloaded CRX. This verifies the control inventory only. [IAB Europe Chrome listing](https://chromewebstore.google.com/detail/cmp-validator/ffhhjklgcfabkpholngojpkijlafjooc)

Before using this workbook for submission, record the November (or newer) catalogue filename, publication date and checksum. Diff its CMP section against every row below, including the conditions on each check. Preserve any new, moved or removed numbers in the evidence record. Treat the vendor section as a separate qualification if Archway intends to participate as a vendor itself.

## Technical checks

Use a clean browser profile and a versioned, synthetic publisher configuration. Capture the state before any choice, after accepting, after rejecting and after changing selected purposes, vendors and features. Keep the decision state, independently decoded string fields and API observations paired for each action. The real-ID lookup belongs to IAB’s process. [TC String and vendor list format](https://github.com/InteractiveAdvertisingBureau/GDPR-Transparency-and-Consent-Framework/blob/master/TCFv2/IAB%20Tech%20Lab%20-%20Consent%20string%20and%20vendor%20list%20formats%20v2.md) · [CMP API](https://github.com/InteractiveAdvertisingBureau/GDPR-Transparency-and-Consent-Framework/blob/master/TCFv2/IAB%20Tech%20Lab%20-%20CMP%20API%20v2.md)

| ID | What the operator checks |
| --- | --- |
| T1 | Open and dismiss the initial notice without consenting. Inspect every purpose and vendor consent bit for a positive value. None may be present. |
| T2 | Reject everything after a prior grant. Decode a fresh result and verify every vendor and purpose consent is off. |
| T3 | Change a single choice at a time. Compare consent, legitimate-interest (LI) objections and special-feature opt-ins against what the user saw and saved. |
| T4 | Test synchronous ping, initial subscription, change notifications, unsubscribe and no further notifications, including from a child frame. Retain callback results and order. |
| T5 | **Registration-dependent.** Compare the assigned CMP ID and approved web environment with the official CMP list. A local fixture cannot satisfy this check. |
| T6 | Compare the encoded vendor-list version with the source actually used. It must be positive and cannot exceed the published version. |
| T7 | Observe fetching, cache age and refresh on version rollover. Check that the selected GVL is current or the immediately preceding release within the allowed cache interval. |
| T8 | Compare the highest encoded vendor IDs for both consent and LI against the maximum ID in that GVL. |
| T9 | Test vendors with mixed legal bases. The LI indicators for Purposes 1, 3, 4, 5 and 6 stay off. |
| T10 | After a decision and after a change on another UTC day, compare the two TC timestamp fields. Both equal the decision day. |
| T11 | Inspect the encoded timestamps at non-midnight times and across time zones. Each has UTC-day precision. A receipt timestamp serves a separate purpose. |
| T12 | Retire a previously selected vendor in a new GVL fixture. Check both its vendor consent and LI bits are cleared. |
| T13 | Decode the segment following the core. Check the disclosed-vendors segment exists and identifies the vendors the user actually saw, including those refused. |

## Notice and preference controls

For each applicable row keep a screenshot or recording, the selected publisher configuration, locale, GVL version and build revision. For conditional items record which configuration exercises the feature. An implementation that never exercises LI or special features needs a second configuration before assessing those capabilities for a commercial CMP.

| ID | What the operator checks |
| --- | --- |
| P1 | Open the site at desktop and narrow mobile widths. The notice takes up all or substantially all content and remains readable when zoomed. |
| P2 | Identify the consent decision separately from general site terms and the privacy policy. |
| P3 | Verify the first layer describes third-party storage or retrieval on the device using examples relevant to this site. |
| P4 | Identify the first-layer explanation that third parties process personal data. |
| P5 | Find an example of the personal data used that matches the publisher's actual configuration. |
| P6 | Follow the first-layer vendor link directly to the named third parties. |
| P7 | Reconcile first-layer purposes or stacks and special features with every relevant selected declaration. |
| P8 | Compare the scope shown with actual persistence. A single service on this device must say so. Exercise group or multi-device scope separately if supported. |
| P9 | Follow the withdrawal instructions displayed before making a choice. |
| P10 | Operate both the immediate consent action and the action for changing individual settings. |
| P11 | Compare text appearance for the two primary actions. Measure each label against its own background for at least 5:1 contrast. Check enabled and focused states. |
| P12 | Compare the first-layer third-party count with the linked vendor list after adding and removing a selected vendor. |
| P13 | For standard stacks verify that the nonstandard-text indicator stays off. A commercial configuration must enforce the restrictions on publisher-specific modified stack wording. |
| P14 | Compare displayed names and the feature explanation against the current localized GVL. Verify ordinary features are informational and have no standalone consent controls. |
| P15 | From the detail layer, open the full user-facing descriptions and examples for both purposes and features and other displayed categories that have them. |
| P16 | Confirm users can distinguish non-framework vendors and non-framework purposes wherever both appear. |
| P17 | Enable a vendor using LI. Find the explanation and follow the visible initial-layer link to the LI choices. |
| P18 | Read the notice as that visitor. It must explain that they can object. |
| P19 | Inspect an individual vendor’s privacy link, declarations and legal bases. Independently change one purpose and one vendor and reopen to verify persistence. |
| P20 | Choose one disclosed special feature without enabling another. Save and compare both bits against the UI. |
| P21 | Reset the browser. Check every optional consent and special-feature control before the visitor interacts. |
| P22 | At the LI layer find the data involved and the services to which processing and objection apply. |
| P23 | Exercise and reverse an LI objection for just one vendor, then just one purpose. Inspect downstream signals. |
| P24 | Check the displayed maximum device-storage lifetime, refresh behavior and per-purpose storage disclosures against the configured vendors’ declarations. |
| P25 | Reconcile each purpose’s counts and linked vendor lists separately for consent and LI, including a vendor that declares multiple purposes. |
| P26 | Follow a vendor’s LI explanation link and verify that it explains the interest, in the available applicable language. |
| P27 | Compare the visible retention by vendor and purpose with the declared purpose value or vendor’s standard retention. |
| P28 | Compare each vendor’s displayed data categories with its declaration. |
| P29 | Verify the standard-only implementation cannot transmit a customized illustration indicator. For any proposed customization review IV.21(7) before enabling it. |
| P30 | Compare the CMP storage description with browser storage actually used, its maximum lifetime and any server-held choice. Distinguish this from vendor retention. |
| P31 | Reopen the preference center from each publisher entry surface, including checkout or embedded surfaces where the CMP applies. |
| P32 | After granting everything use the equivalent one-step withdrawal action. Observe the UI, API, client and server decisions on the same revision. |

## Requirements to exercise beyond the baseline

| Source | Test and evidence |
| --- | --- |
| Policies 5.0.b, Appendix B.B(f) and B.C(b)(VII); July timeline | Display the GVL’s standard explanation alongside the feature details and provide feature examples. Use the updated name for Special Feature 2 where selected. Explain how vendor choices, special purposes and special features interact, including the applicable security exception. Record this-device, service/group and any cross-device reach accurately. The web deadline was 2026-10-23. Mobile apps and CTV have a separate 2027-02-23 deadline. |
| Policies II.4–7, IV.20–21 | Configure two different publisher vendor lists, restrictions and legal bases; inspect both the notice and encoded restrictions. Refresh a deleted/added vendor or materially changed purpose/legal basis. New processing needs disclosure before a positive signal is emitted. Check the full set of nonoptional functions for a commercial CMP. |
| Policies II.2–3, II.7–8; Terms §§1, 3–5, 8 | Designate the accountable operator, inventory publisher contracts and supported environments, and prepare attestations privately with blank ID. After authorized registration and IAB verification, use the assigned ID, published listing and accepted environment when completing public disclosures. Keep a contact and a process for policy changes, complaints and remediation. |
| CMP API specification | Exercise the stub before other scripts, listener IDs, response success/failure, normal and error lifecycle states, and nested cross-origin callers. Check each TCData field against an independent decoder and ensure a rejected or withdrawn choice propagates to listeners. |
| Deployment integration | Run the actual configured site with network capture before consent, after a mixed choice and after withdrawal or expiry. Repeat for delayed SDK load, queued events, reload, other tab and offline/retry. Include every browser tag and server destination. A checkout or purchase should still function when all optional tracking is refused. |
| Evidence lifecycle | Retrieve a decision using a synthetic opaque receipt reference; reconstruct the notice and choice at that time. Exercise withdrawal, expiry, tenant isolation and deletion under the publisher's retention schedule. Record the notice/GVL versions and decisions separately from ad identifiers. Publisher policy and applicable law determine the retention period. |

[May policy](https://iabeurope.eu/wp-content/uploads/TCF-Policies-TransparencyConsentFramework_Policies_Version-2026-05-29.5.0.b.docx.pdf) · [July implementation notice](https://iabeurope.eu/wp-content/uploads/TCF_V-CMP_comms_TCFpoliciesV5.0.bAndSpecificationsV2.4ConfirmationOf-theTimeline_160726_IABEurope.pdf) · [Programme terms](https://iabeurope.eu/iab-europe-transparency-consent-framework-terms-conditions/)

## Official validator and evidence handoff

1. Run the candidate on a clean desktop Chrome profile using synthetic choices and a test publisher. IAB's guide allows a staging installation. Prepare a URL that IAB can reach when submission is authorized. A developer's loopback server is useful for engineering checks but provides no remotely accessible submission URL.
2. Record the candidate commit, date, operator, browser version, extension version, URL and catalogue edition. Use the IAB Europe CMP Validator, simulate a first visit, exercise the choices, perform its manual checks and export its CSV. The store description says an installation without the standard API cannot be audited by the extension. There is no verified official localhost pass for this package.
3. Compare that CSV against the current catalogue. Use at least the v2.4.0 release that includes the November web controls. Record the actual release and compare v2.4 textual disclosures by hand. Resolve failures, rerun and attach the before/after results. Redact identifiers from screenshots and network recordings; analyst traces should use synthetic data.
4. If registration is later authorized, submit the agreed test URL and requested evidence, then follow IAB's instructions for the validation environment. IAB validates the UI and technical behavior for each supported environment before assigning the operational ID. Keep the operating ID and any validation credentials separate from code and test fixtures. The CMP listing and third-party vendor registration are separate programme decisions.

The TCF technical specifications are published under CC BY 3.0; the official JavaScript toolkit uses Apache-2.0. Preserve attribution and included notices when reusing them. The programme terms govern participation and use of framework branding. A commercial installation's legal compliance, individual publisher disclosures and IAB's determination each require their own evidence. [IAB validator guide](https://iabeurope.eu/wp-content/uploads/2023/05/TCF-v2.2-CMP-Validator-User-Guide_15052023.pdf) · [Chrome extension](https://chromewebstore.google.com/detail/cmp-validator/ffhhjklgcfabkpholngojpkijlafjooc) · [2025 compliance report, section 3.1](https://iabeurope.eu/wp-content/uploads/TCF-Compliance-Report-2025.pdf) · [Specification licence](https://github.com/InteractiveAdvertisingBureau/GDPR-Transparency-and-Consent-Framework) · [Toolkit licence](https://github.com/InteractiveAdvertisingBureau/iabtcf-es/blob/master/LICENSE)

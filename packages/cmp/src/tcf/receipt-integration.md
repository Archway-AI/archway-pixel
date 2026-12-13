# Wiring an enrolled web validation host

The validation build binds one origin, CMP identity, publisher disclosure and `noticeId` in `validation-installation.mjs`. The repository ships an empty installation record. Include the matched regional policy ID and version, exact displayed notice, language, GVL version, vendor set and publisher restrictions in the notice hash. Archive that notice so an operator can reconstruct the decision.

## Same-origin receipt service

On the server, create the verifier from the reviewed installation. For each read or write, construct a service using the authenticated first-party subject and site configuration. Derive the subject from the server session or opaque first-party cookie. Enforce the same-origin request and CSRF checks on the write route.

```js
const verify = await createEnrolledReceiptVerifier()
function serviceFor(session, site) {
  return scopedReceiptService(db, {
    tenant: site.tenant,
    origin: site.origin,
    subject: session.preferenceSubject,
    noticeId: site.noticeId,
    lifetimeMs: site.approvedReceiptLifetimeMs,
    verify,
  })
}

// GET /privacy/receipt
const current = serviceFor(session, site).read()

// POST /privacy/receipt, after validating request origin and content type
const committed = serviceFor(session, site).commit(parsedProposal)
```

Return the complete result with `Cache-Control: no-store`. A revision conflict should return HTTP 409. On a trusted visitor request, resolve the current regional notice on the server and call `read()`. A notice change invalidates the previous receipt even when the visitor later returns to the same region. Delivery workers use `current()` under the expected installation and notice. It can read a current receipt without changing the visitor's policy. Legacy rows without a regional notice head require a fresh decision. The SQLite reference writes the receipt, signal and latest revision in one transaction and treats an identical retry of the current request as a single decision. Run `purgeExpiredReceipts(db)` on the controller's retention schedule. Keep receipt responses and TC Strings out of request logs and tracking events.

## Notice integration

Bundle the enrolled bootstrap at the start of the host page, before vendors. The receipt service below is an example using same-origin HTTP. Its read must reach the authoritative database.

```js
async function receiptRequest(method, proposal) {
  const response = await fetch('/privacy/receipt', {
    method, credentials: 'same-origin', cache: 'no-store',
    headers: proposal ? { 'Content-Type': 'application/json' } : {},
    body: proposal ? JSON.stringify(proposal) : undefined,
  })
  if (!response.ok) throw new Error('Receipt request failed: ' + response.status)
  return response.json()
}

const consent = await startValidationInstallation({
  read: () => receiptRequest('GET'),
  commit: proposal => receiptRequest('POST', proposal),
})

// On a fresh visit, render the notice, then announce its visible transparency.
if (consent.needsNotice()) {
  await renderNotice()
  consent.show()
}

// Invoke after the visitor confirms. Keep the form open on failure.
const receipt = await consent.save(confirmedChoices)

// Invoke on account, site or notice replacement, and before page retirement.
consent.retire()
```

A valid receipt restores its original signal on startup. Show the notice on a fresh visit or when the user opens preferences. A save prepares the wire value privately, submits the exact choices and signal with the previously observed revision, and publishes the signal only after verifying both the acknowledgement and a fresh head read. While a write is pending or failed, the API stops returning the previous choice. Repeat an ambiguous save with the same selected values in the same installation. A conflicting edit requires reloading the current receipt and asking for a new decision.

The final head read resolves writes already committed at that instant. Subscribe the production host to account, withdrawal and cross-tab invalidation and enforce the latest receipt at the server immediately before dispatch. A browser cannot retract data a vendor has already received. Real validation still requires the enrolled identity, an actual authenticated endpoint, and the IAB web checks.

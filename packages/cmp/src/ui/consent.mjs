import { applyAppearance, createBrandLogo, resolveAppearance } from './appearance.mjs'
import { allowedChoice, emptyChoice, isValidChoice } from './choices.mjs'

let mountNumber = 0

function supportsCompactNotice(notice) {
  return (
    notice.source === 'publisher' &&
    notice.firstLayer === 'compact' &&
    notice.policy?.experience === 'opt-in' &&
    !notice.advertisingOptOut &&
    !notice.features.length &&
    !notice.specialFeatures.length &&
    !notice.specialPurposes.length &&
    notice.vendors.every(
      (vendor) =>
        !Object.keys(vendor.interests).length &&
        !Object.keys(vendor.specialPurposes).length &&
        !vendor.features.length &&
        !vendor.specialFeatures.length
    )
  )
}

// The caller supplies reviewed notice content, saved choices scoped to this notice, and durable storage.
export function mountConsent(
  root,
  {
    notice,
    appearance,
    initialChoice = null,
    saveChoice,
    forceOpen = false,
    receiptId = null,
    gpcActive = false,
  }
) {
  const theme = resolveAppearance(appearance)
  const doc = root.ownerDocument
  const prefix = `archway-consent-${++mountNumber}-`
  const copy = (key) => {
    if (!notice.messages[key]) throw new TypeError(`Missing notice translation: ${key}`)
    return notice.messages[key]
  }
  const format = (key, values) => copy(key).replace(/\{(\w+)\}/g, (_, token) => values[token])
  const node = (tag, content) => {
    const el = doc.createElement(tag)
    if (content !== undefined) el.textContent = content
    return el
  }
  const button = (label, click) => {
    const el = node('button', label)
    el.type = 'button'
    el.addEventListener('click', click)
    return el
  }
  const settings = button(copy('settings'), () => open())
  settings.className = 'aw-consent-trigger'
  settings.lang = notice.locale
  settings.setAttribute('aria-haspopup', 'dialog')
  const status = node('span')
  status.lang = notice.locale
  status.setAttribute('role', 'status')
  status.className = 'aw-consent-status'
  const dialog = node('dialog')
  dialog.lang = notice.locale
  dialog.className = 'aw-consent'
  dialog.setAttribute('aria-labelledby', prefix + 'title')
  dialog.setAttribute('closedby', 'closerequest')
  const card = node('div')
  card.className = 'aw-consent-card'
  const error = node('p')
  error.setAttribute('role', 'alert')
  const progress = node('span')
  progress.setAttribute('role', 'status')
  for (const surface of [dialog, settings, status]) applyAppearance(surface, theme)
  dialog.append(card)
  root.append(settings, status, dialog)

  let saved = isValidChoice(notice, initialChoice) ? structuredClone(initialChoice) : null
  let draft,
    busy = false,
    destroyed = false
  const all = allowedChoice(notice)
  const compactNotice = supportsCompactNotice(notice)
  if (compactNotice) dialog.classList.add('aw-consent-publisher')
  const isCompactSheet = () => dialog.dataset.firstLayer === 'compact'
  let releaseClearance
  function reserveSheetSpace() {
    const spacer = node('div')
    spacer.className = 'aw-consent-clearance'
    spacer.setAttribute('aria-hidden', 'true')
    doc.body.append(spacer)
    function updateScrollInset() {
      const heights = Array.from(
        doc.body.querySelectorAll(':scope > .aw-consent-clearance'),
        (el) => el.offsetHeight
      )
      const inset = Math.max(0, ...heights)
      doc.documentElement.style.setProperty(
        '--aw-consent-visible-height',
        inset ? inset + 'px' : ''
      )
    }
    const resize = () => {
      spacer.style.blockSize =
        Math.ceil(doc.documentElement.clientHeight - dialog.getBoundingClientRect().top) + 'px'
      updateScrollInset()
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(dialog)
    releaseClearance = () => {
      observer.disconnect()
      spacer.remove()
      updateScrollInset()
    }
  }
  function closeDialog() {
    dialog.close()
    releaseClearance?.()
    releaseClearance = undefined
  }
  function close() {
    if (!busy && dialog.open) {
      const returnFocus =
        !isCompactSheet() || doc.activeElement === doc.body || dialog.contains(doc.activeElement)
      closeDialog()
      if (returnFocus) settings.focus()
    }
  }
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault()
    close() // Dismissal records no choice. The dispatcher keeps its existing state.
  })
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isCompactSheet()) {
      event.preventDefault()
      close()
    }
  })

  async function persist(action, next) {
    if (busy || destroyed) return
    busy = true
    error.textContent = ''
    progress.textContent = copy('saving')
    const controls = [...card.querySelectorAll('button,input')]
    const activeControl = doc.activeElement
    controls.forEach((control) => {
      control.disabled = true
    })
    try {
      const result = await saveChoice(structuredClone(next), action)
      if (destroyed) return
      saved = structuredClone(next)
      receiptId = result?.receiptId ?? null
      gpcActive = result?.gpcActive ?? gpcActive
      status.textContent = copy('saved')
      busy = false
      close()
    } catch {
      if (destroyed) return
      error.textContent = copy('failed')
      controls.forEach((control) => {
        control.disabled = false
      })
      if (!isCompactSheet() || doc.activeElement === doc.body || dialog.contains(doc.activeElement))
        activeControl?.focus()
    } finally {
      busy = false
      progress.textContent = ''
    }
  }

  function optOutOfAdvertising() {
    const retainedVendors = notice.vendors.filter(
      (vendor) => !notice.advertisingOptOut.vendorIds.includes(vendor.id)
    )
    const retained = allowedChoice({ ...notice, vendors: retainedVendors })
    const next = structuredClone(saved ?? emptyChoice())
    for (const field of Object.keys(next))
      next[field] = next[field].filter((id) => retained[field].includes(id))
    return persist('save', next)
  }

  function toggle(field, id, label, objection = false) {
    const input = node('input')
    input.type = 'checkbox'
    input.checked = objection !== draft[field].includes(id)
    input.addEventListener('change', () => {
      draft[field] = draft[field].filter((value) => value !== id)
      if (objection !== input.checked) draft[field] = [...draft[field], id].sort((a, b) => a - b)
    })
    const el = node('label')
    el.className = 'aw-consent-option'
    el.append(input, doc.createTextNode(label))
    return el
  }
  function choiceHeading(name, field, id, label) {
    const title = node('h4')
    const control = toggle(field, id, name)
    control.querySelector('input').setAttribute('aria-label', label)
    control.classList.add('aw-consent-choice-title')
    title.append(control)
    return title
  }

  function jump(key) {
    const target = card.querySelector(`#${prefix}${key}`)
    target?.focus()
    target?.scrollIntoView({ block: 'start' })
  }
  function disclosuresLink(label, section) {
    const el = node('a', label)
    el.href = `#${prefix}${section}`
    el.addEventListener('click', (event) => {
      event.preventDefault()
      if (!busy) showDetails(section)
    })
    return el
  }
  function vendorLink() {
    const count = notice.vendors.length
    const key = count === 1 ? 'vendorLink' : 'vendorsLink'
    const names = new Intl.ListFormat(notice.locale).format(notice.vendors.map((v) => v.name))
    return disclosuresLink(format(key, { count, names }), 'vendors')
  }
  function heading(section) {
    const el = node('h3', copy(section))
    el.id = prefix + section
    el.tabIndex = -1
    return el
  }
  function description(el, item) {
    el.append(node('p', item.description))
    for (const example of item.illustrations ?? []) {
      const detail = node('p')
      detail.className = 'aw-consent-example'
      detail.append(node('strong', copy('example') + ' '), doc.createTextNode(example))
      el.append(detail)
    }
  }
  function affected(definition, id, membership) {
    return notice.vendors.filter((vendor) =>
      definition === 'purposes' || definition === 'specialPurposes'
        ? Object.hasOwn(vendor[membership], id)
        : vendor[membership].includes(id)
    )
  }
  function group(definition, membership, field, objection = false) {
    const fragment = doc.createDocumentFragment()
    for (const item of notice[definition]) {
      const vendors = affected(definition, item.id, membership)
      if (!vendors.length) continue
      const entry = node('div')
      const choiceAtTitle = compactNotice && field === 'purposeConsents'
      if (choiceAtTitle) {
        entry.className = 'aw-consent-purpose'
        entry.append(choiceHeading(item.name, field, item.id, format('allow', { name: item.name })))
      } else entry.append(node('h4', item.name))
      description(entry, item)
      entry.append(
        node(
          'p',
          format(vendors.length === 1 ? 'oneVendor' : 'counts', {
            count: vendors.length,
            names: vendors.map((v) => v.name).join(', '),
          })
        )
      )
      if (field && !choiceAtTitle)
        entry.append(
          toggle(
            field,
            item.id,
            format(objection ? 'object' : 'allow', { name: item.name }),
            objection
          )
        )
      fragment.append(entry)
    }
    return fragment
  }
  function documentLink(label, external, localId) {
    const a = node('a', copy(label))
    if (external) {
      const url = new URL(external)
      if (url.protocol !== 'https:') throw new TypeError('Vendor disclosure URLs must use HTTPS')
      a.href = url.href
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
    } else {
      a.href = `#${prefix}${localId}`
      a.addEventListener('click', (e) => {
        e.preventDefault()
        jump(localId)
      })
    }
    return a
  }
  const listNames = (items, ids) =>
    items
      .filter((item) => ids.includes(item.id))
      .map((item) => item.name)
      .join(', ')
  function vendorRow(vendor) {
    const entry = node('article')
    const selectable = Object.keys(vendor.consent).length > 0
    const label = selectable ? `${vendor.name} — ${copy('vendorConsent')}` : ''
    if (compactNotice && selectable) {
      entry.append(choiceHeading(vendor.name, 'vendorConsents', vendor.id, label))
    } else {
      entry.append(node('h4', vendor.name))
      if (selectable) entry.append(toggle('vendorConsents', vendor.id, label))
    }
    const disclosure = compactNotice ? node('details') : entry
    if (compactNotice) {
      disclosure.className = 'aw-consent-disclosure'
      const title = notice.messages.partnerDetails ?? copy('details')
      const summary = node('summary', title)
      summary.setAttribute('aria-label', `${title} — ${vendor.name}`)
      disclosure.append(summary)
      entry.append(disclosure)
    }
    for (const [basis, key, defs] of [
      ['consent', 'consentBasis', notice.purposes],
      ['interests', 'interestBasis', notice.purposes],
      ['specialPurposes', 'specialPurposes', notice.specialPurposes],
    ]) {
      for (const [id, days] of Object.entries(vendor[basis])) {
        const item = defs.find((def) => def.id === Number(id))
        const legalBasis =
          basis === 'specialPurposes' ? `${copy(key)} (${copy('interestBasis')})` : copy(key)
        disclosure.append(
          node('p', format('retention', { name: item.name, basis: legalBasis, days }))
        )
      }
    }
    for (const key of ['features', 'specialFeatures', 'dataCategories']) {
      if (vendor[key].length)
        disclosure.append(node('p', `${copy(key)} — ${listNames(notice[key], vendor[key])}`))
    }
    disclosure.append(node('p', `${copy('storage')} — ${vendor.storage}`))
    if (vendor.storageDetails?.length) {
      const list = node('ul')
      if (!vendor.storageUrl) {
        const id = `storage-${vendor.id}`
        list.id = prefix + id
        list.tabIndex = -1
        disclosure.append(documentLink('storageSource', null, id))
      }
      for (const detail of vendor.storageDetails) list.append(node('li', detail))
      disclosure.append(list)
    }
    if (vendor.storageUrl) disclosure.append(documentLink('storageSource', vendor.storageUrl))
    for (const [label, field, url] of [
      ['vendorPolicy', 'policy', 'policyUrl'],
      ['vendorInterest', 'interest', 'interestUrl'],
    ]) {
      if (!vendor[field] && !vendor[url]) continue
      const id = `${field}-${vendor.id}`
      disclosure.append(documentLink(label, vendor[url], id))
      if (vendor[field]) {
        const text = node('p', vendor[field])
        text.id = prefix + id
        text.tabIndex = -1
        disclosure.append(text)
      }
    }
    return entry
  }
  function dismissButton() {
    const dismiss = button('', close)
    dismiss.className = 'aw-consent-dismiss'
    dismiss.title = copy('close')
    dismiss.setAttribute('aria-label', copy('close'))
    const cross = node('span', '×')
    cross.setAttribute('aria-hidden', 'true')
    dismiss.append(cross, node('span', copy('close')))
    return dismiss
  }
  function buildHeader(back) {
    const header = node('header')
    const identity = node('div')
    identity.className = 'aw-consent-identity'
    const logo = createBrandLogo(doc, theme.logoDataUrl)
    if (logo) identity.append(logo)
    const name = theme.brandName || notice.publisher
    const attribution = node('span')
    attribution.append(node('strong', name))
    if (notice.source === 'publisher') {
      if (name !== notice.publisher) attribution.append(node('small', notice.publisher))
    } else {
      const source = copy(notice.source === 'gvl' ? 'offlineGvl' : 'demo')
      attribution.append(
        node('small', name === notice.publisher ? source : `${notice.publisher} · ${source}`)
      )
    }
    identity.append(attribution)
    header.append(identity)
    if (back) header.append(back)
    header.append(dismissButton())
    return header
  }

  function overview(title, body) {
    const summary = node('div')
    summary.className = 'aw-consent-summary'
    summary.append(node('p', notice.intro), vendorLink())
    const uses = node('div')
    uses.className = 'aw-consent-uses'
    const listed = node('ul')
    for (const item of notice.purposes.filter(
      (item) =>
        all.purposeConsents.includes(item.id) || all.purposeLegitimateInterests.includes(item.id)
    ))
      listed.append(node('li', item.name))
    uses.append(node('h3', copy('purposes')), listed)
    if (all.specialFeatureOptins.length)
      uses.append(
        node(
          'p',
          `${copy('specialFeatures')} — ${listNames(notice.specialFeatures, all.specialFeatureOptins)}`
        )
      )
    if (all.purposeLegitimateInterests.length) {
      summary.append(
        node('p', copy('interestIntro')),
        disclosuresLink(copy('interests'), 'interests')
      )
    }
    const conditions = node('div')
    conditions.className = 'aw-consent-conditions'
    conditions.append(
      node('p', notice.scope),
      node('p', notice.consequences),
      node('p', notice.reopen)
    )
    body.append(title, summary, uses, conditions)
  }

  function render(details = false, target) {
    if (details) dialog.dataset.layout = 'drawer'
    const title = node('h2', copy(details ? 'details' : 'title'))
    title.id = prefix + 'title'
    title.tabIndex = -1
    const body = node('section')
    body.className = details ? 'aw-consent-details' : 'aw-consent-overview'
    const footer = node('footer')
    let headerBack
    const rejectAction = saved ? 'withdraw' : 'reject'
    if (!details) {
      if (isCompactSheet()) {
        body.className = 'aw-consent-compact'
        const intro = node('p', notice.intro + ' ')
        intro.append(vendorLink())
        const mark = createBrandLogo(doc, theme.logoDataUrl)
        if (mark) title.prepend(mark)
        body.append(dismissButton(), title, intro, node('p', notice.reopen))
      } else overview(title, body)
      if (notice.advertisingOptOut)
        footer.append(button(notice.advertisingOptOut.label, optOutOfAdvertising))
      footer.append(
        button(copy('accept'), () => persist('accept', all)),
        button(copy(rejectAction), () => persist(rejectAction, emptyChoice())),
        button(copy('customize'), () => showDetails())
      )
    } else {
      const back = button(copy('back'), () => render())
      back.className = 'aw-consent-back'
      body.append(title)
      if (compactNotice) {
        headerBack = back
        body.append(node('p', notice.messages.selectionHint ?? notice.intro))
        if (gpcActive && notice.demoMessages?.gpcActive)
          body.append(node('p', notice.demoMessages.gpcActive))
      } else body.append(back, node('p', notice.scope), node('p', notice.intro))
      body.append(heading('purposes'), group('purposes', 'consent', 'purposeConsents'))
      if (all.specialFeatureOptins.length)
        body.append(
          heading('specialFeatures'),
          group('specialFeatures', 'specialFeatures', 'specialFeatureOptins')
        )
      if (all.purposeLegitimateInterests.length) {
        const objectionsMessage = node('p')
        objectionsMessage.setAttribute('role', 'status')
        body.append(
          heading('interests'),
          node('p', copy('interestIntro')),
          group('purposes', 'interests', 'purposeLegitimateInterests', true)
        )
        for (const vendor of notice.vendors.filter((v) => Object.keys(v.interests).length))
          body.append(
            toggle(
              'vendorLegitimateInterests',
              vendor.id,
              format('object', { name: vendor.name }),
              true
            )
          )
        body.append(
          button(copy('objectAll'), () => {
            draft.purposeLegitimateInterests = []
            draft.vendorLegitimateInterests = []
            render(true, 'interests')
            card.querySelector('[data-objections-status]').textContent = copy('objected')
          }),
          objectionsMessage
        )
        objectionsMessage.dataset.objectionsStatus = ''
      }
      if (notice.features.length)
        body.append(
          heading('features'),
          node('p', notice.featureExplanation),
          group('features', 'features')
        )
      if (notice.specialPurposes.length)
        body.append(
          heading('specialPurposes'),
          node('p', notice.specialPurposeExplanation),
          group('specialPurposes', 'specialPurposes')
        )
      body.append(
        heading('vendors'),
        ...notice.vendors.map(vendorRow),
        heading('dataCategories'),
        group('dataCategories', 'dataCategories'),
        heading('how')
      )
      if (compactNotice) {
        body.append(node('p', notice.scope))
        if (notice.messages.selectionHint) body.append(node('p', notice.intro))
        body.append(node('p', notice.consequences))
      }
      body.append(node('p', notice.choiceStorage), node('p', notice.reopen))
      footer.append(
        button(copy('save'), () => persist('save', draft)),
        button(copy(rejectAction), () => persist(rejectAction, emptyChoice()))
      )
    }
    if (gpcActive && notice.demoMessages?.gpcActive && !(compactNotice && details))
      body.append(node('p', notice.demoMessages.gpcActive))
    if (receiptId && notice.demoMessages?.receipt)
      body.append(node('p', notice.demoMessages.receipt.replace('{id}', receiptId)))
    card.replaceChildren(
      ...(isCompactSheet() ? [] : [buildHeader(headerBack)]),
      body,
      error,
      progress,
      footer
    )
    if (dialog.open) {
      if (target) jump(target)
      else {
        body.scrollTop = 0
        title.focus({ preventScroll: true })
      }
    }
  }
  function showDetails(target) {
    if (isCompactSheet()) openLayout('drawer', true, target)
    else render(true, target)
  }
  function openLayout(layout, details = false, target) {
    if (busy || destroyed || (dialog.open && !isCompactSheet())) return
    if (dialog.open) closeDialog() // An open nonmodal dialog cannot enter the modal top layer.
    status.textContent = ''
    error.textContent = ''
    draft = structuredClone(saved ?? emptyChoice())
    if (layout === 'compact') {
      dialog.dataset.layout = 'sheet'
      dialog.dataset.firstLayer = 'compact'
      render()
      // Opening declaratively keeps focus on the storefront as the notice arrives.
      dialog.open = true
      reserveSheetSpace()
      return
    }
    delete dialog.dataset.firstLayer
    dialog.dataset.layout = layout
    render(details)
    dialog.showModal()
    dialog.scrollTop = 0
    if (target) jump(target)
    else card.querySelector('h2').focus({ preventScroll: true })
  }
  function open() {
    openLayout('drawer', compactNotice)
  }
  if (forceOpen) openLayout('drawer')
  else if (!saved && notice.policy?.experience !== 'privacy-link')
    openLayout(compactNotice ? 'compact' : theme.firstVisitLayout)
  return {
    open,
    destroy() {
      destroyed = true
      if (dialog.open) closeDialog()
      dialog.remove()
      settings.remove()
      status.remove()
    },
  }
}

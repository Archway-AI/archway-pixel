import { handleFrameCall } from './frame-bridge.mjs'
import { createLoadingInterface } from './listeners.mjs'
import { validationInstallation } from './validation-installation.mjs'

// Bundle as a synchronous script in the enrolled validation page's head.
// The origin, CMP identity and candidate build are enrollment-specific.
export function installValidationStub() {
  const install = validationInstallation
  if (!install)
    throw new Error('IAB web validation enrollment and installation details are required')
  if (
    !Number.isInteger(install.cmpId) ||
    install.cmpId < 2 ||
    install.cmpId > 4095 ||
    !Number.isInteger(install.cmpVersion) ||
    install.cmpVersion < 1 ||
    install.cmpVersion > 4095 ||
    !install.origin.startsWith('https://') ||
    globalThis.location?.origin !== install.origin ||
    globalThis.window?.top !== globalThis.window ||
    typeof globalThis.window?.__tcfapi !== 'undefined' ||
    globalThis.window.frames.__tcfapiLocator
  ) {
    throw new Error('Validation requires the enrolled top-level origin, identity and a single CMP')
  }
  const host = window
  const bridge = createLoadingInterface(structuredClone(install.gvl))
  host.__tcfapi = bridge.dispatch
  host.addEventListener('message', (event) => handleFrameCall(host.__tcfapi, event))
  const addLocator = () => {
    if (host.frames.__tcfapiLocator) return
    const locator = host.document.createElement('iframe')
    locator.name = '__tcfapiLocator'
    locator.hidden = true
    locator.title = 'Consent API locator'
    host.document.body.appendChild(locator)
  }
  if (host.document.body) addLocator()
  else host.document.addEventListener('DOMContentLoaded', addLocator, { once: true })
  return { install, bridge }
}

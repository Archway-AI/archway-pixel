const vendorCommands = new Set([
  'ping',
  'addEventListener',
  'removeEventListener',
  'getTCData',
  'getVendorList',
])

// The official 1.5.22 stub clears the source window after the first dispatch.
// A listener's callback must still reach its originating frame on future updates.
// This adapter has no global side effects. A registered installation supplies dispatch.
export function handleFrameCall(dispatch, event) {
  const target = event.source
  if (!target || typeof target.postMessage !== 'function') return
  const serialized = typeof event.data === 'string'
  let message = event.data
  if (serialized) {
    try {
      message = JSON.parse(message)
    } catch {
      return
    }
  }
  const call = message?.__tcfapiCall
  if (!call || typeof call.command !== 'string' || !Object.hasOwn(call, 'callId')) return
  const origin = event.origin && event.origin !== 'null' ? event.origin : '*'
  const replyToFrame = (returnValue, success) => {
    const reply = { __tcfapiReturn: { returnValue, success, callId: call.callId } }
    target.postMessage(serialized ? JSON.stringify(reply) : reply, origin)
  }
  if (!vendorCommands.has(call.command)) return replyToFrame(null, false)
  dispatch(call.command, call.version, replyToFrame, call.parameter)
}

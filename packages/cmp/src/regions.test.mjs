import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createRegionalPolicySelector,
  readEdgeRegion,
  selectRegionalPolicy,
} from './regions.mjs'

test('known subdivisions take precedence over the national experience', () => {
  for (const [country, subdivision, id, experience, locale] of [
    ['US', 'ca', 'us-ca', 'privacy-link', 'en'],
    ['us', 'Us-Co', 'us-co', 'privacy-link', 'en'],
    ['US', 'US-NM', 'us', 'privacy-link', 'en'],
    ['US', 'DC', 'us', 'privacy-link', 'en'],
    ['CA', 'ca-qc', 'ca-qc', 'opt-in', 'fr'],
    ['CA', 'AB', 'ca', 'opt-in', 'en'],
    ['CA', 'NU', 'ca', 'opt-in', 'en'],
    ['MX', 'MX-NLE', 'mx', 'opt-in', 'es'],
    ['MX', null, 'mx', 'opt-in', 'es'],
    ['GB', 'ENG', 'uk', 'opt-in', 'en'],
    ['GB', undefined, 'uk', 'opt-in', 'en'],
  ]) {
    const policy = selectRegionalPolicy({ country, subdivision })
    assert.deepEqual(policy, { id, version: 1, locale, experience })
    assert.ok(Object.isFrozen(policy))
  }
})

test('all 30 EEA members get the EEA notice', () => {
  const members =
    'AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IS IT LI LT LU LV MT NL NO PL PT RO SE SI SK'
  for (const country of members.split(' ')) {
    assert.deepEqual(selectRegionalPolicy({ country }), {
      id: 'eea',
      version: 1,
      experience: 'opt-in',
      locale: 'en',
    })
  }
  for (const country of ['CH', 'TR', 'RS', 'JE', 'FO']) {
    assert.equal(selectRegionalPolicy({ country }).id, 'fallback')
  }
})

test('absent, unqualified or contradictory input falls back to strict opt-in', () => {
  const fallback = { id: 'fallback', version: 1, experience: 'opt-in', locale: 'en' }
  for (const region of [
    undefined,
    null,
    {},
    { subdivision: 'CA' },
    { country: 'UK' },
    { country: 'US' },
    { country: 'CA' },
    { country: 'CA', subdivision: 'California' },
    { country: 'US', subdivision: 'CA-QC' },
    { country: 'CA', subdivision: 'US-CA' },
    { country: 'CA', subdivision: 'CA' },
    { country: 'US', subdivision: 'ON' },
    { country: 'US', subdivision: 'XX' },
    { country: 'US', subdivision: 'NM, CA' },
    { country: 'US', subdivision: ['CA'] },
    { country: 'US', subdivision: 1 },
    { country: 'US,MX', subdivision: 'CA' },
    { country: 'uſ', subdivision: 'CA' },
    { country: 'MX', subdivision: 'US-NM' },
    { country: 'DE', subdivision: 'DE-BY, US-CA' },
    { country: 'MX', subdivision: '' },
    { country: ['US'], subdivision: 'CA' },
    { country: 'USA', subdivision: 'CA' },
    { cookie: 'country=US', query: { country: 'US' }, locale: 'en-US' },
  ])
    assert.deepEqual(selectRegionalPolicy(region), fallback)
})

test('subdivision overrides belong to one publisher and never grant permissions', () => {
  const ny = { id: 'us-ny', version: 3, experience: 'opt-in', locale: 'en' }
  const config = {
    subdivisionOverrides: {
      'US-NY': ny,
      'CA-QC': { id: 'ca-qc', version: 2, experience: 'opt-in', locale: 'fr-CA' },
    },
  }
  const select = createRegionalPolicySelector(config)
  ny.experience = 'privacy-link'
  const result = select({ country: 'US', subdivision: 'NY' })
  assert.deepEqual(result, { id: 'us-ny', version: 3, experience: 'opt-in', locale: 'en' })
  assert.ok(Object.isFrozen(result))
  assert.equal(select.byId(result.id), result)
  assert.equal(select.byId('us-ny').version, 3)
  assert.equal(selectRegionalPolicy.byId('us-ny'), null)
  assert.equal(select.byId('US-NY'), null)
  assert.equal(select.byId('__proto__'), null)
  assert.equal(select.byId('ca-qc').version, 2)
  assert.deepEqual(
    select({ country: 'CA', subdivision: 'QC' }),
    config.subdivisionOverrides['CA-QC']
  )
  assert.equal(selectRegionalPolicy({ country: 'US', subdivision: 'NY' }).id, 'us')
  assert.equal(select({ country: 'CA', subdivision: 'NY' }).id, 'fallback')
  assert.equal(select({ country: 'US', subdivision: 'CA' }).id, 'us-ca')
  assert.equal(select({ country: 'US', subdivision: 'NJ' }).id, 'us')
})

test('invalid publisher rules cannot silently select a different policy or reuse its revision', () => {
  const rule = { id: 'us-ca', version: 1, experience: 'privacy-link', locale: 'en' }
  for (const [key, value] of [
    ['US', rule],
    ['CA', rule],
    ['US-QC', rule],
    ['US-CA', { ...rule, id: 'us' }],
    ['US-CA', { ...rule, version: 0 }],
    ['US-CA', { ...rule, version: '1' }],
    ['US-CA', { ...rule, experience: 'allow' }],
    ['US-CA', { ...rule, locale: 'en,x' }],
    ['US-CA', { ...rule, experience: 'opt-in' }],
  ])
    assert.throws(() => createRegionalPolicySelector({ subdivisionOverrides: { [key]: value } }))
})

test('only an explicitly trusted Vercel ingress supplies geo, and duplicate or malformed headers fail closed', () => {
  const headers = new Headers({
    host: 'example.vercel.app',
    'x-vercel-ip-country': 'US',
    'x-vercel-ip-country-region': 'CA',
    'x-forwarded-for': '192.0.2.1',
    'x-trusted-ingress': 'vercel',
    'cf-ipcountry': 'MX',
    'accept-language': 'fr-CA',
    cookie: 'country=CA; subdivision=QC',
  })
  const trusted = { trustedIngress: 'vercel' }
  assert.deepEqual(readEdgeRegion(headers), {})
  assert.deepEqual(readEdgeRegion(headers, { trustedIngress: true }), {})
  assert.deepEqual(readEdgeRegion(headers, trusted), { country: 'US', subdivision: 'CA' })
  assert.equal(selectRegionalPolicy(readEdgeRegion(headers, trusted)).id, 'us-ca')
  headers.append('x-vercel-ip-country-region', 'CO')
  assert.equal(selectRegionalPolicy(readEdgeRegion(headers, trusted)).id, 'fallback')
  headers.delete('x-vercel-ip-country-region')
  assert.equal(selectRegionalPolicy(readEdgeRegion(headers, trusted)).id, 'fallback')
  headers.append('x-vercel-ip-country', 'CA')
  assert.equal(selectRegionalPolicy(readEdgeRegion(headers, trusted)).id, 'fallback')
  headers.delete('x-vercel-ip-country')
  assert.equal(selectRegionalPolicy(readEdgeRegion(headers, trusted)).id, 'fallback')
})

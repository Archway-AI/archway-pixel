import assert from 'node:assert/strict'
import test from 'node:test'
import { allowedChoice, emptyChoice, isValidChoice } from './choices.mjs'
import { exampleNotice } from './example-notice.mjs'

test('each global selection contains only disclosed vendor activities', () => {
  assert.deepEqual(allowedChoice(exampleNotice), {
    purposeConsents: [1, 7, 8],
    vendorConsents: [65001, 65002],
    purposeLegitimateInterests: [10],
    vendorLegitimateInterests: [65001],
    specialFeatureOptins: [2],
  })
  const singleVendor = { ...exampleNotice, vendors: [exampleNotice.vendors[0]] }
  assert.deepEqual(allowedChoice(singleVendor), {
    purposeConsents: [1, 8],
    vendorConsents: [65001],
    purposeLegitimateInterests: [10],
    vendorLegitimateInterests: [65001],
    specialFeatureOptins: [],
  })
})

test('empty and independently selected purposes, vendors, features and interests round trip', () => {
  for (const override of [
    {},
    { vendorConsents: [65001] },
    { purposeLegitimateInterests: [10] },
    { specialFeatureOptins: [2] },
  ]) {
    assert.equal(isValidChoice(exampleNotice, { ...emptyChoice(), ...override }), true)
  }
})

test('rejects undeclared, duplicated, unsorted or malformed stored choices', () => {
  for (const change of [
    { purposeConsents: [10] },
    { purposeConsents: [1, 1] },
    { purposeConsents: [8, 7] },
    { vendorConsents: [65003] },
    { vendorLegitimateInterests: [65002] },
    { specialFeatureOptins: [1] },
    { vendorConsents: new Array(1) },
    { purposeConsents: ['1'] },
    { all: true },
  ]) {
    assert.equal(isValidChoice(exampleNotice, { ...emptyChoice(), ...change }), false)
  }
  for (const invalid of [null, undefined, {}, [], { vendorConsents: [] }])
    assert.equal(isValidChoice(exampleNotice, invalid), false)
})

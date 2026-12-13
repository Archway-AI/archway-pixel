import { english } from './messages.mjs'

// Private workshop content. These descriptions illustrate the controls using fictional vendors.
// A registered deployment needs current GVL declarations and the official localized policy text.
export const exampleNotice = {
  publisher: 'Example Shop',
  locale: 'en',
  messages: english,
  intro:
    'In this example, the vendors would store or read cookies and process browsing activity, device characteristics and browser identifiers for the purposes below.',
  scope:
    'Your choices apply to Example Shop in this browser. Choices do not carry across devices, accounts or other shops.',
  consequences:
    'You can use the shop with any setting. Accept all allows each listed purpose, vendor and special feature, including processing under legitimate interests. Reject all or Withdraw all also objects to each legitimate interest.',
  reopen: 'You can change or withdraw your choices at any time using Privacy settings.',
  choiceStorage:
    'A first-party cookie holds a random preference key for this service for up to 180 days. Local demo receipts expire 180 days after each decision and are purged on access. Optional activities start switched off. No advertising vendors are contacted.',
  featureExplanation:
    'Features describe how a vendor could carry out a purpose you allow. You can review these techniques here and control the related purposes and vendors.',
  specialPurposeExplanation:
    'The choices here cover purposes and optional special features. They do not offer an objection to special purposes. Where permitted for security or fraud prevention, certain device characteristics may be used even if an optional special feature is off.',
  purposes: [
    {
      id: 1,
      name: 'Store or read information on your device',
      description: 'A vendor could write a small identifier to this browser and read it again.',
      illustrations: [
        'When you return to the example shop, a vendor could recognize the browser used on an earlier visit.',
      ],
    },
    {
      id: 7,
      name: 'Measure advertising performance',
      description: 'A vendor could count views or interactions with an advertisement.',
      illustrations: ['A publisher could compare the number of clicks on two ads.'],
    },
    {
      id: 8,
      name: 'Measure content performance',
      description: 'A vendor could count which pages people read or use.',
      illustrations: ['The shop could compare visits to two different book descriptions.'],
    },
    {
      id: 10,
      name: 'Improve products and services',
      description: 'A vendor could use aggregated usage patterns to improve a service.',
      illustrations: [
        'An unusually high number of repeat clicks could help the team spot a confusing control.',
      ],
    },
  ],
  specialPurposes: [
    {
      id: 1,
      name: 'Protect the service against fraud and errors',
      description: 'Technical records could help detect suspicious traffic or diagnose an error.',
      illustrations: [
        'A burst of identical requests could trigger an investigation of automated traffic.',
      ],
    },
  ],
  features: [
    {
      id: 3,
      name: 'Recognize devices from automatically sent information',
      description:
        'A browser sends ordinary request information such as its software type. A vendor could use it to distinguish devices.',
      illustrations: [
        'A browser version supplied with a request could help distinguish two visits.',
      ],
    },
  ],
  specialFeatures: [
    {
      id: 2,
      name: 'Identify devices using actively requested information',
      description:
        'With your permission, a vendor could ask the browser for additional device details to recognize it.',
      illustrations: [
        'A vendor could request technical details such as the screen resolution for this purpose.',
      ],
    },
  ],
  dataCategories: [
    {
      id: 2,
      name: 'Device characteristics',
      description: 'General information about your browser, its settings or the device.',
    },
    {
      id: 3,
      name: 'Browser identifiers',
      description: 'A string used to distinguish one browser from another.',
    },
  ],
  vendors: [
    {
      id: 65001,
      name: 'Example Analytics',
      consent: { 1: 30, 8: 14 },
      interests: { 10: 7 },
      specialPurposes: {},
      features: [],
      specialFeatures: [],
      dataCategories: [3],
      storage:
        'A browser cookie would last up to 30 days from creation. The duration would not refresh. This example uses no other device storage.',
      policy:
        'This fictional provider illustrates counting content visits using a browser identifier. The retention period is shown for each use.',
      interest:
        'This fictional provider would seek to improve the usability of its service by studying how its controls are used.',
    },
    {
      id: 65002,
      name: 'Example Advertising',
      consent: { 1: 30, 7: 14 },
      interests: {},
      specialPurposes: { 1: 1 },
      features: [3],
      specialFeatures: [2],
      dataCategories: [2, 3],
      storage:
        'A cookie would last up to 30 days from creation without refresh. A device-information request could occur when the special feature is allowed.',
      policy:
        'This fictional provider illustrates measuring ad interactions and protecting the measurement service from invalid activity. Its optional uses require the choices shown here.',
      interest:
        'This fictional provider would use short-lived technical records to diagnose errors and protect the service.',
    },
  ],
}

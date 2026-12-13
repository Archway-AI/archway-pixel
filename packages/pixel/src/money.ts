// Core amounts are integer minor units (`value_minor` with a `currency`). These convert to and from the decimal amounts platforms and Shopify use.
const ZERO = new Set(["BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"]);
const THREE = new Set(["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"]);
export const minorDigits = (currency: string): number => (ZERO.has(currency.toUpperCase()) ? 0 : THREE.has(currency.toUpperCase()) ? 3 : 2);

/** 19.99 USD -> 1999. */
export const toMinor = (decimal: number | string, currency: string): number => Math.round(Number(decimal) * 10 ** minorDigits(currency));
/** 1999 USD -> 19.99. */
export const toDecimal = (minor: number, currency: string): number => minor / 10 ** minorDigits(currency);

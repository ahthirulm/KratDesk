// code: [symbol, name, approx USD->code rate used ONLY if live rates are unreachable]
export const CURRENCIES = {
  USD: ['$', 'US Dollar', 1], EUR: ['€', 'Euro', 0.92], GBP: ['£', 'British Pound', 0.78],
  LKR: ['Rs', 'Sri Lankan Rupee', 300], INR: ['₹', 'Indian Rupee', 84], PKR: ['Rs', 'Pakistani Rupee', 280],
  BDT: ['৳', 'Bangladeshi Taka', 120], NPR: ['Rs', 'Nepalese Rupee', 134], AED: ['د.إ', 'UAE Dirham', 3.67],
  SAR: ['﷼', 'Saudi Riyal', 3.75], QAR: ['QR', 'Qatari Riyal', 3.64], KWD: ['KD', 'Kuwaiti Dinar', 0.31],
  OMR: ['OMR', 'Omani Rial', 0.385], BHD: ['BD', 'Bahraini Dinar', 0.376], MVR: ['Rf', 'Maldivian Rufiyaa', 15.4],
  SGD: ['S$', 'Singapore Dollar', 1.34], MYR: ['RM', 'Malaysian Ringgit', 4.4], THB: ['฿', 'Thai Baht', 35],
  IDR: ['Rp', 'Indonesian Rupiah', 15800], PHP: ['₱', 'Philippine Peso', 57], VND: ['₫', 'Vietnamese Dong', 25000],
  JPY: ['¥', 'Japanese Yen', 150], CNY: ['CN¥', 'Chinese Yuan', 7.2], KRW: ['₩', 'South Korean Won', 1350],
  HKD: ['HK$', 'Hong Kong Dollar', 7.8], AUD: ['A$', 'Australian Dollar', 1.52], NZD: ['NZ$', 'New Zealand Dollar', 1.65],
  CAD: ['C$', 'Canadian Dollar', 1.36], CHF: ['CHF', 'Swiss Franc', 0.88], SEK: ['kr', 'Swedish Krona', 10.5],
  NOK: ['kr', 'Norwegian Krone', 10.7], DKK: ['kr', 'Danish Krone', 6.9], TRY: ['₺', 'Turkish Lira', 34],
  ZAR: ['R', 'South African Rand', 18], EGP: ['E£', 'Egyptian Pound', 49], NGN: ['₦', 'Nigerian Naira', 1550],
  KES: ['KSh', 'Kenyan Shilling', 129], BRL: ['R$', 'Brazilian Real', 5.5], MXN: ['MX$', 'Mexican Peso', 18],
  RUB: ['₽', 'Russian Ruble', 92], PLN: ['zł', 'Polish Zloty', 4], ILS: ['₪', 'Israeli Shekel', 3.7],
};
export const isCurrency = (c) => typeof c === 'string' && Object.hasOwn(CURRENCIES, c);
export const fallbackRates = () => Object.fromEntries(Object.entries(CURRENCIES).map(([k, v]) => [k, v[2]]));

/** minor units (x100) -> number */
export const fromMinor = (m) => m / 100;
export const toMinor = (n) => Math.round(Number(n) * 100);

/** convert minor amount between currencies using USD-based rates (code per 1 USD). */
export function convertMinor(minor, from, to, rates) {
  if (from === to) return minor;
  const rf = rates[from], rt = rates[to];
  if (!rf || !rt) return minor;
  return Math.round((minor / rf) * rt);
}
export const toUsdMinor = (minor, cur, rates) => convertMinor(minor, cur, 'USD', rates);

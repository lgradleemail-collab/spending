// Pure helpers shared by the sync job and the tests. Nothing here touches the
// network or prints data.
import crypto from 'node:crypto';

export function parseKey(b64) {
  const key = Buffer.from(String(b64 || '').trim(), 'base64');
  if (key.length !== 32) {
    throw new Error('DATA_KEY must be 32 random bytes encoded as base64.');
  }
  return key;
}

// AES-256-GCM. Output is {v, iv, ct}: ct is ciphertext followed by the 16-byte
// tag, which is the layout the browser's WebCrypto expects.
export function encrypt(payload, keyB64) {
  const key = parseKey(keyB64);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    iv: iv.toString('base64'),
    ct: Buffer.concat([body, tag]).toString('base64'),
  };
}

export function decrypt(blob, keyB64) {
  const key = parseKey(keyB64);
  const all = Buffer.from(blob.ct, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(blob.iv, 'base64'));
  decipher.setAuthTag(all.subarray(all.length - 16));
  const out = Buffer.concat([decipher.update(all.subarray(0, all.length - 16)), decipher.final()]);
  return JSON.parse(out.toString('utf8'));
}

function categoryOf(tx) {
  const pfc = tx.personal_finance_category;
  if (pfc?.detailed) return pfc.detailed.replaceAll('_', ' ');
  if (Array.isArray(tx.category) && tx.category.length) return tx.category.join(' > ');
  return 'Uncategorized';
}

const STATES = new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '));

// State of an in-person purchase, or '' for anything else. Online and "other"
// charges are left out on purpose: their location is the merchant's office, not a place you were.
export function inPersonState(tx) {
  if (tx.payment_channel !== 'in store') return '';
  const region = String(tx.location?.region || '').trim().toUpperCase();
  return STATES.has(region) ? region : '';
}

// Same rules as the Mac script: merchant overrides first, then the
// amount-based relabeling.
export function normalize(tx, account, config = {}) {
  const merchant = tx.merchant_name || tx.name || 'Unknown';
  const haystack = `${tx.name || ''} ${merchant}`.toUpperCase();
  let category = null;
  for (const [key, cat] of Object.entries(config.overrides || {})) {
    if (haystack.includes(key.toUpperCase())) { category = cat; break; }
  }
  category = category || categoryOf(tx);
  const rule = (config.heuristics || {})[category];
  if (rule && tx.amount > 0 && tx.amount < rule.minAmount) category = rule.relabelBelowTo;
  return [tx.date, merchant, Math.round(tx.amount * 100) / 100, category, account, inPersonState(tx)];
}

export function buildPayload(rows, generatedAt = new Date().toISOString()) {
  const sorted = [...rows].sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));
  return { generatedAt, cols: ['date', 'merchant', 'amount', 'category', 'account', 'state'], rows: sorted };
}

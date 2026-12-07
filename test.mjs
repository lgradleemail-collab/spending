// Runs with synthetic data only. Checks the encrypt/decrypt round trip (including with the
// browser's WebCrypto, which the phone app uses) and the category rules.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { encrypt, decrypt, normalize, buildPayload } from './lib.mjs';

const key = crypto.randomBytes(32).toString('base64');
const config = {
  overrides: { 'TEST GAS CO': 'Gas' },
  heuristics: { Gas: { minAmount: 10, relabelBelowTo: 'Snacks & Drinks' } },
};

const rows = [
  normalize({ date: '2026-11-02', merchant_name: 'Grocer', name: 'GROCER 12', amount: 49.2, personal_finance_category: { detailed: 'FOOD_AND_DRINK_GROCERIES' } }, 'Card A', config),
  normalize({ date: '2026-11-03', name: 'TEST GAS CO #5', amount: 42.1 }, 'Card A', config),
  normalize({ date: '2026-11-04', name: 'TEST GAS CO #5', amount: 4.5 }, 'Card A', config),
  normalize({ date: '2026-11-05', name: 'Refund', amount: -12, personal_finance_category: { detailed: 'GENERAL_MERCHANDISE_OTHER' } }, 'Card B', config),
];
assert.equal(rows[0][3], 'FOOD AND DRINK GROCERIES');
assert.equal(rows[1][3], 'Gas');
assert.equal(rows[2][3], 'Snacks & Drinks');
assert.equal(rows[3][2], -12);

// In-person state rule: only "in store" charges with a valid US state count.
assert.equal(normalize({ date: '2026-11-06', name: 'A', amount: 5, payment_channel: 'in store', location: { region: 'tn' } }, 'Card A', config)[5], 'TN');
assert.equal(normalize({ date: '2026-11-06', name: 'B', amount: 5, payment_channel: 'online', location: { region: 'TN' } }, 'Card A', config)[5], '');
assert.equal(normalize({ date: '2026-11-06', name: 'C', amount: 5, payment_channel: 'in store', location: { region: null } }, 'Card A', config)[5], '');
assert.equal(normalize({ date: '2026-11-06', name: 'D', amount: 5, payment_channel: 'in store', location: { region: 'ON' } }, 'Card A', config)[5], '');
assert.equal(rows[0][5], '');

const payload = buildPayload(rows, '2026-12-01T00:00:00Z');
assert.equal(payload.rows[0][0], '2026-11-05'); // newest first

const blob = encrypt(payload, key);
assert.deepEqual(decrypt(blob, key), payload);
assert.throws(() => decrypt(blob, crypto.randomBytes(32).toString('base64')));
assert.throws(() => encrypt(payload, 'short'));

// Same decryption the browser does.
const raw = Buffer.from(key, 'base64');
const k = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
const buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(blob.iv, 'base64') }, k, Buffer.from(blob.ct, 'base64'));
assert.deepEqual(JSON.parse(new TextDecoder().decode(buf)), payload);

console.log('all tests passed');

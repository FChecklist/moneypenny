// Project: MONEYPENNY | Version: 0.5.9 | Change ID: CHG-MNP-20261228-PAYEE | Date: 2026-12-28 | Purpose: the payee and the payment gateway are named in one place.
// Every payment goes to one payee through one gateway (owner rule). Code that needs either name takes it from here, so a change is one
// edit and no receipt wording has to be hunted for. A receipt freezes these names when it is issued, so a later change never rewrites
// an old receipt. Changing the gateway itself also needs a rail adapter (src/rail.js shape).
export const PAYEE = Object.freeze({ name: 'IT Services by Rajat Agarwal', gateway: 'Razorpay' });

// History, not a setting: every receipt issued before the names were frozen on it was paid to these. Never change this with PAYEE.
const BEFORE_FROZEN = Object.freeze({ name: 'IT Services by Rajat Agarwal', gateway: 'Razorpay' });

/** The names frozen on a receipt; the fixed earlier names when it has none. */
export const payeeOf = (v) => ({ name: v?.payee?.name || BEFORE_FROZEN.name, gateway: v?.payee?.gateway || BEFORE_FROZEN.gateway });

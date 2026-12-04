'use strict';
// PBI RF-07 — Completed sales history · Sprint 6 ticket "RF-07 QC: test cases + run (store scope,
// price/promotion snapshot, print again)". Story and acceptance criteria per the BRS as-built of
// 2026-12-03 (US-07.2): a receipt is printed again unchanged — no "Reprint" mark, no audit entry (BR-09).
const { check, show } = require('../lib/harness');
const {
  need, FRESH_DATA, signedIn, accounts, API_CLIENT, PROMO_ON, READY, history, historyIds,
  RF07, PROMO, createPromo, endEarly, sellWithCode,
} = require('./common');

const NO_REPRINT = 'Reprint API assumed at POST /api/sales/<receipt id>/reprint (constant RF07 in catalog/common.js).';
const RETIRED_REPRINT = 'BRS as-built 2026-12-03, US-07.2 AC2 / BR-09: printing again is not marked "Reprint" and not audited; no reprint API.';

/** The stored receipt as Sales history returns it (found by receipt number). */
async function receiptByNo(ctx, user, receiptNo, query = '') {
  const r = await history(ctx, user, `receiptNo=${encodeURIComponent(receiptNo)}&from=2000-01-01${query}`);
  return { r, rows: (r.body && r.body.transactions) || [] };
}
const strip = ({ itemCount, ...s }) => s; // history adds itemCount to the stored receipt
const lineOf = (s, productId) => (s.items || []).find((l) => l.productId === productId) || {};
const reprintEntries = async (ctx) => (await ctx.audit()).filter((a) => /REPRINT/i.test(a.action || ''));

const TWO_LINES = 'cashier1 sold 2 Classic T-Shirts and 1 pair of Running Sneakers under "Autumn 10% Off", paid Cash with 100 tendered (receipt total 86).';
const UPTOWN_SALE = 'A completed sale at Uptown Store: cashier2, an Uptown cashier created by admin1, sold 1 pair of Denim Jeans (Cash); its receipt number is noted.';
const DOWNTOWN_SALE = 'A completed sale at Downtown Store: cashier1 sold 1 Baseball Cap (Card); its receipt number is noted.';

async function uptownSale(ctx) {
  await ctx.createUser('cashier2', 'CASHIER', 'STORE_002');
  return (await ctx.checkout([['P002', 1]], { paymentMethod: 'CASH' }, 'cashier2')).body.receipt;
}
const downtownSale = async (ctx) => (await ctx.checkout([['P005', 1]], { paymentMethod: 'CARD' })).body.receipt;

module.exports = [{
  pbi: 'RF-07', sprint: 'S6', backlog: 'RF-07 QC', id: 'US-07.2', name: 'View transaction details and print again',
  story: 'As a Cashier, I want to open a completed sale and see its details so that I can give accurate information and print the receipt again.',
  acs: [
    { id: 'AC1', text: 'Opening a receipt shows the same view as at checkout (US-06.5 AC1), built from the values stored at the time of sale; Cashier / Store Manager open receipts of their own store, HO Manager of every store.', rules: 'BR-05, BR-17, BR-02' },
    { id: 'AC2', text: 'Print Receipt prints the receipt again; the copy is not marked "Reprint" and no audit entry is written.', rules: 'BR-09' },
    { id: 'AC3', text: 'A completed sale is read-only: no API changes or deletes it.', rules: 'BR-08' },
  ],
  cases: [
    // ------------------------------------------------------------------ AC1
    {
      id: 'TC-07.2-01', ac: 'AC1', type: 'Functional', name: 'Receipt details show every transaction field',
      description: 'A cash sale with two lines under the active promotion, opened again from sales history.',
      pre: need(FRESH_DATA, signedIn('cashier1', 'Checkout'), PROMO_ON), preExpect: READY,
      steps: [
        ['Sell 2 Classic T-Shirts and 1 pair of Running Sneakers with promotion "Autumn 10% Off"; choose Cash, enter amount tendered 100 and complete.', 'Sale completes: subtotal 95, discount 9, total 86, change 14.'],
        ['Open Recent sales / Sales history and open that receipt.', 'Receipt number <StoreCode>-<yyyyMMdd>-<6 digits>, date and time, Downtown Store, cashier1, Cash, tendered 100, change 14; T-Shirt 2 × 15, discount 3, line total 27; Sneakers 1 × 65, discount 6, line total 59; subtotal 95, discount 9, total 86; promotion SAVE10, 10 %.'],
      ],
      auto: async (ctx) => {
        ctx.at(1);
        const r = await sellWithCode(ctx, [['P001', 2], ['P003', 1]], 'SAVE10', { paymentMethod: 'CASH', amountTendered: 100 });
        check(r.status === 201 && r.body.receipt.total === 86, show(r));
        ctx.at(2, `receipt ${r.body.receipt.receiptNo}, total 86`);
        const { rows } = await receiptByNo(ctx, 'cashier1', r.body.receipt.receiptNo);
        check(rows.length === 1, `history returned ${rows.length} receipts for ${r.body.receipt.receiptNo}`);
        const s = rows[0]; const t = lineOf(s, 'P001'); const k = lineOf(s, 'P003');
        const want = {
          'receipt number': /^[A-Z0-9_]+-\d{8}-\d{6}$/.test(s.receiptNo || ''), 'date/time': !Number.isNaN(Date.parse(s.createdAt)),
          store: s.storeId === 'STORE_001', cashier: !!(s.cashierName || s.cashierId), 'payment method': s.paymentMethod === 'CASH',
          tendered: s.amountTendered === 100, change: s.change === 14,
          'T-Shirt line': t.quantity === 2 && t.unitPrice === 15 && t.lineDiscount === 3 && t.lineTotal === 27,
          'Sneakers line': k.quantity === 1 && k.unitPrice === 65 && k.lineDiscount === 6 && k.lineTotal === 59,
          totals: s.subtotal === 95 && s.discount === 9 && s.total === 86,
          promotion: s.promotionCode === 'SAVE10' && s.promotionPercent === 10,
        };
        const miss = Object.keys(want).filter((key) => !want[key]);
        check(miss.length === 0, `receipt detail wrong or missing: ${miss.join(', ')}`);
        ctx.saw(`${s.receiptNo}: all fields present`);
      },
    },
    {
      id: 'TC-07.2-02', ac: 'AC1', type: 'Functional', name: 'Receipt opened later is identical to the receipt at checkout',
      description: 'The same receipt opened by the cashier, the Store Manager and the HO Manager shows the values printed at checkout.',
      pre: need(FRESH_DATA, accounts('cashier1', 'manager1', 'ho1'), PROMO_ON), preExpect: READY,
      steps: [
        ['As cashier1 sell 1 pair of Running Sneakers with promotion "Autumn 10% Off" (Card) and note every value on the receipt.', 'Receipt shows total 59 (65 − 6).'],
        ['As manager1 open Sales history and open that receipt.', 'Every value equals the noted receipt.'],
        ['As ho1 open Sales history (store Downtown) and open that receipt.', 'Every value equals the noted receipt.'],
      ],
      auto: async (ctx) => {
        ctx.at(1);
        const r = await sellWithCode(ctx, [['P003', 1]], 'SAVE10', { paymentMethod: 'CARD' });
        check(r.status === 201 && r.body.receipt.total === 59, show(r));
        const printed = JSON.stringify(r.body.receipt);
        const same = async (u, query) => {
          const { rows } = await receiptByNo(ctx, u, r.body.receipt.receiptNo, query);
          check(rows.length === 1, `${u}: ${rows.length} receipts found`);
          check(JSON.stringify(strip(rows[0])) === printed, `${u}: receipt differs from the one printed at checkout`);
        };
        ctx.at(2, 'total 59'); await same('manager1', '');
        ctx.at(3, 'identical'); await same('ho1', '&storeId=STORE_001');
        ctx.saw('identical');
      },
    },
    {
      id: 'TC-07.2-03', ac: 'AC1', type: 'Integrity', name: 'A price change does not change past receipts',
      description: 'The unit price on a receipt is the price at the time of sale (BR-05).',
      pre: need(FRESH_DATA, accounts('cashier1', 'ho1'), 'No promotion code is entered at checkout.'), preExpect: READY,
      steps: [
        ['As cashier1 sell 1 pair of Denim Jeans (price 45, Card).', 'Receipt total 45.'],
        ['As ho1 open Products and change the price of Denim Jeans to 50.', 'Price 50 is saved.'],
        ['Open the earlier receipt in Sales history.', 'Unit price 45, line total 45, total 45 — unchanged.'],
        ['As cashier1 sell 1 pair of Denim Jeans again.', 'New receipt: unit price 50, total 50.'],
      ],
      auto: async (ctx) => {
        ctx.at(1);
        const a = (await ctx.checkout([['P002', 1]], { paymentMethod: 'CARD' })).body.receipt;
        check(a.total === 45, `total ${a.total}`);
        ctx.at(2, 'total 45');
        const p = await ctx.as('ho1').put('/api/products/P002', { price: 50 });
        check(p.status === 200 && p.body.price === 50, show(p));
        ctx.at(3, 'price 50 saved');
        const s = (await receiptByNo(ctx, 'cashier1', a.receiptNo)).rows[0] || {};
        const l = lineOf(s, 'P002');
        check(l.unitPrice === 45 && l.lineTotal === 45 && s.total === 45, `receipt now shows unit price ${l.unitPrice}, total ${s.total}`);
        ctx.at(4, 'unchanged');
        const b = (await ctx.checkout([['P002', 1]], { paymentMethod: 'CARD' })).body.receipt;
        check(b && lineOf(b, 'P002').unitPrice === 50 && b.total === 50, `new receipt total ${b && b.total}`);
        ctx.saw('new receipt total 50');
      },
    },
    {
      id: 'TC-07.2-04', ac: 'AC1', type: 'Integrity', name: 'Ending or replacing the promotion does not change past receipts',
      description: 'The receipt keeps the promotion code, percentage and line discounts it was sold with (BR-17).',
      pre: need(FRESH_DATA, accounts('cashier1', 'ho1'), PROMO_ON), preExpect: READY,
      steps: [
        ['As cashier1 sell 1 pair of Running Sneakers with promotion "Autumn 10% Off" (Card).', 'Receipt: SAVE10, 10 %, line discount 6, total 59.'],
        ['As ho1 end "Autumn 10% Off" early, then create promotion "QC Winter 20%" (20 %) starting now.', '"Autumn 10% Off" is Inactive; the new promotion is Active.'],
        ['Open the earlier receipt in Sales history.', 'Still SAVE10, 10 %, line discount 6, total 59.'],
      ],
      auto: async (ctx) => {
        ctx.at(1);
        const a = (await sellWithCode(ctx, [['P003', 1]], 'SAVE10', { paymentMethod: 'CARD' })).body.receipt;
        check(a && a.total === 59, `total ${a && a.total}`);
        ctx.at(2, 'SAVE10, total 59');
        const e = await endEarly(ctx, PROMO.seed.id); check(e.status === 200, `end early: ${show(e)}`);
        const c = await createPromo(ctx, { name: 'QC Winter 20%', code: 'WINTER20', percent: 20, startAt: new Date(Date.now() - 60000).toISOString() });
        check(c.status === 201, `new promotion: ${show(c)}`);
        ctx.at(3, 'ended; QC Winter 20% created');
        const s = (await receiptByNo(ctx, 'cashier1', a.receiptNo)).rows[0] || {};
        const l = lineOf(s, 'P003');
        check(s.promotionCode === 'SAVE10' && s.promotionPercent === 10 && l.lineDiscount === 6 && s.total === 59,
          `receipt now shows ${s.promotionCode} ${s.promotionPercent} %, line discount ${l.lineDiscount}, total ${s.total}`);
        ctx.saw('unchanged');
      },
    },
    {
      id: 'TC-07.2-05', ac: 'AC1', type: 'Integrity', name: 'Product rename, price change and restart leave the receipt unchanged',
      description: 'The product name and price are copied onto the receipt line and survive a restart.',
      pre: need(FRESH_DATA, accounts('cashier1', 'ho1'), 'No promotion code is entered at checkout.'), preExpect: READY,
      steps: [
        ['As cashier1 sell 1 pair of Denim Jeans (Card) and note the receipt.', 'Receipt line "Denim Jeans", unit price 45.'],
        ['As ho1 rename Denim Jeans to "Denim Jeans Slim" and set its price to 55.', 'Saved.'],
        ['Restart the application, then open the earlier receipt in Sales history.', 'Line still "Denim Jeans", unit price 45, total 45; the receipt equals the noted one.'],
      ],
      auto: async (ctx) => {
        ctx.at(1);
        const a = (await ctx.checkout([['P002', 1]], { paymentMethod: 'CARD' })).body.receipt;
        check(a && a.total === 45, `total ${a && a.total}`);
        ctx.at(2, 'Denim Jeans 45');
        const p = await ctx.as('ho1').put('/api/products/P002', { name: 'Denim Jeans Slim', price: 55 });
        check(p.status === 200, show(p));
        ctx.at(3, 'saved');
        await ctx.restart(); ctx.tokens = {};
        const s = (await receiptByNo(ctx, 'cashier1', a.receiptNo)).rows[0];
        check(s, 'receipt not found after restart');
        const l = lineOf(s, 'P002');
        check(l.name === 'Denim Jeans' && l.unitPrice === 45 && s.total === 45, `line "${l.name}" ${l.unitPrice}, total ${s.total}`);
        check(JSON.stringify(strip(s)) === JSON.stringify(a), 'receipt differs from the one printed at checkout');
        ctx.saw('unchanged');
      },
    },
    {
      id: 'TC-07.2-06', ac: 'AC1', type: 'Security', name: 'Cashier and Store Manager cannot open another store\'s receipt by its number',
      description: 'Searching an Uptown receipt number from Downtown returns nothing; naming the store is refused and audited.',
      pre: need(FRESH_DATA, accounts('cashier1', 'manager1', 'ho1'), UPTOWN_SALE, API_CLIENT), preExpect: READY,
      steps: [
        ['As cashier1 enter the Uptown receipt number in the Sales history receipt-number filter.', 'No receipt is found.'],
        ['As manager1 do the same.', 'No receipt is found.'],
        ['As manager1 send GET /api/sales/history?storeId=STORE_002&receiptNo=<Uptown receipt number>.', 'HTTP 403 with no receipt data.'],
        ['As ho1 open the Audit Log.', 'An entry with result DENIED for manager1 asking for Uptown.'],
      ],
      auto: async (ctx) => {
        const u = await uptownSale(ctx);
        const none = async (user) => {
          const { rows } = await receiptByNo(ctx, user, u.receiptNo);
          check(rows.length === 0, `${user} sees Uptown receipt ${u.receiptNo}`);
        };
        ctx.at(1); await none('cashier1');
        ctx.at(2, 'nothing found'); await none('manager1');
        ctx.at(3, 'nothing found');
        const { r } = await receiptByNo(ctx, 'manager1', u.receiptNo, '&storeId=STORE_002');
        check(!historyIds(r).includes(u.id), 'Uptown receipt leaked');
        check(r.status === 403, `HTTP ${r.status}`);
        ctx.at(4, '403');
        const d = (await ctx.audit()).filter((a) => a.result === 'DENIED' && a.role === 'STORE_MANAGER' && JSON.stringify(a).includes('STORE_002'));
        check(d.length > 0, 'no DENIED audit entry for manager1 asking for Uptown');
        ctx.saw('DENIED entry recorded');
      },
    },
    {
      id: 'TC-07.2-07', ac: 'AC1', type: 'Functional', name: 'HO Manager opens receipts of every store by number',
      description: 'HO is chain-wide: a receipt number finds the receipt whichever store issued it.',
      pre: need(FRESH_DATA, accounts('ho1'), DOWNTOWN_SALE, UPTOWN_SALE), preExpect: READY,
      steps: [
        ['As ho1 open Sales history (All stores) and filter by the Downtown receipt number.', 'Exactly that Downtown receipt, with its details.'],
        ['Filter by the Uptown receipt number.', 'Exactly that Uptown receipt, with its details.'],
      ],
      auto: async (ctx) => {
        const d = await downtownSale(ctx); const u = await uptownSale(ctx);
        ctx.at(1);
        const a = (await receiptByNo(ctx, 'ho1', d.receiptNo)).rows;
        check(a.length === 1 && a[0].id === d.id && a[0].total === d.total, `${a.length} receipts for ${d.receiptNo}`);
        ctx.at(2, d.receiptNo);
        const b = (await receiptByNo(ctx, 'ho1', u.receiptNo)).rows;
        check(b.length === 1 && b[0].id === u.id && b[0].total === u.total, `${b.length} receipts for ${u.receiptNo}`);
        ctx.saw(u.receiptNo);
      },
    },
    {
      id: 'TC-07.2-08', ac: 'AC1', retired: RETIRED_REPRINT, type: 'Security', name: 'Reprint outside the user\'s scope is refused and audited',
      description: 'Another store\'s receipt cannot be reprinted, and roles without sales access cannot reprint at all.', notes: NO_REPRINT,
      pre: need(FRESH_DATA, accounts('cashier1', 'inventory1', 'admin1', 'ho1'), DOWNTOWN_SALE, UPTOWN_SALE, API_CLIENT), preExpect: READY,
      steps: [
        ['As cashier1 send POST /api/sales/<Uptown receipt id>/reprint.', 'HTTP 403; no receipt data.'],
        ['As inventory1 and as admin1 send POST /api/sales/<Downtown receipt id>/reprint.', 'HTTP 403 for both.'],
        ['As ho1 open the Audit Log.', 'A DENIED entry for cashier1 reprinting the Uptown receipt; no reprint entry with result SUCCESS.'],
      ],
      auto: async (ctx) => {
        const d = await downtownSale(ctx); const u = await uptownSale(ctx);
        ctx.at(1);
        const a = await ctx.as('cashier1').post(RF07.reprint(u.id));
        check(a.status === 403, show(a));
        ctx.at(2, '403');
        const st = [(await ctx.as('inventory1').post(RF07.reprint(d.id))).status, (await ctx.as('admin1').post(RF07.reprint(d.id))).status];
        check(st.every((s) => s === 403), st.join(', '));
        ctx.at(3, '403, 403');
        const log = await ctx.audit();
        const denied = log.filter((x) => x.result === 'DENIED' && JSON.stringify(x).includes(u.id));
        const done = log.filter((x) => /REPRINT/i.test(x.action || '') && x.result !== 'DENIED');
        check(denied.length > 0 && done.length === 0, `${denied.length} DENIED entries for the Uptown receipt, ${done.length} successful reprints`);
        ctx.saw('DENIED recorded');
      },
    },
    {
      id: 'TC-07.2-09', ac: 'AC2', retired: RETIRED_REPRINT, type: 'Functional', name: 'Reprint is marked "Reprint" and leaves the stored receipt unchanged',
      description: 'The reprint copies the original receipt and adds the Reprint mark and time.', notes: NO_REPRINT,
      pre: need(FRESH_DATA, signedIn('cashier1', 'Checkout'), DOWNTOWN_SALE), preExpect: READY,
      steps: [
        ['Open the receipt from Recent sales / Sales history and click Reprint.', 'The receipt is marked "Reprint" with the reprint date and time; receipt number, lines and totals equal the original.'],
        ['Close it and open the same receipt again from Sales history.', 'The stored receipt is unchanged (same lines and totals).'],
      ],
      auto: async (ctx) => {
        const d = await downtownSale(ctx);
        ctx.at(1);
        const r = await ctx.as('cashier1').post(RF07.reprint(d.id));
        check([200, 201].includes(r.status), `no reprint action — ${show(r)}`);
        const body = r.body || {}; const copy = body.receipt || body;
        const marked = body.reprint === true || copy.reprint === true || /REPRINT/i.test(String(body.label || copy.label || body.mark || ''));
        const when = body.reprintedAt || copy.reprintedAt;
        check(marked && !Number.isNaN(Date.parse(when)), `reprint not marked (reprint flag / reprintedAt missing): ${show(r)}`);
        check(copy.receiptNo === d.receiptNo && copy.total === d.total && JSON.stringify(copy.items) === JSON.stringify(d.items), 'reprint content differs from the original');
        ctx.at(2, `marked Reprint at ${when}`);
        const s = (await receiptByNo(ctx, 'cashier1', d.receiptNo)).rows[0] || {};
        check(s.total === d.total && JSON.stringify(s.items) === JSON.stringify(d.items), 'stored receipt changed');
        ctx.saw('unchanged');
      },
    },
    {
      id: 'TC-07.2-10', ac: 'AC2', retired: RETIRED_REPRINT, type: 'Functional', name: 'Every reprint writes an audit entry',
      description: 'Each reprint is recorded with user, store, receipt and time; the Store Manager sees them in the own-store log.', notes: NO_REPRINT,
      pre: need(FRESH_DATA, accounts('cashier1', 'manager1', 'ho1'), DOWNTOWN_SALE), preExpect: READY,
      steps: [
        ['As cashier1 reprint the receipt twice; as manager1 reprint it once.', 'Three reprints, each marked "Reprint".'],
        ['As ho1 open the Audit Log and filter by the reprint action.', 'Three entries: user (cashier1 ×2, manager1 ×1), store Downtown, the receipt, time, result SUCCESS.'],
        ['As manager1 open the Audit Log.', 'The three reprint entries are listed (own store).'],
      ],
      auto: async (ctx) => {
        const d = await downtownSale(ctx);
        ctx.at(1);
        const st = [];
        for (const u of ['cashier1', 'cashier1', 'manager1']) st.push((await ctx.as(u).post(RF07.reprint(d.id))).status);
        check(st.every((s) => [200, 201].includes(s)), `reprint calls answered ${st.join(', ')} (no reprint action)`);
        ctx.at(2, '3 reprints');
        const e = await reprintEntries(ctx);
        const ok = e.filter((x) => JSON.stringify(x).includes(d.id) || JSON.stringify(x).includes(d.receiptNo));
        const roles = ok.map((x) => x.role).sort().join(',');
        check(ok.length === 3 && roles === 'CASHIER,CASHIER,STORE_MANAGER' && ok.every((x) => x.storeId === 'STORE_001' && x.userId && x.createdAt && x.result === 'SUCCESS'),
          `${ok.length} reprint audit entries (${roles || 'none'})`);
        ctx.at(3, '3 entries');
        const m = await ctx.as('manager1').get('/api/audit-logs');
        const mine = (Array.isArray(m.body) ? m.body : []).filter((x) => /REPRINT/i.test(x.action || ''));
        check(mine.length === 3, `manager1 sees ${mine.length} reprint entries`);
        ctx.saw('3 entries');
      },
    },
    {
      id: 'TC-07.2-11', ac: 'AC2', retired: RETIRED_REPRINT, type: 'UI', name: 'Only reprinted receipts carry the Reprint mark',
      description: 'Manual UI check of the printed receipt.',
      pre: need(FRESH_DATA, signedIn('cashier1', 'Checkout')), preExpect: READY,
      steps: [
        ['Sell 1 Baseball Cap (Card) and click Print Receipt on the receipt shown after checkout.', 'The print preview has no "Reprint" mark.'],
        ['Open the same receipt from Recent sales / Sales history and print it again.', 'The print preview is marked "REPRINT" with the reprint date and time.'],
      ],
    },
    // ------------------------------------------------------------------ AC2
    {
      id: 'TC-07.2-12', ac: 'AC2', type: 'Functional', name: 'Print again shows the stored receipt unchanged, without a Reprint mark or audit entry',
      description: 'Printing a completed receipt again reproduces it as stored (BR-09).',
      pre: need(FRESH_DATA, signedIn('cashier1', 'Checkout'), DOWNTOWN_SALE), preExpect: READY,
      steps: [
        ['Open the receipt from Recent sales and click Print Receipt.', 'The print preview shows the same receipt number, lines and totals as at checkout; there is no "Reprint" mark.'],
        ['Open the same receipt again.', 'The stored receipt is unchanged (same lines and totals).'],
        ['As ho1 open the Audit Log and search for the receipt.', 'Only the CHECKOUT_SALE entry of that receipt; no entry for printing it again.'],
      ],
      auto: async (ctx) => {
        const d = await downtownSale(ctx);
        ctx.at(1); ctx.manual('print preview equals the receipt, no "Reprint" mark');
        const { rows } = await receiptByNo(ctx, 'cashier1', d.receiptNo);
        check(rows.length === 1 && JSON.stringify(strip(rows[0])) === JSON.stringify(d), 'receipt opened again differs from the one at checkout');
        ctx.at(2);
        const again = (await receiptByNo(ctx, 'cashier1', d.receiptNo)).rows[0] || {};
        check(again.total === d.total && JSON.stringify(again.items) === JSON.stringify(d.items), 'stored receipt changed');
        ctx.saw('unchanged');
        ctx.at(3);
        const entries = (await ctx.audit()).filter((x) => JSON.stringify(x).includes(d.id));
        check(entries.length === 1 && entries[0].action === 'CHECKOUT_SALE', `audit entries for the receipt: ${entries.map((x) => x.action).join(', ')}`);
        ctx.saw('CHECKOUT_SALE only');
      },
    },
    // ------------------------------------------------------------------ AC3
    {
      id: 'TC-07.2-13', ac: 'AC3', type: 'Security', name: 'A Cashier cannot change, cancel or delete a completed sale',
      description: 'No API modifies or deletes a completed sale (BR-08); TC-07.1-14 covers Store Manager and HO Manager.',
      pre: need(FRESH_DATA, accounts('cashier1'), DOWNTOWN_SALE, API_CLIENT), preExpect: READY,
      steps: [
        ['As cashier1 send PUT, PATCH and DELETE /api/sales/<receipt id>, and POST /api/sales/<id>/cancel, /refund, /return.', 'Every call is refused (403, 404 or 405).'],
        ['Open the receipt again.', 'Receipt unchanged (same lines and total).'],
      ],
      auto: async (ctx) => {
        const d = await downtownSale(ctx);
        ctx.at(1);
        const c = ctx.as('cashier1');
        const st = [(await c.put(`/api/sales/${d.id}`, { total: 0 })).status, (await c.patch(`/api/sales/${d.id}`, { total: 0 })).status, (await c.del(`/api/sales/${d.id}`)).status,
          (await c.post(`/api/sales/${d.id}/cancel`)).status, (await c.post(`/api/sales/${d.id}/refund`)).status, (await c.post(`/api/sales/${d.id}/return`)).status];
        check(st.every((x) => [403, 404, 405].includes(x)), st.join(', '));
        ctx.at(2, `all refused (${[...new Set(st)].join('/')})`);
        const still = (await receiptByNo(ctx, 'cashier1', d.receiptNo)).rows[0] || {};
        check(still.total === d.total && JSON.stringify(still.items) === JSON.stringify(d.items), 'receipt changed');
        ctx.saw('unchanged');
      },
    },
  ],
}];

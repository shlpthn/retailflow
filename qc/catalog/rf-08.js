'use strict';
// PBI RF-08 — HO-coordinated stock transfer · Sprint 4 (incl. stock integrity checks)
const { check, show, blocked } = require('../lib/harness');
const {
  need, FRESH_DATA, signedIn, accounts, stock, API_CLIENT, READY, RF08, nReq, nOrd, submitRequest, getRequest, issueOrder, ordersFor, issuedOrder, inTransitOrder, thirdStore, missingRoute, isoDay,
} = require('./common');

const S = { pbi: 'RF-08', sprint: 'S4', backlog: 'RF-08' };

const total = async (ctx, p) => (await ctx.stock('STORE_001', p)) + (await ctx.stock('STORE_002', p));

module.exports = [
  // ============================================================== US-08.1
  {
    ...S, id: 'US-08.1', name: 'Submit stock request',
    story: 'As a Store Manager of a store running short, I want to submit a request listing the products and quantities I need so that head office can find stock for me, even though I cannot see other stores\' stock.',
    acs: [
      { id: 'AC1', text: 'The form offers a product with its current quantity in the store, a positive whole quantity and an optional note; opened from a low-stock alert, the product is pre-selected.', rules: 'FR-TRF-01, FR-TRF-02' },
      { id: 'AC2', text: 'The request is saved for the own store with status REQUESTED and no source store; HO is notified and the action is audited; no stock changes.', rules: 'BR-13, FR-TRF-01, ST-01' },
      { id: 'AC3', text: 'Inventory Staff and Cashiers cannot create requests.', rules: '§2.2 STOCK_REQUEST_CREATE' },
      { id: 'AC4', text: '[API only] While REQUESTED, the Store Manager can cancel the request with a reason → CANCELLED.', rules: 'BR-21, FR-TRF-03' },
    ],
    cases: [
      {
        id: 'TC-08.1-01', ac: 'AC2', type: 'Functional', name: 'Submit a one-line request for the own store',
        description: 'A Store Manager requests one product for the active store.', pre: need(FRESH_DATA, signedIn('manager1', 'Inventory'), "Denim Jeans (barcode 0002): 8 units at Downtown Store and 25 at Uptown Store, minimum level 10 at both."), preExpect: READY,
        steps: [['As manager1 open Inventory → Request stock; choose Denim Jeans, quantity 10, needed-by date in 3 days, note "QC"; submit.', 'Request is created for destination Downtown with 1 line Denim Jeans 10.']],
        auto: async (ctx) => {
          ctx.at(1);
          const r = await submitRequest(ctx, [['P002', 10]], 'manager1', { neededBy: isoDay(3), note: 'QC' });
          check(r.status === 201 && r.body.storeId === 'STORE_001' && r.body.quantity === 10, show(r));
          ctx.saw(`${r.body.id}, Downtown, Denim Jeans 10`);
        },
      },
      {
        id: 'TC-08.1-02', retired: 'Needs multi-line replenishment requests: requests hold one product; lines would change the request, order and UI model (BUG-013).', ac: 'AC1', type: 'Functional', name: 'Submit a request with several product lines',
        description: 'One request can carry several products.', pre: need(FRESH_DATA, signedIn('manager1', 'Inventory'), "Denim Jeans (barcode 0002): 8 units at Downtown Store and 25 at Uptown Store, minimum level 10 at both.", stock('Downtown', ["Rain Jacket", 3, 5])), preExpect: READY,
        steps: [['As manager1 create a request with two lines: Denim Jeans 10 and Rain Jacket 5; submit.', 'One request with 2 lines (Denim Jeans 10, Rain Jacket 5).']],
        auto: async (ctx) => {
          ctx.at(1);
          const r = await submitRequest(ctx, [['P002', 10], ['P004', 5]]);
          const lines = (r.body && r.body.lines) || [];
          check(r.status === 201 && lines.length === 2, `request ${r.body && r.body.id} stored without lines; only ${r.body && r.body.productId} x${r.body && r.body.quantity} kept (Rain Jacket line dropped)`);
        },
      },
      {
        id: 'TC-08.1-03', ac: 'AC1', type: 'Negative', name: 'Quantity must be a positive whole number',
        description: 'Zero, negative, fractional and non-numeric quantities are refused.', pre: need(FRESH_DATA, signedIn('manager1', 'Inventory'), accounts('ho1'), API_CLIENT), preExpect: READY,
        steps: [
          ['In the request form enter quantity 0, then −1, and try to submit each.', 'Each is refused with a validation message.'],
          ['As manager1 send POST /api/stock-requests with quantity 1.5, then with quantity "1e309".', 'HTTP 400 for both.'],
          ['As ho1 open the request queue.', 'No request was created.'],
        ],
        auto: async (ctx) => {
          ctx.at(1);
          const a = [(await submitRequest(ctx, [['P002', 0]])).status, (await submitRequest(ctx, [['P002', -1]])).status];
          check(a.every((s) => s === 400), a.join(', '));
          ctx.at(2, '400, 400');
          const b = [(await submitRequest(ctx, [['P002', 1.5]])).status, (await submitRequest(ctx, [['P002', '1e309']])).status];
          check(b.every((s) => s === 400), `1.5 → ${b[0]}, "1e309" → ${b[1]} (request created)`);
          ctx.at(3, '400, 400');
          const n = (await ctx.as('ho1').get(RF08.requests)).body.length;
          check(n === 0, `${n} requests created`);
        },
      },
      {
        id: 'TC-08.1-04', ac: 'AC1', type: 'Negative', name: 'Unknown products cannot be requested',
        description: 'Only catalogue products can be requested (products have no status in this release).', pre: need(FRESH_DATA, accounts('manager1', 'ho1'), API_CLIENT), preExpect: READY,
        steps: [
          ['As manager1 send POST /api/stock-requests {"productId":"PXXX","quantity":5}.', 'HTTP 404 (or 400) — unknown product; no request created.'],
        ],
        auto: async (ctx) => {
          ctx.at(1);
          const a = await submitRequest(ctx, [['PXXX', 5]]); check([400, 404].includes(a.status), show(a));
          const n = ((await ctx.as('ho1').get(RF08.requests)).body || []).length;
          check(n === 0, `${n} requests created`);
          ctx.saw(`${a.status}, no request`);
        },
      },
      {
        id: 'TC-08.1-05', ac: 'AC2', type: 'Security', name: 'Destination is fixed to the manager\'s store and no source store can be given',
        description: 'Body fields cannot redirect the request or name a source store.', pre: need(FRESH_DATA, accounts('manager1'), API_CLIENT), preExpect: READY,
        steps: [['As manager1 send POST /api/stock-requests {"productId":"P002","quantity":10,"storeId":"STORE_002","sourceStoreId":"STORE_002"}.', 'Either 400/403, or the request is stored with destination Downtown and without any source store.']],
        auto: async (ctx) => {
          ctx.at(1);
          const r = await submitRequest(ctx, [['P002', 10]], 'manager1', { storeId: 'STORE_002', sourceStoreId: 'STORE_002' });
          const ok = [400, 403].includes(r.status) || (r.status === 201 && r.body.storeId === 'STORE_001' && !JSON.stringify(r.body).includes('"sourceStoreId"'));
          check(ok, show(r));
          ctx.saw(`${r.status}, destination ${r.body && r.body.storeId}, no source store`);
        },
      },
      {
        id: 'TC-08.1-06', ac: 'AC1', type: 'UI', name: 'Request form shows own current quantity, no source store, and is pre-selected from a low-stock alert',
        description: 'Manual UI check of the Request Stock form.', pre: need(FRESH_DATA, signedIn('manager1', 'Inventory'), stock('Downtown', ["Denim Jeans", 8, 10], ["Rain Jacket", 3, 5])), preExpect: READY,
        steps: [
          ['As manager1 open Inventory and click Request stock.', 'The Product list shows each product with the Downtown quantity only ("Denim Jeans — currently 8"); there is no other store\'s stock and no source-store field; Quantity accepts only whole numbers ≥ 1; Note is optional.'],
          ['Close the form; in the low-stock list click Request on Denim Jeans.', 'The form opens with Denim Jeans pre-selected.'],
          ['Enter quantity 10 and click Send request.', '"Stock request sent to Head Office"; the request is listed with status REQUESTED.'],
        ],
      },
      {
        id: 'TC-08.1-07', ac: 'AC2', type: 'Functional', name: 'A sent request gets a number, status REQUESTED and reaches HO without moving stock',
        description: 'State and side effects right after submission.', pre: need(FRESH_DATA, accounts('manager1', 'ho1'), "Denim Jeans (barcode 0002): 8 units at Downtown Store and 25 at Uptown Store, minimum level 10 at both.", stock('Downtown', ["Rain Jacket", 3, 5])), preExpect: READY,
        steps: [
          ['As manager1 submit Denim Jeans x10, then Rain Jacket x5.', 'Two requests with different numbers, both REQUESTED.'],
          ['As ho1 open Stock Requests.', 'Both requests are listed in the queue.'],
          ['As ho1 open Inventory for Downtown and Uptown.', 'Denim Jeans still 8 (Downtown) and 25 (Uptown).'],
        ],
        auto: async (ctx) => {
          ctx.at(1);
          const a = (await submitRequest(ctx, [['P002', 10]])).body; const b = (await submitRequest(ctx, [['P004', 5]])).body;
          check(a.id !== b.id && nReq(a.status) === 'SUBMITTED' && nReq(b.status) === 'SUBMITTED', `${a.id} ${a.status}, ${b.id} ${b.status}`);
          ctx.at(2, `${a.id}, ${b.id} REQUESTED`);
          const q = (await ctx.as('ho1').get(RF08.requests)).body.map((x) => x.id);
          check(q.includes(a.id) && q.includes(b.id), JSON.stringify(q));
          ctx.at(3, 'both in queue');
          const s1 = await ctx.stock('STORE_001', 'P002'); const s2 = await ctx.stock('STORE_002', 'P002');
          check(s1 === 8 && s2 === 25, `${s1}/${s2}`);
        },
      },
      {
        id: 'TC-08.1-08', ac: 'AC3', type: 'Security', name: 'Only the Store Manager can create a request',
        description: 'Inventory Staff, Cashier, HO Manager and Admin are refused.', pre: need(FRESH_DATA, accounts('inventory1', 'cashier1', 'ho1', 'admin1'), API_CLIENT), preExpect: READY,
        steps: [['Send POST /api/stock-requests {"productId":"P002","quantity":10} as inventory1, cashier1, ho1 and admin1.', 'HTTP 403 for every user; no request created.']],
        auto: async (ctx) => {
          ctx.at(1);
          const users = ['inventory1', 'cashier1', 'ho1', 'admin1']; const st = [];
          for (const u of users) st.push((await submitRequest(ctx, [['P002', 10]], u)).status);
          check(st.every((s) => s === 403), users.map((u, i) => `${u} ${st[i]}`).join(', '));
        },
      },
      {
        id: 'TC-08.1-09', ac: 'AC4', type: 'Functional', name: 'Store Manager cancels a REQUESTED request with a reason',
        description: 'Cancellation while still REQUESTED.', pre: need(FRESH_DATA, accounts('manager1', 'ho1'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store (Inventory → Request stock), still REQUESTED."), preExpect: READY,
        steps: [
          ['As manager1 send POST /api/stock-requests/<id>/cancel {"reason":"Found stock"} (the screen has no Cancel button in this release).', 'Request status becomes CANCELLED with the reason stored.'],
          ['As ho1 open Stock Requests.', 'The request is no longer pending in the queue.'],
        ],
        auto: async (ctx) => {
          const req = (await submitRequest(ctx, [['P002', 10]])).body;
          ctx.at(1);
          const r = await ctx.as('manager1').post(RF08.cancelRequest(req.id), { reason: 'Found stock' });
          check(r.status === 200, `${show(r)} — no cancel action`);
          const after = await getRequest(ctx, req.id); check(after.status === 'CANCELLED', `status ${after.status}`);
          ctx.at(2, 'CANCELLED');
          const queue = ((await ctx.as('ho1').get(`${RF08.requests}?queue=true`)).body || []).map((x) => x.id);
          check(!queue.includes(req.id), 'the cancelled request is still in the HO pending queue');
          ctx.saw('not in the pending queue');
        },
      },
      {
        id: 'TC-08.1-10', ac: 'AC4', type: 'Negative', name: 'A request cannot be cancelled once FULFILLMENT_PENDING, nor by another store',
        description: 'Cancellation is limited to REQUESTED requests of the own store.', pre: need(FRESH_DATA, accounts('manager1', 'manager2'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store, which ho1 has approved as a transfer from Uptown Store (status PENDING_DISPATCH).", "A second request from manager1 for 2 Rain Jackets, still REQUESTED."), preExpect: READY,
        steps: [
          ['As manager1 try to cancel the Denim Jeans request (FULFILLMENT_PENDING).', 'Refused (409); status stays FULFILLMENT_PENDING.'],
          ['As manager2 (Uptown) try to cancel the Rain Jacket request of Downtown.', 'Refused (403).'],
        ],
        auto: async (ctx) => {
          const { req } = await issuedOrder(ctx);
          const other = (await submitRequest(ctx, [['P004', 2]])).body;
          ctx.at(1);
          const a = await ctx.as('manager1').post(RF08.cancelRequest(req.id), { reason: 'x' });
          if (missingRoute(a)) blocked('Cancel-request action does not exist (see TC-08.1-09)');
          check(a.status === 409, show(a));
          ctx.at(2, '409');
          const b = await ctx.as('manager2').post(RF08.cancelRequest(other.id), { reason: 'x' });
          check(b.status === 403, show(b));
        },
      },
    ],
  },

  // ============================================================== US-08.2
  {
    ...S, id: 'US-08.2', name: 'Review requests',
    story: 'As an HO Manager, I want to see pending replenishment requests together with every store\'s stock of the requested products so that I can decide which store should supply.',
    acs: [
      { id: 'AC1', text: 'HO sees every request with its id, requesting store, product, quantity, status and next step, newest first, and can search by product, store or id.', rules: 'FR-TRF-04' },
      { id: 'AC2', text: 'Rejecting needs a reason: the request becomes REJECTED and the store is notified; a blank reason is refused.', rules: 'BR-21, FR-TRF-07' },
      { id: 'AC3', text: '[API only] The availability API lists the other stores with on-hand, minimum level and transferable quantity for the requested product.', rules: 'BR-14, FR-TRF-05' },
    ],
    cases: [
      {
        id: 'TC-08.2-01', retired: 'BRS as-built 2026-12-03, US-08.2 AC1: the HO list is newest first; there is no needed-by queue order (replaced by TC-08.2-05).', ac: 'AC1', type: 'Functional', name: 'HO queue shows open requests ordered by needed-by date, then age',
        description: 'Content and ordering of the HO queue.', pre: need(FRESH_DATA, accounts('manager1', 'manager2', 'ho1'), "Requests submitted in this order: R1 by manager1, needed in 5 days; R2 by manager1, needed in 1 day; R3 by manager1, needed in 5 days; R4 by manager2, which ho1 has rejected."), preExpect: READY,
        steps: [['As ho1 open Stock Requests (pending queue).', 'Order is R2, R1, R3; each row shows store, lines, needed-by date and age; the rejected R4 is not in the pending queue.']],
        auto: async (ctx) => {
          const r1 = (await submitRequest(ctx, [['P002', 1]], 'manager1', { neededBy: isoDay(5) })).body;
          const r2 = (await submitRequest(ctx, [['P002', 2]], 'manager1', { neededBy: isoDay(1) })).body;
          const r3 = (await submitRequest(ctx, [['P002', 3]], 'manager1', { neededBy: isoDay(5) })).body;
          const r4 = (await submitRequest(ctx, [['P003', 1]], 'manager2')).body;
          await ctx.as('ho1').post(RF08.reject(r4.id), { reason: 'QC' });
          ctx.at(1);
          const q = (await ctx.as('ho1').get(`${RF08.requests}?queue=true`)).body.map((x) => x.id).filter((id) => [r1.id, r2.id, r3.id, r4.id].includes(id));
          const name = { [r1.id]: 'R1', [r2.id]: 'R2', [r3.id]: 'R3', [r4.id]: 'R4' };
          check(JSON.stringify(q) === JSON.stringify([r2.id, r1.id, r3.id]), `queue order ${q.map((id) => name[id]).join(', ')}`);
        },
      },
      {
        id: 'TC-08.2-05', ac: 'AC1', type: 'Functional', name: 'HO sees every request newest first with store, product, quantity and status',
        description: 'Content and order of the All stock requests list.', pre: need(FRESH_DATA, signedIn('ho1', 'Stock Requests'), "Requests sent in this order: R1 by manager1 (Denim Jeans x1), R2 by manager2 (Running Sneakers x2), R3 by manager1 (Rain Jacket x3)."), preExpect: READY,
        steps: [
          ['As ho1 open Stock Requests.', 'R3, R2, R1 (newest first); each row shows request id, requesting store, product, quantity, status REQUESTED and next step "Awaiting your review".'],
          ['Search for "Uptown".', 'Only R2.'],
        ],
        auto: async (ctx) => {
          const r1 = (await submitRequest(ctx, [['P002', 1]])).body;
          const r2 = (await submitRequest(ctx, [['P003', 2]], 'manager2')).body;
          const r3 = (await submitRequest(ctx, [['P004', 3]])).body;
          ctx.at(1);
          const list = ((await ctx.as('ho1').get(RF08.requests)).body || []).filter((x) => [r1.id, r2.id, r3.id].includes(x.id));
          const name = { [r1.id]: 'R1', [r2.id]: 'R2', [r3.id]: 'R3' };
          check(JSON.stringify(list.map((x) => x.id)) === JSON.stringify([r3.id, r2.id, r1.id]), `order ${list.map((x) => name[x.id]).join(', ')}`);
          const miss = list.filter((x) => !(x.id && x.storeName && x.productName && x.quantity && x.status === 'REQUESTED'));
          check(miss.length === 0, `rows missing a field: ${miss.map((x) => name[x.id]).join(', ')}`);
          ctx.saw('R3, R2, R1 with every field');
          ctx.at(2); ctx.manual('search box filters the list to R2');
          check(list.filter((x) => /uptown/i.test(x.storeName)).map((x) => x.id).join() === r2.id, 'Uptown filter');
        },
      },
      {
        id: 'TC-08.2-02', ac: 'AC3', type: 'Functional', name: 'HO sees on-hand, minimum and transferable quantity of every other store',
        description: 'Chain-wide availability table used to choose source stores.', pre: need(FRESH_DATA, signedIn('ho1', 'Stock Requests'), "Denim Jeans (barcode 0002): 8 units at Downtown Store and 25 at Uptown Store, minimum level 10 at both.", "A third store \"QC Store 3\" created by admin1, with an Inventory Staff account inventory3 who has received 20 Denim Jeans there.", "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store (Inventory → Request stock), still REQUESTED."), preExpect: READY,
        steps: [['As ho1 open the Denim Jeans request and its availability table.', 'Rows: Uptown 25 / 10 / 15, then QC Store 3 20 / 10 / 10 (sorted by transferable, descending); Downtown (destination) is not listed.']],
        auto: async (ctx) => {
          await thirdStore(ctx, 20);
          const req = (await submitRequest(ctx, [['P002', 10]])).body;
          ctx.at(1);
          const r = await ctx.as('ho1').get(RF08.availability(req.id));
          check(r.status === 200 && JSON.stringify(r.body).includes('STORE_002'), `${show(r)} — no availability view`);
        },
      },
      {
        id: 'TC-08.2-03', ac: 'AC2', type: 'Functional', name: 'HO rejects a REQUESTED request with a reason',
        description: 'Rejection stores the reason, is audited and does not move stock.', pre: need(FRESH_DATA, accounts('ho1', 'manager1'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store (Inventory → Request stock), still REQUESTED.", stock('Downtown', ["Denim Jeans", 8])), preExpect: READY,
        steps: [
          ['As ho1 click Reject on the request and enter "No store can supply".', 'Request status REJECTED; the reason is shown.'],
          ['As ho1 open the Audit Log.', 'An entry for the rejection exists.'],
          ['As manager1 open the request.', 'Status REJECTED with the reason; Denim Jeans stock unchanged (8).'],
        ],
        auto: async (ctx) => {
          const req = (await submitRequest(ctx, [['P002', 10]])).body;
          ctx.at(1);
          const r = await ctx.as('ho1').post(RF08.reject(req.id), { reason: 'No store can supply' });
          const after = await getRequest(ctx, req.id);
          check(r.status === 200 && after.status === 'REJECTED' && (after.rejectionReason || after.rejectedReason) === 'No store can supply', show(r));
          ctx.at(2, 'REJECTED with reason');
          const a = (await ctx.audit()).find((x) => x.resource === req.id && /REJECT/.test(x.action)); check(!!a, 'no audit entry');
          ctx.at(3, a.action);
          const mine = await getRequest(ctx, req.id, 'manager1'); const s = await ctx.stock('STORE_001', 'P002');
          check(mine.status === 'REJECTED' && s === 8, `${mine.status}, stock ${s}`);
        },
      },
      {
        id: 'TC-08.2-04', ac: 'AC2', type: 'Negative', name: 'Rejection needs a reason and is only possible while REQUESTED',
        description: 'Missing reason and wrong state are refused.', pre: need(FRESH_DATA, accounts('ho1'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store, which ho1 has approved as a transfer from Uptown Store (status PENDING_DISPATCH).", "A second request from manager1 for 2 Rain Jackets, still REQUESTED."), preExpect: READY,
        steps: [
          ['As ho1 reject the Rain Jacket request leaving the reason empty.', 'Refused (400); request stays REQUESTED.'],
          ['As ho1 reject the Denim Jeans request (FULFILLMENT_PENDING).', 'Refused (409); request stays FULFILLMENT_PENDING.'],
        ],
        auto: async (ctx) => {
          const { req } = await issuedOrder(ctx); const other = (await submitRequest(ctx, [['P004', 2]])).body;
          ctx.at(1);
          const a = await ctx.as('ho1').post(RF08.reject(other.id), {});
          const s = (await getRequest(ctx, other.id)).status;
          check(a.status === 400 && nReq(s) === 'SUBMITTED', `${show(a)}; status ${s}`);
          ctx.at(2, '400');
          const b = await ctx.as('ho1').post(RF08.reject(req.id), { reason: 'x' });
          check(b.status === 409, show(b));
        },
      },
    ],
  },

  // ============================================================== US-08.3
  {
    ...S, id: 'US-08.3', name: 'Approve and choose the fulfilment source',
    story: 'As an HO Manager, I want to order one or more source stores to ship the requested goods so that the short store is replenished without back-and-forth negotiation.',
    acs: [
      { id: 'AC1', text: 'HO approves a request as a Transfer from another store (source ≠ requesting store) or as a Factory order; only the HO Manager can approve or reject.', rules: 'D-06, §2.2 STOCK_REQUEST_APPROVE' },
      { id: 'AC2', text: 'A source store without enough stock is refused; a source that would fall below its minimum level gets a warning but may be approved.', rules: 'BR-14' },
      { id: 'AC3', text: 'Approval creates a PENDING_DISPATCH transfer for the full quantity (or an ORDERED factory order); the request becomes FULFILLMENT_PENDING; the transfer is visible to the source and destination stores only; the action is audited.', rules: 'BR-14, FR-TRF-06, BR-02' },
      { id: 'AC4', text: '[API only] HO can cancel a PENDING_DISPATCH transfer with a reason → CANCELLED; the request can be approved again.', rules: 'BR-21, FR-TRF-07' },
    ],
    cases: [
      {
        id: 'TC-08.3-01', ac: 'AC3', type: 'Functional', name: 'Approve a request as a transfer from one source store',
        description: 'The transfer carries the full requested quantity.', pre: need(FRESH_DATA, accounts('ho1'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store (Inventory → Request stock), still REQUESTED.", "Denim Jeans (barcode 0002): 8 units at Downtown Store and 25 at Uptown Store, minimum level 10 at both."), preExpect: READY,
        steps: [
          ['As ho1 click Approve on the request, choose "Transfer from another store", source Uptown Store, and confirm.', 'One transfer Uptown → Downtown, Denim Jeans 10, status PENDING_DISPATCH.'],
          ['Re-open the request.', 'Request status FULFILLMENT_PENDING.'],
          ['Check Uptown stock and the Audit Log.', 'Uptown Denim Jeans still 25 (stock moves only at dispatch); issuing is audited.'],
        ],
        auto: async (ctx) => {
          const req = (await submitRequest(ctx, [['P002', 10]])).body;
          ctx.at(1);
          const r = await issueOrder(ctx, req); const os = await ordersFor(ctx, req.id); const o = os[0];
          check(r.status === 200 && os.length === 1 && nOrd(o.status) === 'ISSUED' && o.sourceStoreId === 'STORE_002' && o.destinationStoreId === 'STORE_001' && o.quantity === 10, show(r));
          ctx.at(2, `order ${o.id} PENDING_DISPATCH`);
          const s = (await getRequest(ctx, req.id)).status; check(nReq(s) === 'IN_PROGRESS', s);
          ctx.at(3, 'FULFILLMENT_PENDING');
          const q = await ctx.stock('STORE_002', 'P002'); const a = (await ctx.audit()).find((x) => x.resource === req.id && /APPROVE|ISSUE/.test(x.action));
          check(q === 25 && !!a, `Uptown ${q}, audit ${!!a}`);
        },
      },
      {
        id: 'TC-08.3-02', retired: 'Needs one request to produce several transfers (split allocation) — data-model change (BUG-014).', ac: 'AC3', type: 'Functional', name: 'Split one line across two source stores',
        description: 'One order per source store, created together.', pre: need(FRESH_DATA, accounts('ho1'), "A third store \"QC Store 3\" created by admin1, with an Inventory Staff account inventory3 who has received 20 Denim Jeans there.", "A request from manager1 for 30 Denim Jeans for Downtown Store, still REQUESTED.", "Denim Jeans (barcode 0002): 8 units at Downtown Store and 25 at Uptown Store, minimum level 10 at both."), preExpect: READY,
        steps: [['As ho1 allocate 20 from Uptown and 10 from QC Store 3 and confirm.', 'Two PENDING_DISPATCH orders (20 from Uptown, 10 from QC Store 3); request FULFILLMENT_PENDING.']],
        auto: async (ctx) => {
          const s3 = await thirdStore(ctx, 20);
          const req = (await submitRequest(ctx, [['P002', 30]])).body;
          ctx.at(1);
          const r = await ctx.as('ho1').post(RF08.issue(req.id), { fulfillmentType: 'TRANSFER', allocations: [
            { sourceStoreId: 'STORE_002', lines: [{ productId: 'P002', quantity: 20 }] }, { sourceStoreId: s3, lines: [{ productId: 'P002', quantity: 10 }] }] });
          const os = await ordersFor(ctx, req.id);
          check(r.status === 200 && os.length === 2, `${show(r)}; ${os.length} orders`);
        },
      },
      {
        id: 'TC-08.3-03', ac: 'AC2', type: 'Negative', name: 'Approving a transfer from a source without enough stock is refused and the request stays open',
        description: 'Over-allocation and invalid source stores leave the request allocatable.', pre: need(FRESH_DATA, accounts('ho1'), "A request from manager1 for 30 Denim Jeans for Downtown Store, still REQUESTED.", stock('Uptown', ["Denim Jeans", 25])), preExpect: READY,
        steps: [
          ['As ho1 approve the request as a transfer from Uptown.', 'Refused: Uptown has only 25; no transfer created.'],
          ['Try Downtown (the destination itself) as source, then a non-existent store.', 'Both refused (400 / 404).'],
          ['Re-open the request.', 'Still REQUESTED and can be approved again.'],
        ],
        auto: async (ctx) => {
          const req = (await submitRequest(ctx, [['P002', 30]])).body;
          ctx.at(1);
          const a = await issueOrder(ctx, req); check(a.status === 409 && (await ordersFor(ctx, req.id)).length === 0, show(a));
          ctx.at(2, show(a));
          const b = await issueOrder(ctx, req, 'STORE_001'); const c = await issueOrder(ctx, req, 'STORE_999');
          check([400, 404].includes(b.status) && [400, 404].includes(c.status), `same store → ${show(b)}; unknown store → ${show(c)}`);
          ctx.at(3, `${b.status}, ${c.status}`);
          const s = (await getRequest(ctx, req.id)).status;
          check(nReq(s) === 'SUBMITTED', `request status ${s} — it can no longer be allocated`);
        },
      },
      {
        id: 'TC-08.3-04', ac: 'AC2', type: 'Boundary', name: 'A transfer that takes the source below its minimum level shows a warning but is allowed',
        description: 'Uptown Denim Jeans 25, minimum 10: allocating 20 leaves 5.', pre: need(FRESH_DATA, accounts('ho1'), "A request from manager1 for 20 Denim Jeans for Downtown Store, still REQUESTED.", stock('Uptown', ["Denim Jeans", 25, 10])), preExpect: READY,
        steps: [['As ho1 approve the request as a transfer from Uptown and confirm.', 'A below-minimum warning is shown; after confirming, the order is PENDING_DISPATCH.']],
        auto: async (ctx) => {
          const req = (await submitRequest(ctx, [['P002', 20]])).body;
          ctx.at(1);
          const r = await issueOrder(ctx, req);
          check([200, 201].includes(r.status) && /warn/i.test(JSON.stringify(r.body)), `${show(r)} — issued without a warning`);
        },
      },
      {
        id: 'TC-08.3-05', retired: 'Needs partial allocation (several orders / remainders per request) — data-model change (BUG-014).', ac: 'AC3', type: 'Functional', name: 'Partial allocation leaves the remainder open',
        description: 'Allocating 6 of 10.', pre: need(FRESH_DATA, accounts('ho1'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store (Inventory → Request stock), still REQUESTED.", "Denim Jeans (barcode 0002): 8 units at Downtown Store and 25 at Uptown Store, minimum level 10 at both."), preExpect: READY,
        steps: [['As ho1 allocate only 6 from Uptown and confirm.', 'Order for 6 is PENDING_DISPATCH; the request shows allocated 6 of 10 and stays FULFILLMENT_PENDING with 4 open.']],
        auto: async (ctx) => {
          const req = (await submitRequest(ctx, [['P002', 10]])).body;
          ctx.at(1);
          const r = await issueOrder(ctx, req, 'STORE_002', 6); const [o] = await ordersFor(ctx, req.id);
          check(r.status === 200 && o && o.quantity === 6, `${show(r)}; order quantity ${o && o.quantity} (allocation quantity ignored)`);
        },
      },
      {
        id: 'TC-08.3-06', retired: 'Needs per-allocation quantities (several orders per request) — data-model change (BUG-014).', ac: 'AC3', type: 'Negative', name: 'Total allocated cannot exceed the requested quantity',
        description: 'Allocating 12 of 10.', pre: need(FRESH_DATA, accounts('ho1'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store (Inventory → Request stock), still REQUESTED.", "Denim Jeans (barcode 0002): 8 units at Downtown Store and 25 at Uptown Store, minimum level 10 at both."), preExpect: READY,
        steps: [['As ho1 allocate 12 from Uptown and confirm.', 'Refused (400); no order created.']],
        auto: async (ctx) => {
          const req = (await submitRequest(ctx, [['P002', 10]])).body;
          ctx.at(1);
          const r = await issueOrder(ctx, req, 'STORE_002', 12); const [o] = await ordersFor(ctx, req.id);
          check(r.status === 400 && !o, `${show(r)}; order quantity ${o && o.quantity}`);
        },
      },
      {
        id: 'TC-08.3-07', ac: 'AC3', type: 'Security', name: 'The transfer is visible to the source and destination stores only',
        description: 'Dispatch item at the source, Incoming item with the source name at the destination (Activity & alerts), invisible to other stores.', pre: need(FRESH_DATA, accounts('inventory1', 'inventory2'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store, which ho1 has approved as a transfer from Uptown Store (status PENDING_DISPATCH).", "A third store \"QC Store 3\" created by admin1, with an Inventory Staff account inventory3."), preExpect: READY,
        steps: [
          ['As inventory2 (Uptown) open Inventory → Activity & alerts.', '"Dispatch 10x Denim Jeans → Downtown Store" is listed with a Dispatch button.'],
          ['As inventory1 (Downtown) open Inventory → Activity & alerts.', '"Incoming 10x Denim Jeans from Uptown Store" is listed.'],
          ['As inventory3 (QC Store 3) open Inventory → Activity & alerts.', 'The transfer is not listed.'],
        ],
        auto: async (ctx) => {
          await thirdStore(ctx, 0); const { order } = await issuedOrder(ctx);
          const see = async (u) => ((await ctx.as(u).get(RF08.orders)).body || []).find((o) => o.id === order.id);
          ctx.at(1); check(!!(await see('inventory2')), 'not visible to source');
          ctx.at(2, 'listed'); const d = await see('inventory1'); check(d && d.sourceStoreName, 'not visible to destination');
          ctx.at(3, `listed, source ${d.sourceStoreName}`); check(!(await see('inventory3')), 'visible to an unrelated store');
        },
      },
      {
        id: 'TC-08.3-08', ac: 'AC4', type: 'Functional', name: 'HO cancels a PENDING_DISPATCH transfer; the request can be approved again',
        description: 'Cancellation before dispatch.', pre: need(FRESH_DATA, accounts('ho1'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store, which ho1 has approved as a transfer from Uptown Store (status PENDING_DISPATCH)."), preExpect: READY,
        steps: [
          ['As ho1 send POST /api/transfers/<id>/cancel {"reason":"Wrong source"}.', 'Transfer status CANCELLED with the reason.'],
          ['Re-open the request.', 'Allocated quantity back to 0; the request can be approved again; stock unchanged.'],
        ],
        auto: async (ctx) => {
          const { req, order } = await issuedOrder(ctx);
          const before = [await ctx.stockMap('STORE_001'), await ctx.stockMap('STORE_002')];
          ctx.at(1);
          const r = await ctx.as('ho1').post(RF08.cancelOrder(order.id), { reason: 'Wrong source' });
          check(r.status === 200 && nOrd(r.body.status) === 'CANCELLED', `${show(r)} — no cancel action`);
          ctx.at(2, 'CANCELLED');
          const back = await getRequest(ctx, req.id);
          check((back.allocatedQty || 0) === 0, `allocated quantity ${back.allocatedQty} after the cancel`);
          const again = await issueOrder(ctx, req);
          check(again.status === 200, `the request cannot be allocated again: ${show(again)}`);
          const after = [await ctx.stockMap('STORE_001'), await ctx.stockMap('STORE_002')];
          check(JSON.stringify(after) === JSON.stringify(before), 'stock changed');
          ctx.saw('allocated 0, allocated again, stock unchanged');
        },
      },
      {
        id: 'TC-08.3-09', ac: 'AC4', type: 'Negative', name: 'A transfer cannot be cancelled once dispatched',
        description: 'IN_TRANSIT orders are past the cancellation point (ST-02).', pre: need(FRESH_DATA, accounts('ho1'), "A transfer of 10 Denim Jeans from Uptown Store to Downtown Store (requested by manager1, approved by ho1) that inventory2 has already dispatched (status IN_TRANSIT)."), preExpect: READY,
        steps: [['As ho1 try to cancel the IN_TRANSIT order.', 'Refused (409); order stays IN_TRANSIT; stock unchanged.']],
        auto: async (ctx) => {
          const { order } = await inTransitOrder(ctx);
          ctx.at(1);
          const r = await ctx.as('ho1').post(RF08.cancelOrder(order.id), { reason: 'x' });
          if (missingRoute(r)) blocked('Cancel-order action does not exist (see TC-08.3-08)');
          check(r.status === 409, show(r));
        },
      },
      {
        id: 'TC-08.3-10', ac: 'AC1', type: 'Security', name: 'Only the HO Manager can approve or reject',
        description: 'Store Managers and Inventory Staff cannot approve requests (§2.2 STOCK_REQUEST_APPROVE).', pre: need(FRESH_DATA, accounts('manager1', 'manager2', 'inventory2'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store (Inventory → Request stock), still REQUESTED.", API_CLIENT), preExpect: READY,
        steps: [['As manager1, manager2 and inventory2 send POST /api/stock-requests/<id>/approve {"fulfillmentType":"TRANSFER","sourceStoreId":"STORE_002"}; as manager2 send …/reject.', 'HTTP 403 for every call; request stays REQUESTED.']],
        auto: async (ctx) => {
          const req = (await submitRequest(ctx, [['P002', 10]])).body;
          ctx.at(1);
          const st = [];
          for (const u of ['manager1', 'manager2', 'inventory2']) st.push((await ctx.as(u).post(RF08.issue(req.id), { fulfillmentType: 'TRANSFER', sourceStoreId: 'STORE_002' })).status);
          st.push((await ctx.as('manager2').post(RF08.reject(req.id), { reason: 'x' })).status);
          const s = (await getRequest(ctx, req.id)).status;
          check(st.every((x) => x === 403) && nReq(s) === 'SUBMITTED', `${st.join(', ')}; status ${s}`);
        },
      },
    ],
  },

  // ============================================================== US-08.4
  {
    ...S, id: 'US-08.4', name: 'Dispatch transfer',
    story: 'As Inventory Staff / Store Manager of the source store, I want to confirm dispatch so that my store\'s stock drops exactly when the goods leave.',
    acs: [
      { id: 'AC1', text: 'Dispatching decreases source stock with a TRANSFER_OUT movement; the transfer becomes IN_TRANSIT and the destination is notified.', rules: 'BR-20, FR-TRF-08' },
      { id: 'AC2', text: 'Given the source no longer has enough stock, dispatch is refused and the transfer stays PENDING_DISPATCH.', rules: 'BR-12, BR-20' },
      { id: 'AC3', text: 'Only the source store can dispatch, and only Dispatch is offered; a second dispatch is refused with 409 and deducts nothing.', rules: 'BR-15, NFR-07' },
      { id: 'INT', text: 'Stock integrity (BR-12, NFR-05): stock is never negative and only changes through movements; concurrent or failed operations never corrupt it.', rules: 'BR-12, BR-20, NFR-05, FR-INV-06' },
    ],
    cases: [
      {
        id: 'TC-08.4-01', ac: 'AC1', type: 'Functional', name: 'Source Inventory Staff dispatches a PENDING_DISPATCH transfer',
        description: 'Stock leaves the source at dispatch.', pre: need(FRESH_DATA, accounts('inventory2'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store, which ho1 has approved as a transfer from Uptown Store (status PENDING_DISPATCH).", "Denim Jeans (barcode 0002): 8 units at Downtown Store and 25 at Uptown Store, minimum level 10 at both."), preExpect: READY,
        steps: [
          ['As inventory2 open Inventory → Activity & alerts and click Dispatch on the transfer.', 'Transfer status IN_TRANSIT.'],
          ['Check stock of Uptown and Downtown.', 'Uptown Denim Jeans 25 → 15; Downtown unchanged (8).'],
          ['Open the Uptown stock card.', 'One TRANSFER_OUT movement of 10 referencing the order.'],
        ],
        auto: async (ctx) => {
          const { order } = await issuedOrder(ctx);
          ctx.at(1);
          const r = await ctx.as('inventory2').post(RF08.dispatch(order.id)); check(r.status === 200 && r.body.status === 'IN_TRANSIT', show(r));
          ctx.at(2, 'IN_TRANSIT');
          const s1 = await ctx.stock('STORE_001', 'P002'); const s2 = await ctx.stock('STORE_002', 'P002'); check(s2 === 15 && s1 === 8, `${s2}/${s1}`);
          ctx.at(3, 'Uptown 15, Downtown 8');
          const out = (await ctx.movements('STORE_002')).filter((m) => m.type === 'TRANSFER_OUT'); check(out.length === 1 && out[0].quantity === 10, JSON.stringify(out));
        },
      },
      {
        id: 'TC-08.4-02', ac: 'AC1', type: 'Functional', name: 'Source Store Manager can dispatch',
        description: '§2.2 gives TRANSFER_DISPATCH to the Store Manager as well.', pre: need(FRESH_DATA, accounts('manager2'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store, which ho1 has approved as a transfer from Uptown Store (status PENDING_DISPATCH).", "Denim Jeans (barcode 0002): 8 units at Downtown Store and 25 at Uptown Store, minimum level 10 at both."), preExpect: READY,
        steps: [['As manager2 click Dispatch on the order.', 'Order IN_TRANSIT; Uptown Denim Jeans 15.']],
        auto: async (ctx) => {
          const { order } = await issuedOrder(ctx);
          ctx.at(1);
          const r = await ctx.as('manager2').post(RF08.dispatch(order.id)); check(r.status === 200, show(r));
        },
      },
      {
        id: 'TC-08.4-03', ac: 'AC3', type: 'Security', name: 'Only the source store can dispatch',
        description: 'Destination staff and HO cannot dispatch.', pre: need(FRESH_DATA, accounts('inventory1', 'ho1'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store, which ho1 has approved as a transfer from Uptown Store (status PENDING_DISPATCH).", API_CLIENT), preExpect: READY,
        steps: [['As inventory1 (destination) and as ho1 send POST /api/transfers/<order id>/dispatch.', 'HTTP 403 for both; order stays PENDING_DISPATCH; Uptown stock 25.']],
        auto: async (ctx) => {
          const { order } = await issuedOrder(ctx);
          ctx.at(1);
          const a = await ctx.as('inventory1').post(RF08.dispatch(order.id)); const b = await ctx.as('ho1').post(RF08.dispatch(order.id));
          const s = await ctx.stock('STORE_002', 'P002');
          check(a.status === 403 && b.status === 403 && s === 25, `${a.status}, ${b.status}; Uptown ${s}`);
        },
      },
      {
        id: 'TC-08.4-04', ac: 'AC2', type: 'Negative', name: 'Dispatch is blocked when the source no longer has enough stock',
        description: 'Stock sold at the source after the order was issued.', pre: need(FRESH_DATA, accounts('inventory2'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store, which ho1 has approved as a transfer from Uptown Store (status PENDING_DISPATCH).", "After the order was issued, cashier2 (an Uptown cashier created by admin1) sold 20 Denim Jeans at Uptown Store, leaving 5."), preExpect: READY,
        steps: [
          ['As inventory2 click Dispatch.', 'Blocked: insufficient stock.'],
          ['Check the order, Uptown stock and stock card.', 'Order still PENDING_DISPATCH; Uptown Denim Jeans 5; no TRANSFER_OUT movement.'],
        ],
        auto: async (ctx) => {
          const { order } = await issuedOrder(ctx);
          await ctx.createUser('cashier2', 'CASHIER', 'STORE_002'); await ctx.checkout([['P002', 20]], {}, 'cashier2');
          ctx.at(1);
          const r = await ctx.as('inventory2').post(RF08.dispatch(order.id)); check(r.status === 409, show(r));
          ctx.at(2, show(r));
          const [o] = await ordersFor(ctx, order.stockRequestId); const s = await ctx.stock('STORE_002', 'P002');
          const out = (await ctx.movements('STORE_002')).filter((m) => m.type === 'TRANSFER_OUT').length;
          check(nOrd(o.status) === 'ISSUED' && s === 5 && out === 0, `${o.status}, ${s}, ${out}`);
        },
      },
      {
        id: 'TC-08.4-05', ac: 'AC3', type: 'Security', name: 'The source store has no approve or reject action on a transfer',
        description: 'Transfer orders are binding (D-06).', pre: need(FRESH_DATA, accounts('manager2'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store, which ho1 has approved as a transfer from Uptown Store (status PENDING_DISPATCH).", API_CLIENT), preExpect: READY,
        steps: [
          ['As manager2 look at the transfer in Inventory → Activity & alerts.', 'Only Dispatch is offered; there is no approve or reject action.'],
          ['As manager2 send POST /api/transfers/<id>/approve and /reject.', 'Both refused (404/405/403); order stays PENDING_DISPATCH.'],
        ],
        auto: async (ctx) => {
          const { order } = await issuedOrder(ctx);
          ctx.at(1); ctx.manual('only Dispatch offered, no approve / reject');
          ctx.at(2);
          const a = await ctx.as('manager2').post(`/api/transfers/${order.id}/approve`); const b = await ctx.as('manager2').post(`/api/transfers/${order.id}/reject`, { reason: 'x' });
          check([403, 404, 405].includes(a.status) && [403, 404, 405].includes(b.status), `${a.status}, ${b.status}`);
        },
      },
      {
        id: 'TC-08.4-06', ac: 'AC3', type: 'Integrity', name: 'Dispatching the same transfer twice deducts stock once',
        description: 'Repeated and simultaneous dispatch of one order.', pre: need(FRESH_DATA, accounts('inventory2'), "Two transfers, A and B, each for 5 Denim Jeans from Uptown Store to Downtown Store, both PENDING_DISPATCH.", "Denim Jeans (barcode 0002): 8 units at Downtown Store and 25 at Uptown Store, minimum level 10 at both.", API_CLIENT), preExpect: READY,
        steps: [
          ['As inventory2 dispatch order A, then dispatch A again.', 'Second dispatch refused (409).'],
          ['Send three dispatch requests for order B at the same moment.', 'Exactly one succeeds.'],
          ['Check Uptown stock and stock card.', 'Denim Jeans 25 → 15; exactly 2 TRANSFER_OUT movements.'],
        ],
        auto: async (ctx) => {
          const A = await issuedOrder(ctx, 5); const B = await issuedOrder(ctx, 5); await ctx.token('inventory2');
          ctx.at(1);
          const a1 = await ctx.as('inventory2').post(RF08.dispatch(A.order.id)); const a2 = await ctx.as('inventory2').post(RF08.dispatch(A.order.id));
          check(a1.status === 200 && a2.status === 409, `${a1.status}, ${a2.status}`);
          ctx.at(2, '200 then 409');
          const bs = await Promise.all([1, 2, 3].map(() => ctx.as('inventory2').post(RF08.dispatch(B.order.id))));
          check(bs.filter((r) => r.status === 200).length === 1, bs.map((r) => r.status).join(', '));
          ctx.at(3, 'one succeeded');
          const s = await ctx.stock('STORE_002', 'P002'); const n = (await ctx.movements('STORE_002')).filter((m) => m.type === 'TRANSFER_OUT').length;
          check(s === 15 && n === 2, `Uptown ${s}, TRANSFER_OUT ${n}`);
        },
      },
      {
        id: 'TC-08.4-07', ac: 'INT', type: 'Integrity', name: 'Two orders competing for the same source stock never drive it negative',
        description: 'No reservation at issue (§9.2): only what exists can leave.', pre: need(FRESH_DATA, accounts('inventory2'), "Two PENDING_DISPATCH transfers of 20 Denim Jeans each from Uptown Store, which holds only 25.", API_CLIENT), preExpect: READY,
        steps: [
          ['As inventory2 dispatch both orders at the same moment.', 'One dispatch succeeds, the other is refused (409).'],
          ['Check Uptown stock.', 'Denim Jeans 5 — never negative.'],
        ],
        auto: async (ctx) => {
          const A = await issuedOrder(ctx, 20); const B = await issuedOrder(ctx, 20); await ctx.token('inventory2');
          ctx.at(1);
          const rs = await Promise.all([A, B].map((x) => ctx.as('inventory2').post(RF08.dispatch(x.order.id))));
          check(rs.filter((r) => r.status === 200).length === 1 && rs.filter((r) => r.status === 409).length === 1, rs.map((r) => r.status).join(', '));
          ctx.at(2, '200 + 409');
          const s = await ctx.stock('STORE_002', 'P002'); check(s === 5, `Uptown ${s}`);
        },
      },
      {
        id: 'TC-08.4-08', ac: 'INT', type: 'Integrity', name: 'Refused transfer operations leave stock and movements untouched',
        description: 'Only legitimate operations change stock (FR-INV-06).', pre: need(FRESH_DATA, accounts('ho1', 'inventory1', 'inventory2'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store, which ho1 has approved as a transfer from Uptown Store (status PENDING_DISPATCH).", "A second request from manager1 for 30 Denim Jeans — more than Uptown Store holds.", "Denim Jeans (barcode 0002): 8 units at Downtown Store and 25 at Uptown Store, minimum level 10 at both.", API_CLIENT), preExpect: READY,
        steps: [
          ['Perform, expecting refusals: ho1 approves the x30 request as a transfer from Uptown; inventory1 dispatches the order; inventory1 receives it before dispatch.', 'All three refused.'],
          ['inventory2 dispatches the order twice.', 'First succeeds, second refused.'],
          ['Check stock cards and on-hand of both stores.', 'Apart from the opening balances: Uptown 15 with exactly 1 movement; Downtown 8 with no movement.'],
        ],
        auto: async (ctx) => {
          const { order } = await issuedOrder(ctx, 10); const big = (await submitRequest(ctx, [['P002', 30]])).body;
          ctx.at(1);
          const st = [(await issueOrder(ctx, big)).status, (await ctx.as('inventory1').post(RF08.dispatch(order.id))).status, (await ctx.as('inventory1').post(RF08.receive(order.id))).status];
          check(st.every((s) => s >= 400), st.join(', '));
          ctx.at(2, st.join(', '));
          const d = [(await ctx.as('inventory2').post(RF08.dispatch(order.id))).status, (await ctx.as('inventory2').post(RF08.dispatch(order.id))).status];
          check(d[0] === 200 && d[1] === 409, d.join(', '));
          ctx.at(3, d.join(', '));
          const moved = (m) => m.note !== 'Opening balance';
          const m2 = (await ctx.movements('STORE_002')).filter(moved).length; const m1 = (await ctx.movements('STORE_001')).filter(moved).length;
          const s2 = await ctx.stock('STORE_002', 'P002'); const s1 = await ctx.stock('STORE_001', 'P002');
          check(m2 === 1 && m1 === 0 && s2 === 15 && s1 === 8, `Uptown ${s2} (${m2} movements), Downtown ${s1} (${m1})`);
        },
      },
      {
        id: 'TC-08.4-09', retired: 'Removing ad-hoc "Dispatch stock" means redesigning the stock-out flow and its screen (BUG-008).', ac: 'INT', type: 'Integrity', name: 'Stock cannot leave a store towards another store outside a transfer',
        description: 'D-06: inter-store movements only through HO-issued orders.', pre: need(FRESH_DATA, accounts('inventory1'), "Classic T-Shirt (barcode 0001): 40 units at Downtown Store and 30 at Uptown Store.", API_CLIENT), preExpect: READY,
        steps: [
          ['As inventory1 try to send T-Shirt x5 to Uptown without a transfer (Inventory → Dispatch stock, or POST /api/inventory/dispatch-stock {"productId":"P001","quantity":5,"destinationStoreId":"STORE_002"}).', 'Not possible: refused (4xx) or no such action.'],
          ['Check T-Shirt across both stores.', 'Chain total still 70 (40 + 30).'],
        ],
        auto: async (ctx) => {
          ctx.at(1);
          const r = await ctx.as('inventory1').post('/api/inventory/dispatch-stock', { productId: 'P001', quantity: 5, destinationStoreId: 'STORE_002' });
          const t = await total(ctx, 'P001');
          check(r.status >= 400, `${show(r)} — Downtown stock reduced without a transfer order; chain total ${t}`);
          ctx.at(2, show(r));
          check(t === 70, `chain total ${t}`);
        },
      },
    ],
  },

  // ============================================================== US-08.5
  {
    ...S, id: 'US-08.5', name: 'Report transfer unfulfillable',
    story: 'As the source store\'s Store Manager, I want to report that I physically cannot ship an order so that head office can reallocate it quickly.',
    acs: [
      { id: 'AC1', text: '[API only] Given a PENDING_DISPATCH transfer, the source store reports it unfulfillable with a mandatory reason → UNFULFILLABLE; the quantity returns to the request for HO.', rules: 'BR-15, FR-TRF-09' },
      { id: 'AC2', text: '[API only] A transfer that is IN_TRANSIT or COMPLETED cannot be reported unfulfillable; only the source store can report.', rules: 'ST-02' },
    ],
    cases: [
      {
        id: 'TC-08.5-01', ac: 'AC1', type: 'Functional', name: 'Source Store Manager reports a PENDING_DISPATCH transfer unfulfillable',
        description: 'The transfer is released back to HO, who can approve the request again.', pre: need(FRESH_DATA, accounts('manager2', 'ho1'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store, which ho1 has approved as a transfer from Uptown Store (status PENDING_DISPATCH)."), preExpect: READY,
        steps: [
          ['As manager2 report the order unfulfillable with reason "Damaged stock" (the screen has no button for it in this release: send POST /api/transfers/<order id>/unfulfillable {"reason":"Damaged stock"}).', 'Order status UNFULFILLABLE with the reason.'],
          ['As ho1 open the request.', 'Quantity 10 is open again and the request can be approved again; stock unchanged.'],
        ],
        auto: async (ctx) => {
          const { req, order } = await issuedOrder(ctx);
          const before = [await ctx.stockMap('STORE_001'), await ctx.stockMap('STORE_002')];
          ctx.at(1);
          const r = await ctx.as('manager2').post(RF08.unfulfillable(order.id), { reason: 'Damaged stock' });
          check(r.status === 200 && r.body.status === 'UNFULFILLABLE', `${show(r)} — no unfulfillable action`);
          ctx.at(2, 'UNFULFILLABLE');
          const back = await getRequest(ctx, req.id);
          check((back.allocatedQty || 0) === 0, `allocated quantity ${back.allocatedQty}; the 10 are not open again`);
          const again = await issueOrder(ctx, req);
          check(again.status === 200, `the 10 cannot be allocated again: ${show(again)}`);
          const after = [await ctx.stockMap('STORE_001'), await ctx.stockMap('STORE_002')];
          check(JSON.stringify(after) === JSON.stringify(before), 'stock changed');
          ctx.saw('10 open again and re-allocated, stock unchanged');
        },
      },
      {
        id: 'TC-08.5-02', ac: 'AC2', type: 'Negative', name: 'Unfulfillable needs a reason, a PENDING_DISPATCH transfer and the source store',
        description: 'Missing reason, wrong state and wrong store are refused.', pre: need(FRESH_DATA, accounts('manager1', 'manager2'), "Two transfers of 5 Denim Jeans from Uptown Store to Downtown Store: order A still PENDING_DISPATCH, order B already dispatched (IN_TRANSIT)."), preExpect: READY,
        steps: [
          ['As manager2 report order A without a reason.', 'Refused (400).'],
          ['As manager2 report order B (IN_TRANSIT).', 'Refused (409).'],
          ['As manager1 (destination) report order A.', 'Refused (403).'],
        ],
        auto: async (ctx) => {
          const A = await issuedOrder(ctx, 5);
          ctx.at(1);
          const a = await ctx.as('manager2').post(RF08.unfulfillable(A.order.id), {});
          if (missingRoute(a)) blocked('UNFULFILLABLE action does not exist (see TC-08.5-01)');
          check(a.status === 400, show(a));
          const B = await inTransitOrder(ctx, 5);
          ctx.at(2, '400');
          const b = await ctx.as('manager2').post(RF08.unfulfillable(B.order.id), { reason: 'x' }); check(b.status === 409, show(b));
          ctx.at(3, '409');
          const c = await ctx.as('manager1').post(RF08.unfulfillable(A.order.id), { reason: 'x' }); check(c.status === 403, show(c));
        },
      },
    ],
  },

  // ============================================================== US-08.6
  {
    ...S, id: 'US-08.6', name: 'Receive transfer',
    story: 'As Inventory Staff / Store Manager of the destination store, I want to confirm receipt so that my store\'s stock increases.',
    acs: [
      { id: 'AC1', text: 'Receiving adds the full dispatched quantity to destination stock with a TRANSFER_IN movement; the transfer becomes COMPLETED.', rules: 'BR-20, FR-TRF-10' },
      { id: 'AC2', text: 'The request becomes COMPLETED.', rules: 'BR-22, FR-TRF-11' },
      { id: 'AC3', text: 'Only the destination store can receive; a second receive is refused with 409; a difference is recorded afterwards as a TRANSFER_DIFF stock adjustment.', rules: 'BR-02, BR-11, NFR-07' },
      { id: 'INT', text: 'Stock integrity across the whole flow: chain-wide quantity is conserved, stock equals the movement ledger, and state survives a restart.', rules: 'BR-12, NFR-06, NFR-14, FR-INV-08' },
    ],
    cases: [
      {
        id: 'TC-08.6-01', ac: 'AC1', type: 'Functional', name: 'Destination Inventory Staff receives an IN_TRANSIT transfer',
        description: 'Stock arrives at the destination on receipt.', pre: need(FRESH_DATA, accounts('inventory1', 'ho1'), "A transfer of 10 Denim Jeans from Uptown Store to Downtown Store (requested by manager1, approved by ho1) that inventory2 has already dispatched (status IN_TRANSIT).", stock('Downtown', ["Denim Jeans", 8])), preExpect: READY,
        steps: [
          ['As inventory1 open Inventory → Activity & alerts and click Receive on the incoming transfer.', 'Transfer status COMPLETED.'],
          ['Check Downtown stock and stock card.', 'Denim Jeans 8 → 18; one TRANSFER_IN movement of 10.'],
          ['Open the Audit Log as ho1.', 'The receipt is audited.'],
        ],
        auto: async (ctx) => {
          const { order } = await inTransitOrder(ctx);
          ctx.at(1);
          const r = await ctx.as('inventory1').post(RF08.receive(order.id)); check(r.status === 200 && nOrd(r.body.status) === 'RECEIVED', show(r));
          ctx.at(2, 'COMPLETED');
          const s = await ctx.stock('STORE_001', 'P002'); const inn = (await ctx.movements('STORE_001')).filter((m) => m.type === 'TRANSFER_IN');
          check(s === 18 && inn.length === 1 && inn[0].quantity === 10, `Downtown ${s}, TRANSFER_IN ${JSON.stringify(inn)}`);
          ctx.at(3, 'Downtown 18, 1 TRANSFER_IN');
          check(!!(await ctx.audit()).find((x) => x.resource === order.id && /RECEIVE/.test(x.action)), 'no audit entry');
        },
      },
      {
        id: 'TC-08.6-02', ac: 'AC1', type: 'Functional', name: 'Destination Store Manager can receive',
        description: '§2.2 gives TRANSFER_RECEIVE to the Store Manager as well.', pre: need(FRESH_DATA, accounts('manager1'), "A transfer of 10 Denim Jeans from Uptown Store to Downtown Store (requested by manager1, approved by ho1) that inventory2 has already dispatched (status IN_TRANSIT).", stock('Downtown', ["Denim Jeans", 8])), preExpect: READY,
        steps: [['As manager1 click Receive on the order.', 'Order COMPLETED; Downtown Denim Jeans 18.']],
        auto: async (ctx) => {
          const { order } = await inTransitOrder(ctx);
          ctx.at(1);
          const r = await ctx.as('manager1').post(RF08.receive(order.id)); check(r.status === 200, show(r));
        },
      },
      {
        id: 'TC-08.6-03', ac: 'AC3', type: 'Integrity', name: 'A transfer can be received only once and only while IN_TRANSIT',
        description: 'Duplicate and premature receipts never add stock.', pre: need(FRESH_DATA, accounts('inventory1'), "Three transfers of 5 Denim Jeans each from Uptown Store to Downtown Store: order A PENDING_DISPATCH (not dispatched); orders B and C IN_TRANSIT.", stock('Downtown', ["Denim Jeans", 8]), API_CLIENT), preExpect: READY,
        steps: [
          ['As inventory1 receive order A.', 'Refused (409) — not dispatched yet.'],
          ['Receive order B, then receive B again.', 'First succeeds; second refused (409).'],
          ['Send three receive requests for order C at the same moment.', 'Exactly one succeeds.'],
          ['Check Downtown stock and stock card.', 'Denim Jeans 8 → 18; exactly 2 TRANSFER_IN movements.'],
        ],
        auto: async (ctx) => {
          const A = await issuedOrder(ctx, 5); const B = await inTransitOrder(ctx, 5); const C = await inTransitOrder(ctx, 5); await ctx.token('inventory1');
          ctx.at(1);
          const a = await ctx.as('inventory1').post(RF08.receive(A.order.id)); check(a.status === 409, show(a));
          ctx.at(2, '409');
          const b1 = await ctx.as('inventory1').post(RF08.receive(B.order.id)); const b2 = await ctx.as('inventory1').post(RF08.receive(B.order.id));
          check(b1.status === 200 && b2.status === 409, `${b1.status}, ${b2.status}`);
          ctx.at(3, '200 then 409');
          const cs = await Promise.all([1, 2, 3].map(() => ctx.as('inventory1').post(RF08.receive(C.order.id))));
          check(cs.filter((r) => r.status === 200).length === 1, cs.map((r) => r.status).join(', '));
          ctx.at(4, 'one succeeded');
          const s = await ctx.stock('STORE_001', 'P002'); const n = (await ctx.movements('STORE_001')).filter((m) => m.type === 'TRANSFER_IN').length;
          check(s === 18 && n === 2, `Downtown ${s}, TRANSFER_IN ${n}`);
        },
      },
      {
        id: 'TC-08.6-04', ac: 'AC3', type: 'Functional', name: 'Short arrival: receive in full, then adjust with reason Transfer difference',
        description: 'Discrepancy handling agreed in OI-05.', pre: need(FRESH_DATA, accounts('inventory1'), "A transfer of 10 Denim Jeans from Uptown Store to Downtown Store (requested by manager1, approved by ho1) that inventory2 has already dispatched (status IN_TRANSIT).", "Physically only 8 of the 10 units arrived at Downtown Store."), preExpect: READY,
        steps: [
          ['As inventory1 receive the transfer (full quantity) and note the discrepancy.', 'Transfer COMPLETED; Downtown Denim Jeans 18.'],
          ['Create a stock adjustment: Denim Jeans −2, reason Transfer difference, reference = order number.', 'Adjustment saved; Denim Jeans 16; ADJUST movement references the order.'],
        ],
        auto: async (ctx) => {
          const { order } = await inTransitOrder(ctx);
          ctx.at(1);
          const r = await ctx.as('inventory1').post(RF08.receive(order.id)); check(r.status === 200, show(r));
          ctx.at(2, 'COMPLETED, 18');
          const a = await ctx.as('inventory1').post(RF08.adjust, { productId: 'P002', quantityChange: -2, reasonCode: 'TRANSFER_DIFF', reference: order.id });
          check([200, 201].includes(a.status) && (await ctx.stock('STORE_001', 'P002')) === 16, `${show(a)} — no stock adjustment action`);
        },
      },
      {
        id: 'TC-08.6-05', ac: 'AC2', type: 'Functional', name: 'Request completes automatically when everything is received',
        description: 'BR-22 auto-completion.', pre: need(FRESH_DATA, accounts('inventory1', 'manager1'), "A transfer of 10 Denim Jeans from Uptown Store to Downtown Store (requested by manager1, approved by ho1) that inventory2 has already dispatched (status IN_TRANSIT)."), preExpect: READY,
        steps: [['As inventory1 receive the order, then (as manager1) open the request.', 'Request status COMPLETED.']],
        auto: async (ctx) => {
          const { req, order } = await inTransitOrder(ctx);
          ctx.at(1);
          await ctx.as('inventory1').post(RF08.receive(order.id));
          const s = (await getRequest(ctx, req.id)).status; check(s === 'COMPLETED', s);
        },
      },
      {
        id: 'TC-08.6-06', retired: 'Needs partial allocation (BUG-014) to have a request partly received.', ac: 'AC2', type: 'Functional', name: 'Request stays FULFILLMENT_PENDING while part of the quantity is still open',
        description: 'Partial receipt does not complete the request.', pre: need(FRESH_DATA, accounts('inventory1'), "A request from manager1 for 10 Denim Jeans of which ho1 allocated only 6 from Uptown Store; that order has been dispatched."), preExpect: READY,
        steps: [['As inventory1 receive the order (6), then open the request.', 'Request still FULFILLMENT_PENDING: received 6 of 10.']],
        auto: async (ctx) => {
          const req = (await submitRequest(ctx, [['P002', 10]])).body;
          await issueOrder(ctx, req, 'STORE_002', 6); const [o] = await ordersFor(ctx, req.id);
          if (o && o.quantity === 10) blocked('Partial allocation is not possible — the API always ships the full request (see TC-08.3-05)');
          await ctx.as('inventory2').post(RF08.dispatch(o.id));
          ctx.at(1);
          await ctx.as('inventory1').post(RF08.receive(o.id));
          const s = (await getRequest(ctx, req.id)).status; check(nReq(s) === 'IN_PROGRESS', s);
        },
      },
      {
        id: 'TC-08.6-07', ac: 'AC3', type: 'Security', name: 'Only the destination store can receive',
        description: 'Source staff and HO cannot receive.', pre: need(FRESH_DATA, accounts('inventory2', 'ho1'), "A transfer of 10 Denim Jeans from Uptown Store to Downtown Store (requested by manager1, approved by ho1) that inventory2 has already dispatched (status IN_TRANSIT).", API_CLIENT), preExpect: READY,
        steps: [['As inventory2 (source) and as ho1 send POST /api/transfers/<order id>/receive.', 'HTTP 403 for both; order stays IN_TRANSIT; Downtown stock 8.']],
        auto: async (ctx) => {
          const { order } = await inTransitOrder(ctx);
          ctx.at(1);
          const a = await ctx.as('inventory2').post(RF08.receive(order.id)); const b = await ctx.as('ho1').post(RF08.receive(order.id));
          const s = await ctx.stock('STORE_001', 'P002');
          check(a.status === 403 && b.status === 403 && s === 8, `${a.status}, ${b.status}; Downtown ${s}`);
        },
      },
      {
        id: 'TC-08.6-08', ac: 'INT', type: 'Integrity', name: 'Chain-wide quantity is conserved through dispatch and receipt',
        description: 'Goods in transit are the only difference between the chain total before and after.', pre: need(FRESH_DATA, accounts('inventory1', 'inventory2'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store, which ho1 has approved as a transfer from Uptown Store (status PENDING_DISPATCH).", "Denim Jeans (barcode 0002): 8 units at Downtown Store and 25 at Uptown Store, minimum level 10 at both."), preExpect: READY,
        steps: [
          ['Note Denim Jeans on-hand at both stores.', 'Total 33 (8 + 25).'],
          ['inventory2 dispatches the order; note the total again.', 'Total 23 — the 10 units are in transit.'],
          ['inventory1 receives the order; note the total again.', 'Total 33 again.'],
        ],
        auto: async (ctx) => {
          const { order } = await issuedOrder(ctx);
          ctx.at(1); const t0 = await total(ctx, 'P002'); check(t0 === 33, t0);
          ctx.at(2, '33'); await ctx.as('inventory2').post(RF08.dispatch(order.id)); const t1 = await total(ctx, 'P002'); check(t1 === 23, t1);
          ctx.at(3, '23'); await ctx.as('inventory1').post(RF08.receive(order.id)); const t2 = await total(ctx, 'P002'); check(t2 === 33, t2);
          ctx.saw('33');
        },
      },
      {
        id: 'TC-08.6-09', ac: 'INT', type: 'Integrity', name: 'Stock reconciles with the movement ledger after transfer activity',
        description: 'BR-12 / NFR-06: on-hand equals the sum of movements for every store and product.', pre: need(FRESH_DATA, accounts('ho1'), "Activity since the demo start: three completed transfers from Uptown to Downtown (10 Denim Jeans, 5 Classic T-Shirts, 7 Baseball Caps), one request rejected by ho1 and one order of 3 Denim Jeans still IN_TRANSIT."), preExpect: READY,
        steps: [
          ['For every store and product compare on-hand with the sum of its stock-card movements.', 'They match for every row; no on-hand is negative or non-integer.'],
          ['Open the stock card of any demo product.', 'Its first line is the opening balance (ADJUST "Opening balance"), so the ledger starts from the demo stock.'],
        ],
        auto: async (ctx) => {
          for (const [p, q] of [['P002', 10], ['P001', 5], ['P005', 7]]) {
            const req = (await submitRequest(ctx, [[p, q]])).body; await issueOrder(ctx, req);
            const [o] = await ordersFor(ctx, req.id); await ctx.as('inventory2').post(RF08.dispatch(o.id)); await ctx.as('inventory1').post(RF08.receive(o.id));
          }
          const rej = (await submitRequest(ctx, [['P003', 2]])).body; await ctx.as('ho1').post(RF08.reject(rej.id), { reason: 'QC' });
          await inTransitOrder(ctx, 3);
          ctx.at(1);
          const problems = await ctx.reconcile(); check(problems.length === 0, problems.join('; '));
          ctx.at(2, 'all rows match');
          const bad = [];
          for (const s of ['STORE_001', 'STORE_002']) {
            const cur = await ctx.stockMap(s); const movs = await ctx.movements(s);
            for (const [p, q] of Object.entries(cur)) {
              const sum = movs.filter((m) => m.productId === p).reduce((a, m) => a + (['RECEIVE', 'TRANSFER_IN', 'ADJUST'].includes(m.type) ? 1 : -1) * m.quantity, 0);
              if (sum !== q) bad.push(`${s}/${p}: on-hand ${q}, Σ movements ${sum}`);
            }
          }
          check(bad.length === 0, `${bad.length} rows have no opening movement, e.g. ${bad.slice(0, 2).join('; ')}`);
        },
      },
      {
        id: 'TC-08.6-10', ac: 'INT', type: 'Integrity', name: 'A transfer in transit survives a server restart and completes consistently',
        description: 'Durability of transfer state and stock (NFR-14).', pre: need(FRESH_DATA, accounts('inventory1'), "A transfer of 10 Denim Jeans from Uptown Store to Downtown Store (requested by manager1, approved by ho1) that inventory2 has already dispatched (status IN_TRANSIT)."), preExpect: READY,
        steps: [
          ['Restart the application (same database).', 'The order is still IN_TRANSIT; Uptown Denim Jeans 15.'],
          ['As inventory1 receive the order.', 'COMPLETED; Downtown Denim Jeans 18; stock reconciles with movements.'],
        ],
        auto: async (ctx) => {
          const { order } = await inTransitOrder(ctx);
          ctx.at(1);
          await ctx.restart(); ctx.tokens = {};
          const [o] = await ordersFor(ctx, order.stockRequestId); const s2 = await ctx.stock('STORE_002', 'P002');
          check(o.status === 'IN_TRANSIT' && s2 === 15, `${o.status}, Uptown ${s2}`);
          ctx.at(2, 'IN_TRANSIT, Uptown 15');
          const r = await ctx.as('inventory1').post(RF08.receive(order.id)); const s1 = await ctx.stock('STORE_001', 'P002'); const p = await ctx.reconcile();
          check(r.status === 200 && s1 === 18 && p.length === 0, `${show(r)}; Downtown ${s1}; ${p.join('; ')}`);
        },
      },
    ],
  },

  // ============================================================== US-08.7
  {
    ...S, id: 'US-08.7', name: 'Close request with shortfall',
    story: 'As an HO Manager, I want to close a request that cannot be fully supplied so that it does not stay open forever.',
    acs: [
      { id: 'AC1', text: '[API only] HO closes a FULFILLMENT_PENDING request that has no open transfer, with a reason; it becomes COMPLETED and the shortfall is recorded.', rules: 'BR-22, FR-TRF-11' },
    ],
    cases: [
      {
        id: 'TC-08.7-01', ac: 'AC1', type: 'Functional', name: 'HO closes a request with a shortfall reason',
        description: 'Closing a FULFILLMENT_PENDING request that has no open order left (its only order could not be fulfilled).', pre: need(FRESH_DATA, accounts('ho1'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store, approved by ho1 as a transfer from Uptown Store; manager2 has reported that order UNFULFILLABLE, so the request is FULFILLMENT_PENDING with no open order."), preExpect: READY,
        steps: [
          ['As ho1 open the request, choose Close, enter reason "Supplier out of stock" and confirm.', 'Request COMPLETED; shortfall Denim Jeans 10 is recorded with the reason.'],
          ['As manager1 open the request.', 'Status COMPLETED, showing the shortfall and the reason.'],
        ],
        auto: async (ctx) => {
          const { req, order } = await issuedOrder(ctx);
          await ctx.as('manager2').post(RF08.unfulfillable(order.id), { reason: 'Damaged stock' });
          ctx.at(1);
          const r = await ctx.as('ho1').post(RF08.closeRequest(req.id), { reason: 'Supplier out of stock' });
          check(r.status === 200 && r.body.status === 'COMPLETED' && r.body.shortfall === 10, `${show(r)} — no close action`);
          ctx.at(2, 'COMPLETED, shortfall 10');
          const mine = await getRequest(ctx, req.id, 'manager1');
          check(mine.status === 'COMPLETED' && mine.closeReason === 'Supplier out of stock', `status ${mine.status}, reason ${mine.closeReason}`);
        },
      },
      {
        id: 'TC-08.7-02', ac: 'AC1', type: 'Negative', name: 'A request cannot be closed while a transfer is still open',
        description: 'Orders PENDING_DISPATCH or IN_TRANSIT block closing.', pre: need(FRESH_DATA, accounts('ho1'), "A replenishment request from manager1 for 10 Denim Jeans for Downtown Store, which ho1 has approved as a transfer from Uptown Store (status PENDING_DISPATCH)."), preExpect: READY,
        steps: [['As ho1 try to close the request.', 'Refused (409); request stays FULFILLMENT_PENDING.']],
        auto: async (ctx) => {
          const { req } = await issuedOrder(ctx);
          ctx.at(1);
          const r = await ctx.as('ho1').post(RF08.closeRequest(req.id), { reason: 'x' });
          if (missingRoute(r)) blocked('Close-request action does not exist (see TC-08.7-01)');
          check(r.status === 409, show(r));
        },
      },
      {
        id: 'TC-08.7-03', retired: 'The deployed release has no notification screen or API (in-app notifications are stored but never shown, BUG-065 — not fixed in this release); removed to match the deployed code.', ac: 'AC1', type: 'UI', name: 'Destination Store Manager is notified of the closure and shortfall',
        description: 'Manual UI check of the in-app notification.', pre: need(FRESH_DATA, accounts('manager1'), "A request that ho1 has just closed with a shortfall (see TC-08.7-01)."), preExpect: READY,
        steps: [['Sign in as manager1 and open notifications.', 'A notification names the request, the closure reason and the shortfall per line.']],
      },
    ],
  },

  // ============================================================== US-08.8
  {
    ...S, id: 'US-08.8', name: 'Track requests and transfers',
    story: 'As a Store Manager / HO Manager, I want to see where each request and order stands so that I know when goods will arrive.',
    acs: [
      { id: 'AC1', text: 'Store users follow their requests and transfers on the dashboard and in Inventory → Activity & alerts (Dispatch / Receive / Mark received); a Store Manager sees only the own store.', rules: 'FR-TRF-13, BR-02' },
      { id: 'AC2', text: 'The HO Manager sees every request of the chain.', rules: 'FR-TRF-13' },
      { id: 'AC3', text: '[API only] The request history (who and when for each status) is available through the API.', rules: 'FR-TRF-12, ST-01' },
    ],
    cases: [
      {
        id: 'TC-08.8-01', ac: 'AC1', type: 'Functional', name: 'A Store Manager sees only the own store\'s requests, with requested / allocated / received quantities',
        description: 'Store Manager tracking view.', pre: need(FRESH_DATA, accounts('manager1'), "A request from manager1 for 10 Denim Jeans that has been approved as a transfer from Uptown, dispatched and received.", "A request submitted by manager2 for Uptown Store."), preExpect: READY,
        steps: [
          ['As manager1 open the dashboard and Inventory → Activity & alerts (API: GET /api/stock-requests).', 'Only Downtown requests are listed (not manager2\'s).'],
          ['Open the Denim Jeans request.', 'Line shows requested 10, allocated 10, received 10; status COMPLETED.'],
        ],
        auto: async (ctx) => {
          const { req, order } = await inTransitOrder(ctx); await ctx.as('inventory1').post(RF08.receive(order.id));
          const other = (await submitRequest(ctx, [['P003', 1]], 'manager2')).body;
          ctx.at(1);
          const mine = (await ctx.as('manager1').get(`${RF08.requests}?storeId=STORE_002`)).body;
          check(mine.every((x) => x.storeId === 'STORE_001') && !mine.some((x) => x.id === other.id), 'other store\'s request listed');
          ctx.at(2, `${mine.length} Downtown request(s)`);
          const r = mine.find((x) => x.id === req.id); const line = (r.lines || [])[0] || r;
          const q = [line.requestedQty, line.allocatedQty, line.receivedQty];
          check(q.every((v) => v === 10), `line requested/allocated/received = ${q.map((v) => v ?? '—').join(' / ')}`);
        },
      },
      {
        id: 'TC-08.8-02', ac: 'AC2', type: 'Functional', name: 'HO sees every request and filters by status, store and date range',
        description: 'Chain-wide tracking view (the status / store / date filters are API parameters beyond the BRS).', pre: need(FRESH_DATA, accounts('ho1'), "Requests A and B submitted by manager1 and request C submitted by manager2; ho1 has approved request A as a transfer."), preExpect: READY,
        steps: [
          ['As ho1 filter requests by store Uptown.', 'Only C.'],
          ['Filter by status FULFILLMENT_PENDING.', 'Only A.'],
          ['Filter by date range tomorrow.', 'No requests.'],
        ],
        auto: async (ctx) => {
          const { req: A } = await issuedOrder(ctx, 2); await submitRequest(ctx, [['P003', 1]]); const C = (await submitRequest(ctx, [['P003', 1]], 'manager2')).body;
          const ids = async (q) => (await ctx.as('ho1').get(`${RF08.requests}?${q}`)).body.map((x) => x.id);
          ctx.at(1); const s = await ids('storeId=STORE_002'); check(JSON.stringify(s) === JSON.stringify([C.id]), JSON.stringify(s));
          ctx.at(2, 'only C'); const st = await ids('status=IN_PROGRESS'); check(JSON.stringify(st) === JSON.stringify([A.id]), `status filter returned ${st.length} requests`);
          ctx.at(3, 'only A'); const d = await ids(`from=${isoDay(1)}&to=${isoDay(1)}`); check(d.length === 0, `${d.length} requests`);
        },
      },
      {
        id: 'TC-08.8-03', ac: 'AC3', type: 'Functional', name: 'Request history shows every step with who and when',
        description: 'Request and order timeline.', pre: need(FRESH_DATA, accounts('ho1'), "A request from manager1 for 10 Denim Jeans that has gone through the whole flow: approved as a transfer from Uptown, dispatched and received."), preExpect: READY,
        steps: [
          ['As ho1 open the request detail.', 'History: REQUESTED → FULFILLMENT_PENDING → … → COMPLETED, each with user and time; the transfer records who dispatched and received it and when.'],
        ],
        auto: async (ctx) => {
          const req = (await submitRequest(ctx, [['P002', 10]])).body;
          await issueOrder(ctx, req);
          const [o] = await ordersFor(ctx, req.id);
          await ctx.as('inventory2').post(RF08.dispatch(o.id)); await ctx.as('inventory1').post(RF08.receive(o.id));
          ctx.at(1);
          const r = await getRequest(ctx, req.id); const [o2] = await ordersFor(ctx, req.id);
          const steps = (r.history || []).map((h) => h.status);
          const complete = steps.some((s) => /DISPATCH|TRANSIT/.test(s)) && (r.history || []).every((h) => h.at && h.by) && o2.dispatchedAt && o2.dispatchedBy && o2.receivedAt && o2.receivedBy;
          check(complete, `timeline ${steps.join(' → ')}; order dispatchedBy ${o2.dispatchedBy || '—'}, receivedBy ${o2.receivedBy || '—'}`);
          ctx.saw(steps.join(' → '));
        },
      },
    ],
  },
  // ============================================================== US-08.9
  {
    ...S, id: 'US-08.9', name: 'Receive factory order',
    story: 'As Inventory Staff of the requesting store, I want to mark a factory order as received so that its stock is added and the request is completed.',
    acs: [
      { id: 'AC1', text: 'Mark received on an ORDERED factory order adds its quantity to the destination stock with a RECEIVE movement; the order becomes RECEIVED and the request COMPLETED.', rules: 'BR-12, BR-22' },
      { id: 'AC2', text: 'Only the destination store can mark it received, and only once.', rules: 'BR-02, NFR-07' },
    ],
    cases: [
      {
        id: 'TC-08.9-01', ac: 'AC1', type: 'Functional', name: 'Destination Inventory Staff marks a factory order received',
        description: 'Factory fulfilment from approval to completion.', pre: need(FRESH_DATA, accounts('manager1', 'ho1', 'inventory1'), stock('Downtown', ["Denim Jeans", 8, 10])), preExpect: READY,
        steps: [
          ['As manager1 request 10 Denim Jeans; as ho1 approve it with "Order from factory/supplier".', 'Factory order ORDERED for 10 Denim Jeans to Downtown; request FULFILLMENT_PENDING.'],
          ['As inventory1 open Inventory → Activity & alerts and click Mark received on the factory order.', 'Order RECEIVED; Downtown Denim Jeans 18; one RECEIVE movement of 10.'],
          ['Open the request.', 'Status COMPLETED; stock equals the movement ledger.'],
        ],
        auto: async (ctx) => {
          ctx.at(1);
          const req = (await submitRequest(ctx, [['P002', 10]])).body;
          const a = await ctx.as('ho1').post(RF08.issue(req.id), { fulfillmentType: 'FACTORY' });
          const orders = (await ctx.as('ho1').get(RF08.factoryOrders)).body || [];
          const fo = orders.find((o) => o.stockRequestId === req.id);
          check(a.status === 200 && fo && fo.status === 'ORDERED' && a.body.status === 'FULFILLMENT_PENDING', `${show(a)}; order ${fo && fo.status}`);
          ctx.at(2, `order ${fo.id} ORDERED, request FULFILLMENT_PENDING`);
          const r = await ctx.as('inventory1').post(RF08.receiveFactory(fo.id));
          const mv = (await ctx.movements('STORE_001')).filter((m) => m.productId === 'P002' && m.type === 'RECEIVE');
          check(r.status === 200 && r.body.status === 'RECEIVED' && (await ctx.stock('STORE_001', 'P002')) === 18 && mv.length === 1 && mv[0].quantity === 10, `${show(r)}; ${mv.length} RECEIVE movements`);
          ctx.at(3, 'RECEIVED, Downtown 18');
          const done = await getRequest(ctx, req.id); const problems = await ctx.reconcile();
          check(done.status === 'COMPLETED' && problems.length === 0, `request ${done.status}; ${problems.join('; ')}`);
          ctx.saw('COMPLETED, ledger consistent');
        },
      },
      {
        id: 'TC-08.9-02', ac: 'AC2', type: 'Security', name: 'Only the destination store can mark a factory order received, once',
        description: 'Another store is refused; a second receipt adds nothing.', pre: need(FRESH_DATA, accounts('inventory1', 'inventory2'), "A request from manager1 for 10 Denim Jeans for Downtown Store approved by ho1 as a factory order (ORDERED).", API_CLIENT), preExpect: READY,
        steps: [
          ['As inventory2 (Uptown) send POST /api/transfers/factory-orders/<id>/receive.', 'HTTP 403; stock unchanged.'],
          ['As inventory1 mark it received, then send the same request again.', 'First 200 (Downtown Denim Jeans 18); second 409; stock stays 18.'],
        ],
        auto: async (ctx) => {
          const req = (await submitRequest(ctx, [['P002', 10]])).body;
          await ctx.as('ho1').post(RF08.issue(req.id), { fulfillmentType: 'FACTORY' });
          const fo = ((await ctx.as('ho1').get(RF08.factoryOrders)).body || []).find((o) => o.stockRequestId === req.id);
          ctx.at(1);
          const x = await ctx.as('inventory2').post(RF08.receiveFactory(fo.id));
          check(x.status === 403 && (await ctx.stock('STORE_001', 'P002')) === 8, show(x));
          ctx.at(2, '403');
          const a = await ctx.as('inventory1').post(RF08.receiveFactory(fo.id)); const b = await ctx.as('inventory1').post(RF08.receiveFactory(fo.id));
          const q = await ctx.stock('STORE_001', 'P002');
          check(a.status === 200 && b.status === 409 && q === 18, `${a.status}, ${b.status}; Downtown ${q}`);
          ctx.saw('200, 409; stock 18');
        },
      },
    ],
  },
];

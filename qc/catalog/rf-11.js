'use strict';
// PBI RF-11 — Testing and release · Sprint 6 ticket US-11.1 "End-to-end regression testing".
// The regression run itself re-executes every active test case of RF-06 … RF-10; the scenarios below
// add the cross-module flows that no single user story covers. Acceptance criteria are QC-defined.
const { check, show } = require('../lib/harness');
const {
  need, FRESH_DATA, accounts, stock, API_CLIENT, PROMO_ON, READY, history, RF08, nReq, nOrd,
  submitRequest, getRequest, issueOrder, ordersFor, PROMO, createPromo, endEarly, promoById, sellWithCode,
  REPORT, salesReport, isoDay,
} = require('./common');

const QC_DEFINED = 'QC-defined end-to-end scenario for the release regression (US-11.1).';
const today = () => isoDay(0);
const sum = (rows, f) => rows.reduce((a, r) => a + f(r), 0);
const todaysHistory = async (ctx, user, storeId) => {
  const r = await history(ctx, user, `${storeId ? `storeId=${storeId}&` : ''}from=${today()}&to=${today()}&limit=100`);
  return (r.body && r.body.transactions) || [];
};
const chainQty = async (ctx, productId) => (await ctx.stock('STORE_001', productId)) + (await ctx.stock('STORE_002', productId));

module.exports = [{
  pbi: 'RF-11', sprint: 'S6', backlog: 'US-11.1', id: 'US-11.1', name: 'End-to-end regression testing',
  story: 'As the QC team, I want to re-run every test case and the main business flows end to end on the release build so that a regression in any module is caught before release. (QC-defined acceptance criteria.)',
  acs: [
    { id: 'AC1', text: 'Store sales day: goods received, sold, and the same figures appear in stock, stock card, sales history, sales report and audit log.', rules: 'BR-07, BR-12, FR-POS-06, FR-RPT-01, FR-AUD-01' },
    { id: 'AC2', text: 'Promotion lifecycle: a promotion is created, applied at checkout, ended; receipts keep their discount and the report splits gross, discount and net correctly.', rules: 'D-02, BR-17, FR-PRM-01…03, FR-RPT-01' },
    { id: 'AC3', text: 'Replenishment happy path: request → HO approval → dispatch → receipt → request COMPLETED, with stock conserved and reflected in the transfer report and timeline.', rules: 'D-06, BR-12, BR-22, FR-TRF-01…11' },
    { id: 'AC4', text: 'Replenishment exception path: an unfulfillable order and a close with shortfall leave stock untouched and are reported and audited.', rules: 'D-06, US-08.5, US-08.7, FR-RPT-04' },
    { id: 'AC5', text: 'Role and store scope across modules: every role can do its own work and is refused elsewhere; every refusal is audited.', rules: '§2.2, BR-02, BR-09, FR-ACC-04' },
    { id: 'AC6', text: 'Persistence: completed sales, stock, open transfers, promotion state and the audit log survive an application restart, and work continues from there.', rules: 'NFR-07, BR-12, BR-18' },
  ],
  cases: [
    // ------------------------------------------------------------------ AC1
    {
      id: 'TC-11.1-01', ac: 'AC1', type: 'E2E', name: 'Store sales day: goods receipt → sales → stock → history → report → audit',
      description: 'One business day at Downtown Store checked across every module that shows it.', notes: QC_DEFINED,
      pre: need(FRESH_DATA, accounts('inventory1', 'cashier1', 'manager1', 'ho1'), stock('Downtown', ['Classic T-Shirt', 40], ['Baseball Cap', 50]), 'No promotion code is entered at checkout.'), preExpect: READY,
      steps: [
        ['As inventory1 receive 20 Classic T-Shirts at Downtown (note "QC Supplier, PO-1").', 'T-Shirt on-hand 60.'],
        ['As cashier1 sell 3 Classic T-Shirts (Cash, tendered 50), then 1 Baseball Cap (Card).', 'Two receipts: total 45 with change 5, and total 12.'],
        ['As manager1 open Inventory and the stock card of both products.', 'T-Shirt 57 (RECEIVE +20, SALE −3), Cap 49 (SALE −1); stock equals the movement ledger.'],
        ['As manager1 open Sales history for today.', '2 receipts, 57 in total.'],
        ['As manager1 open the sales report and best sellers for today.', 'Receipts 2, net revenue 57, average 28.5; Classic T-Shirt is first with 3 units.'],
        ['As ho1 open the Audit Log.', 'Entries for the goods receipt (inventory1) and both sales (cashier1), store Downtown.'],
      ],
      auto: async (ctx) => {
        ctx.at(1);
        const g = await ctx.as('inventory1').post('/api/inventory/add-stock', { productId: 'P001', quantity: 20, note: 'QC Supplier, PO-1' });
        check(g.status === 200 && g.body.quantity === 60, show(g));
        ctx.at(2, 'T-Shirt 60');
        const a = await ctx.checkout([['P001', 3]], { paymentMethod: 'CASH', amountTendered: 50 });
        const b = await ctx.checkout([['P005', 1]], { paymentMethod: 'CARD' });
        check(a.status === 201 && a.body.receipt.total === 45 && a.body.receipt.change === 5 && b.status === 201 && b.body.receipt.total === 12, `${show(a)}; ${show(b)}`);
        ctx.at(3, `${a.body.receipt.receiptNo} 45 (change 5), ${b.body.receipt.receiptNo} 12`);
        const t = await ctx.stock('STORE_001', 'P001'); const c = await ctx.stock('STORE_001', 'P005');
        const moves = (await ctx.movements('STORE_001')).filter((m) => ['P001', 'P005'].includes(m.productId) && m.type !== 'OPENING');
        const problems = await ctx.reconcile();
        check(t === 57 && c === 49 && problems.length === 0, `T-Shirt ${t}, Cap ${c}; ${problems.join('; ')}`);
        check(moves.some((m) => m.type === 'RECEIVE' && m.quantity === 20) && moves.filter((m) => m.type === 'SALE').length === 2, `movements ${moves.map((m) => `${m.type} ${m.quantity}`).join(', ')}`);
        ctx.at(4, 'T-Shirt 57, Cap 49, ledger consistent');
        const h = await todaysHistory(ctx, 'manager1');
        check(h.length === 2 && sum(h, (s) => s.total) === 57, `${h.length} receipts, ${sum(h, (s) => s.total)}`);
        ctx.at(5, '2 receipts, 57');
        const rep = (await salesReport(ctx, 'manager1', `from=${today()}&to=${today()}`)).data;
        const best = (await ctx.as('manager1').get(`${REPORT.bestSellers}?from=${today()}&to=${today()}`)).body || [];
        check(rep.receiptCount === 2 && rep.netRevenue === 57 && rep.averageReceiptValue === 28.5, `report ${rep.receiptCount} / ${rep.netRevenue} / ${rep.averageReceiptValue}`);
        check(best[0] && best[0].productId === 'P001' && best[0].qty === 3, `best sellers ${JSON.stringify(best.slice(0, 2))}`);
        ctx.at(6, 'report 2 / 57 / 28.5; T-Shirt first');
        const log = await ctx.audit();
        const receipt = log.filter((x) => x.role === 'INVENTORY_STAFF' && x.storeId === 'STORE_001' && /STOCK|RECEIVE/.test(x.action));
        const sales = log.filter((x) => x.action === 'CHECKOUT_SALE' && x.role === 'CASHIER' && x.storeId === 'STORE_001');
        check(receipt.length >= 1 && sales.length === 2, `${receipt.length} goods-receipt entries, ${sales.length} sale entries`);
        ctx.saw('goods receipt and 2 sales audited');
      },
    },
    // ------------------------------------------------------------------ AC2
    {
      id: 'TC-11.1-02', ac: 'AC2', type: 'E2E', name: 'Promotion lifecycle: create → apply → end → receipts and report',
      description: 'Promotion set-up by HO, its effect at the till, and its trace in receipts and the sales report.', notes: QC_DEFINED,
      pre: need(FRESH_DATA, accounts('ho1', 'cashier1', 'manager1'), PROMO_ON), preExpect: READY,
      steps: [
        ['As ho1 end "Autumn 10% Off" early, then create "QC Flash 20%" (20 %) starting now and ending in 10 days.', '"Autumn 10% Off" Inactive; "QC Flash 20%" Active.'],
        ['As cashier1 sell 1 pair of Running Sneakers with "QC Flash 20%" (Card).', 'Discount 13, total 52.'],
        ['As ho1 end "QC Flash 20%" early; as cashier1 sell 1 pair of Running Sneakers again with the same code.', 'No discount: total 65.'],
        ['Open the first receipt in Sales history.', 'Still "QC Flash 20%", 20 %, discount 13, total 52.'],
        ['As manager1 open the sales report for today and compare with Sales history.', 'Receipts 2, gross 130, discount 13, net 117 — equal to the sum of the two receipts.'],
      ],
      auto: async (ctx) => {
        ctx.at(1);
        const e = await endEarly(ctx, PROMO.seed.id);
        const p = await createPromo(ctx, { name: 'QC Flash 20%', code: 'FLASH20', percent: 20, startAt: new Date(Date.now() - 60000).toISOString() });
        check(e.status === 200 && p.status === 201, `end: ${show(e)}; create: ${show(p)}`);
        const st = [(await promoById(ctx, PROMO.seed.id)).status, (await promoById(ctx, p.body.id)).status];
        check(st[0] === 'INACTIVE' && st[1] === 'ACTIVE', `statuses ${st.join(' / ')}`);
        ctx.at(2, `${st.join(' / ')}`);
        const a = (await sellWithCode(ctx, [['P003', 1]], 'FLASH20', { paymentMethod: 'CARD' })).body.receipt;
        check(a && a.discount === 13 && a.total === 52, `discount ${a && a.discount}, total ${a && a.total}`);
        ctx.at(3, 'discount 13, total 52');
        const e2 = await endEarly(ctx, p.body.id); check(e2.status === 200, show(e2));
        const b = (await sellWithCode(ctx, [['P003', 1]], 'FLASH20', { paymentMethod: 'CARD' })).body.receipt;
        check(b && b.discount === 0 && b.total === 65, `discount ${b && b.discount}, total ${b && b.total}`);
        ctx.at(4, 'total 65');
        const again = (await todaysHistory(ctx, 'cashier1')).find((s) => s.id === a.id) || {};
        check(again.promotionCode === 'FLASH20' && again.promotionPercent === 20 && again.discount === 13 && again.total === 52, `receipt now ${again.promotionCode} ${again.promotionPercent} % / ${again.discount} / ${again.total}`);
        ctx.at(5, 'unchanged');
        const rep = (await salesReport(ctx, 'manager1', `from=${today()}&to=${today()}`)).data;
        const h = await todaysHistory(ctx, 'manager1');
        check(rep.receiptCount === 2 && rep.grossRevenue === 130 && rep.totalDiscount === 13 && rep.netRevenue === 117 && sum(h, (s) => s.total) === 117,
          `report ${rep.receiptCount} / ${rep.grossRevenue} / ${rep.totalDiscount} / ${rep.netRevenue}; history ${sum(h, (s) => s.total)}`);
        ctx.saw('2 / 130 / 13 / 117 = history');
      },
    },
    // ------------------------------------------------------------------ AC3
    {
      id: 'TC-11.1-03', ac: 'AC3', type: 'E2E', name: 'Replenishment happy path from request to completed',
      description: 'Downtown runs low on Denim Jeans and is replenished from Uptown through HO.', notes: QC_DEFINED,
      pre: need(FRESH_DATA, accounts('manager1', 'ho1', 'inventory2', 'inventory1'), stock('Downtown', ['Denim Jeans', 8, 10]), stock('Uptown', ['Denim Jeans', 25, 10])), preExpect: READY,
      steps: [
        ['As manager1 request 10 Denim Jeans for Downtown.', 'Request REQUESTED; it is in the HO pending queue.'],
        ['As ho1 open the request, check availability and approve it as a transfer of 10 from Uptown.', 'Uptown is offered as a source; transfer PENDING_DISPATCH; request FULFILLMENT_PENDING.'],
        ['As inventory2 dispatch the transfer from Activity & alerts.', 'Transfer IN_TRANSIT; Uptown Denim Jeans 15.'],
        ['As inventory1 receive the transfer from Activity & alerts.', 'Transfer COMPLETED; Downtown Denim Jeans 18; request COMPLETED.'],
        ['As ho1 check chain-wide stock and the request timeline.', 'Chain total 33 (unchanged); stock equals the movement ledger; timeline shows requested → approved → dispatched → received with who and when.'],
        ['As ho1 open the transfer report.', 'Requests: 1 COMPLETED; Uptown → Downtown: 1 transfer COMPLETED; nothing stuck.'],
      ],
      auto: async (ctx) => {
        const chain = await chainQty(ctx, 'P002');
        ctx.at(1);
        const req = (await submitRequest(ctx, [['P002', 10]])).body;
        const queue = ((await ctx.as('ho1').get(`${RF08.requests}?queue=true`)).body || []).map((x) => x.id);
        check(nReq(req.status) === 'SUBMITTED' && queue.includes(req.id), `status ${req.status}, in queue ${queue.includes(req.id)}`);
        ctx.at(2, 'REQUESTED, in queue');
        const av = await ctx.as('ho1').get(RF08.availability(req.id));
        check(av.status === 200 && JSON.stringify(av.body).includes('STORE_002'), `availability ${show(av)}`);
        const iss = await issueOrder(ctx, req); check(iss.status === 200, show(iss));
        const [order] = await ordersFor(ctx, req.id);
        check(order && nOrd(order.status) === 'ISSUED' && nReq((await getRequest(ctx, req.id)).status) === 'IN_PROGRESS', `order ${order && order.status}`);
        ctx.at(3, 'PENDING_DISPATCH, FULFILLMENT_PENDING');
        const d = await ctx.as('inventory2').post(RF08.dispatch(order.id));
        check(d.status === 200 && nOrd(d.body.status) === 'IN_TRANSIT' && (await ctx.stock('STORE_002', 'P002')) === 15, show(d));
        ctx.at(4, 'IN_TRANSIT, Uptown 15');
        const r = await ctx.as('inventory1').post(RF08.receive(order.id));
        const done = await getRequest(ctx, req.id);
        check(r.status === 200 && nOrd(r.body.status) === 'RECEIVED' && (await ctx.stock('STORE_001', 'P002')) === 18 && nReq(done.status) === 'COMPLETED', `${show(r)}; request ${done.status}`);
        ctx.at(5, 'COMPLETED, Downtown 18, COMPLETED');
        const problems = await ctx.reconcile();
        const steps = (done.history || []).map((h) => h.status);
        check((await chainQty(ctx, 'P002')) === chain && problems.length === 0, `chain ${await chainQty(ctx, 'P002')} (was ${chain}); ${problems.join('; ')}`);
        check(steps.some((s) => /DISPATCH|TRANSIT/.test(s)) && (done.history || []).every((h) => h.at && h.by), `timeline ${steps.join(' → ')}`);
        ctx.at(6, `chain ${chain}; ${steps.join(' → ')}`);
        const rep = (await ctx.as('ho1').get(REPORT.transfers)).body;
        const pair = (rep.ordersByStorePair || []).find((x) => x.sourceStoreId === 'STORE_002' && x.destinationStoreId === 'STORE_001') || { byStatus: {} };
        const received = Object.entries(pair.byStatus).filter(([k]) => nOrd(k) === 'RECEIVED').reduce((a, [, v]) => a + v, 0);
        const completed = Object.entries(rep.requestsByStatus || {}).filter(([k]) => nReq(k) === 'COMPLETED').reduce((a, [, v]) => a + v, 0);
        const stuck = Object.values(rep.stuck || {}).flat().length;
        check(completed === 1 && received === 1 && stuck === 0, `report: ${completed} completed requests, ${received} received orders, ${stuck} stuck`);
        ctx.saw('1 COMPLETED, 1 COMPLETED, nothing stuck');
      },
    },
    // ------------------------------------------------------------------ AC4
    {
      id: 'TC-11.1-04', ac: 'AC4', type: 'E2E', name: 'Replenishment exception path: unfulfillable order, then close with shortfall',
      description: 'The source cannot supply; HO closes the request. Stock never moves.', notes: QC_DEFINED,
      pre: need(FRESH_DATA, accounts('manager1', 'ho1', 'manager2'), stock('Downtown', ['Rain Jacket', 3, 5]), stock('Uptown', ['Rain Jacket', 18, 5])), preExpect: READY,
      steps: [
        ['As manager1 request 10 Rain Jackets; as ho1 approve it as a transfer of 10 from Uptown.', 'Transfer PENDING_DISPATCH.'],
        ['As manager2 report the transfer unfulfillable with reason "Damaged stock" (POST /api/transfers/<id>/unfulfillable).', 'Transfer UNFULFILLABLE; the 10 are open again on the request.'],
        ['As ho1 close the request with reason "No stock in chain".', 'Request COMPLETED with shortfall 10.'],
        ['Check Rain Jacket stock and movements in both stores.', 'Downtown 3, Uptown 18; no transfer movements; stock equals the movement ledger.'],
        ['As ho1 open the transfer report and the Audit Log.', 'Uptown → Downtown: 1 order UNFULFILLABLE; audit entries for the unfulfillable report and the close.'],
      ],
      auto: async (ctx) => {
        ctx.at(1);
        const req = (await submitRequest(ctx, [['P004', 10]])).body;
        const iss = await issueOrder(ctx, req); check(iss.status === 200, show(iss));
        const [order] = await ordersFor(ctx, req.id);
        check(order && nOrd(order.status) === 'ISSUED', `order ${order && order.status}`);
        ctx.at(2, 'PENDING_DISPATCH');
        const u = await ctx.as('manager2').post(RF08.unfulfillable(order.id), { reason: 'Damaged stock' });
        const open = await getRequest(ctx, req.id);
        check(u.status === 200 && u.body.status === 'UNFULFILLABLE' && (open.allocatedQty || 0) === 0, `${show(u)}; allocated ${open.allocatedQty}`);
        ctx.at(3, 'UNFULFILLABLE, 10 open');
        const c = await ctx.as('ho1').post(RF08.closeRequest(req.id), { reason: 'No stock in chain' });
        check(c.status === 200 && c.body.status === 'COMPLETED' && c.body.shortfall === 10, show(c));
        ctx.at(4, 'COMPLETED, shortfall 10');
        const dq = await ctx.stock('STORE_001', 'P004'); const uq = await ctx.stock('STORE_002', 'P004');
        const tm = [...await ctx.movements('STORE_001'), ...await ctx.movements('STORE_002')].filter((m) => m.productId === 'P004' && /TRANSFER/.test(m.type));
        const problems = await ctx.reconcile();
        check(dq === 3 && uq === 18 && tm.length === 0 && problems.length === 0, `Downtown ${dq}, Uptown ${uq}, ${tm.length} transfer movements; ${problems.join('; ')}`);
        ctx.at(5, 'Downtown 3, Uptown 18, no transfer movements');
        const rep = (await ctx.as('ho1').get(REPORT.transfers)).body;
        const pair = (rep.ordersByStorePair || []).find((x) => x.sourceStoreId === 'STORE_002' && x.destinationStoreId === 'STORE_001') || { byStatus: {} };
        const log = await ctx.audit();
        check(pair.byStatus.UNFULFILLABLE === 1 && log.some((x) => /UNFULFILLABLE/.test(x.action)) && log.some((x) => x.action === 'CLOSE_STOCK_REQUEST'),
          `report ${JSON.stringify(pair.byStatus)}; audit unfulfillable ${log.some((x) => /UNFULFILLABLE/.test(x.action))}, close ${log.some((x) => x.action === 'CLOSE_STOCK_REQUEST')}`);
        ctx.saw('1 UNFULFILLABLE; both actions audited');
      },
    },
    // ------------------------------------------------------------------ AC5
    {
      id: 'TC-11.1-05', ac: 'AC5', type: 'E2E', name: 'Every role works in its own area, is refused elsewhere, and refusals are audited',
      description: 'A cross-module permission and store-scope sweep with one allowed and several refused actions per role.', notes: QC_DEFINED,
      pre: need(FRESH_DATA, accounts('cashier1', 'inventory1', 'manager1', 'admin1', 'ho1'), API_CLIENT), preExpect: READY,
      steps: [
        ['As cashier1: sell 1 Baseball Cap; then open the sales report, the Audit Log, Uptown sales history (storeId=STORE_002) and Inventory.', 'Sale completes; the other four are refused (403).'],
        ['As inventory1: receive 1 Classic T-Shirt; then try a checkout, a replenishment request and Sales history.', 'Goods receipt saved; the other three are refused (403).'],
        ['As manager1: open the own-store sales report; then try the Uptown report (storeId=STORE_002), creating a promotion and changing the price of Classic T-Shirt.', 'Own report shown; the other three are refused (403); the price is unchanged.'],
        ['As admin1: open Users; then try Sales history and Inventory of Downtown.', 'Users shown; the other two are refused (403).'],
        ['As ho1 open the Audit Log.', 'One DENIED entry for each of the 12 refused requests, with user and role.'],
      ],
      auto: async (ctx) => {
        const before = (await ctx.audit()).filter((x) => x.result === 'DENIED').length;
        const refused = [];
        const expect = async (user, method, path, body, want) => {
          const c = ctx.as(user); const r = await (method === 'GET' ? c.get(path) : method === 'PUT' ? c.put(path, body) : c.post(path, body));
          const ok = Array.isArray(want) ? want.includes(r.status) : r.status === want;
          if (want === 403) refused.push(`${user} ${method} ${path}`);
          return ok ? null : `${user} ${method} ${path} → ${r.status} (expected ${want})`;
        };
        const run = async (list) => (await Promise.all(list.map((x) => expect(...x)))).filter(Boolean);
        ctx.at(1);
        let bad = await run([
          ['cashier1', 'POST', '/api/checkout', { items: [{ productId: 'P005', quantity: 1 }], paymentMethod: 'CARD' }, 201],
          ['cashier1', 'GET', REPORT.sales, null, 403], ['cashier1', 'GET', REPORT.audit, null, 403],
          ['cashier1', 'GET', '/api/sales/history?storeId=STORE_002', null, 403], ['cashier1', 'GET', '/api/inventory', null, 403],
        ]);
        check(bad.length === 0, bad.join('; '));
        ctx.at(2, 'sale OK, 4 × 403');
        bad = await run([
          ['inventory1', 'POST', '/api/inventory/add-stock', { productId: 'P001', quantity: 1 }, 200],
          ['inventory1', 'POST', '/api/checkout', { items: [{ productId: 'P005', quantity: 1 }], paymentMethod: 'CARD' }, 403],
          ['inventory1', 'POST', RF08.requests, { productId: 'P002', quantity: 5 }, 403], ['inventory1', 'GET', '/api/sales/history', null, 403],
        ]);
        check(bad.length === 0, bad.join('; '));
        ctx.at(3, 'goods receipt OK, 3 × 403');
        bad = await run([
          ['manager1', 'GET', REPORT.sales, null, 200], ['manager1', 'GET', `${REPORT.sales}?storeId=STORE_002`, null, 403],
          ['manager1', 'POST', PROMO.list, { name: 'X', code: 'X', type: 'PERCENT', value: 5 }, 403], ['manager1', 'PUT', '/api/products/P001', { price: 99 }, 403],
        ]);
        const price = ((await ctx.as('ho1').get('/api/products')).body || []).find((p) => p.id === 'P001');
        check(bad.length === 0 && price && price.price === 15, `${bad.join('; ')}${price && price.price !== 15 ? `; T-Shirt price ${price.price}` : ''}`);
        ctx.at(4, 'own report OK, 3 × 403, price 15');
        bad = await run([
          ['admin1', 'GET', '/api/users', null, 200], ['admin1', 'GET', '/api/sales/history?storeId=STORE_001', null, 403],
          ['admin1', 'GET', '/api/inventory?storeId=STORE_001', null, 403],
        ]);
        check(bad.length === 0, bad.join('; '));
        ctx.at(5, 'users OK, 2 × 403');
        const denied = (await ctx.audit()).filter((x) => x.result === 'DENIED').length - before;
        check(denied >= refused.length, `${denied} DENIED entries for ${refused.length} refused requests`);
        ctx.saw(`${denied} DENIED entries for ${refused.length} refusals`);
      },
    },
    // ------------------------------------------------------------------ AC6
    {
      id: 'TC-11.1-06', ac: 'AC6', type: 'E2E', name: 'Work in progress survives a restart and continues consistently',
      description: 'A sale, a goods receipt, an order in transit and an ended promotion are still there after a restart; the order can then be received.', notes: QC_DEFINED,
      pre: need(FRESH_DATA, accounts('cashier1', 'inventory1', 'manager1', 'ho1', 'inventory2'), PROMO_ON), preExpect: READY,
      steps: [
        ['As cashier1 sell 1 Baseball Cap (Card); as inventory1 receive 5 Classic T-Shirts; as manager1 request 10 Denim Jeans, ho1 approves it as a transfer from Uptown and inventory2 dispatches it; as ho1 end "Autumn 10% Off" early.', 'Receipt created; T-Shirt 45; order IN_TRANSIT; promotion Inactive.'],
        ['Restart the application (stop and npm start, keeping data/retailflow.db) and sign in again.', 'The application starts with the same data.'],
        ['Check the receipt, stock, order, promotion and Audit Log.', 'Receipt identical; Downtown T-Shirt 45 and Cap 49, Uptown Denim Jeans 15; order IN_TRANSIT; promotion Inactive; no audit entry lost.'],
        ['As inventory1 receive the order.', 'Downtown Denim Jeans 18; request COMPLETED; stock equals the movement ledger.'],
      ],
      auto: async (ctx) => {
        ctx.at(1);
        const sale = (await ctx.checkout([['P005', 1]], { paymentMethod: 'CARD' })).body.receipt;
        await ctx.as('inventory1').post('/api/inventory/add-stock', { productId: 'P001', quantity: 5 });
        const req = (await submitRequest(ctx, [['P002', 10]])).body;
        await issueOrder(ctx, req);
        const [order] = await ordersFor(ctx, req.id);
        const d = await ctx.as('inventory2').post(RF08.dispatch(order.id));
        const e = await endEarly(ctx, PROMO.seed.id);
        check(sale && d.status === 200 && e.status === 200, `sale ${!!sale}, dispatch ${show(d)}, end ${show(e)}`);
        const log0 = (await ctx.audit()).map((x) => x.id);
        ctx.at(2, 'all done');
        await ctx.restart(); ctx.tokens = {};
        ctx.at(3, 'restarted');
        const s = (await todaysHistory(ctx, 'cashier1')).find((x) => x.id === sale.id);
        const { itemCount, ...stored } = s || {};
        const o = (await ordersFor(ctx, req.id))[0] || {};
        const promo = await promoById(ctx, PROMO.seed.id);
        const log1 = new Set((await ctx.audit()).map((x) => x.id));
        const state = {
          receipt: !!s && JSON.stringify(stored) === JSON.stringify(sale),
          'T-Shirt 45': (await ctx.stock('STORE_001', 'P001')) === 45, 'Cap 49': (await ctx.stock('STORE_001', 'P005')) === 49,
          'Uptown Denim 15': (await ctx.stock('STORE_002', 'P002')) === 15, 'order IN_TRANSIT': nOrd(o.status) === 'IN_TRANSIT',
          'promotion Inactive': promo && promo.status === 'INACTIVE', 'audit kept': log0.every((id) => log1.has(id)),
        };
        const lost = Object.keys(state).filter((k) => !state[k]);
        check(lost.length === 0, `after restart: ${lost.join(', ')} wrong`);
        ctx.at(4, 'all state kept');
        const r = await ctx.as('inventory1').post(RF08.receive(order.id));
        const done = await getRequest(ctx, req.id);
        const problems = await ctx.reconcile();
        check(r.status === 200 && (await ctx.stock('STORE_001', 'P002')) === 18 && nReq(done.status) === 'COMPLETED' && problems.length === 0, `${show(r)}; request ${done.status}; ${problems.join('; ')}`);
        ctx.saw('Downtown 18, COMPLETED, ledger consistent');
      },
    },
  ],
}];

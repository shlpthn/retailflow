# RetailFlow — User Guide

RetailFlow helps a retail chain sell at the counter, keep stock in every store, move stock between stores, run promotions and review results. What you see depends on your role.

For installation, see [INSTALL_GUIDE.md](INSTALL_GUIDE.md).

## 1. Getting started

### 1.1 Sign in

1. Open RetailFlow in your browser.
2. Enter your **Username** and **Password**, then click **Sign in**.
3. RetailFlow opens the first page for your role.

![Sign-in page](../screenshots/01_login.png)

### 1.2 Demo accounts

All demo accounts share the password listed in the *Default Demo Accounts* section of `README.md`.

| Username | Role | Store |
|---|---|---|
| `cashier1` | Cashier | Downtown Store |
| `inventory1` | Inventory Staff | Downtown Store |
| `inventory2` | Inventory Staff | Uptown Store |
| `manager1` | Store Manager | Downtown Store |
| `manager2` | Store Manager | Uptown Store |
| `ho1` | Head Office Manager | All stores |
| `admin1` | System Admin | Whole system |

### 1.3 Create an account

1. On the sign-in page, click **Create an account · Sign up**.
2. Enter **Full Name**, **Username** and **Password**.
3. Choose a **Role** (Cashier, Inventory Staff or Store Manager) and your **Store**.
4. Click **Sign up**, then sign in.

Head Office Manager and System Admin accounts can only be created inside the system.

![Sign-up page](../screenshots/02_signup.png)

### 1.4 Find your way around

- The **menu** on the left lists the pages your role can use. On a small screen, open it with the panel button at the top left.
- Head Office Managers choose a store with the **Store** selector at the top right on Sales, Inventory and Products.
- To sign out, use the button at the bottom of the menu.

### 1.5 What each role can use

| Role | Menu |
|---|---|
| Cashier | Checkout |
| Inventory Staff | Inventory, Products |
| Store Manager | Dashboard, Sales, Reports, Inventory, Products |
| Head Office Manager | Home, Stores, Sales, Reports, Inventory, Products, Promotions, Stock Requests, Users, Audit Log |
| System Admin | Users, Stores, Audit Log |

## 2. Cashier: sell at the counter

![Checkout page](../screenshots/03_checkout.png)

### 2.1 Make a sale

1. Add products to the cart:
   - click a product tile, or
   - scan or type a barcode in the box at the top and press **Enter**.
2. Change quantities with **−** and **+** in the cart. Adding the same product again increases its quantity. RetailFlow stops you at the stock available in your store.
3. Optional: enter a **Promotion code** (for example `SAVE10`) and a **Customer ID**. The discount appears in the **Order summary**.
4. Choose the payment method: **Cash**, **Card** or **Bank transfer / QR**.
5. For **Cash**, enter the **Amount tendered**. RetailFlow shows the **Change due**; the amount must cover the total.
6. Click **Complete checkout**.
7. The receipt opens with its receipt number. Click **Print Receipt** if needed.

If the total changes before payment finishes, for example because a promotion just ended, RetailFlow shows the new total and asks you to confirm again. If a product sold out meanwhile, it lists the products that are short and how many are left.

### 2.2 Look up receipts

Click the recent-receipts button on the Checkout page (**View recent checkout receipts**) to see today's sales for your store, then open a receipt from the list.

## 3. Inventory Staff: manage stock

![Inventory page](../screenshots/06_inventory.png)

The **Inventory** page shows every product in your store with its quantity and status: **OK**, **Low stock** or **Out of stock**. Use the search box to find a product by name or barcode.

### 3.1 Receive stock

1. Click **+ Add Stock**.
2. Choose the product and enter the quantity.
3. Confirm. The quantity increases and a movement is recorded.

### 3.2 Dispatch stock

1. Click **Dispatch Stock**.
2. Choose the product and quantity, then confirm. You cannot dispatch more than you have.

### 3.3 Transfers between stores

The **Activity & alerts** panel lists transfers for your store:

- **Dispatch** on an outgoing transfer: click it when the goods leave your store. Your stock decreases.
- **Receive** on an incoming transfer: click it when the goods arrive. Your stock increases. A transfer can be received only once.
- **Mark received** on a factory order: click it when the supplier's delivery arrives.

### 3.4 Stock history

- **Movements:** every change to stock in your store.
- **Restocks:** deliveries and incoming transfers only.

### 3.5 Products

The **Products** page lists the product catalogue with barcodes and prices (view only).

## 4. Store Manager: run your store

### 4.1 Dashboard and sales

- **Dashboard:** today's sales, total revenue, transactions, sales trend, low-stock products and pending stock requests.
- **Sales:** revenue figures, top-selling products and recent transactions. Click **Receipt** to open one.

![Store dashboard](../screenshots/05_store_dashboard.png)

### 4.2 Sales report

1. Open **Reports**.
2. Choose the **From** and **To** dates. The default is the last 7 days.
3. Choose **Group by**: **Day**, **Week** or **Month**.

The page shows the number of receipts, gross revenue, total discount, net revenue and average receipt value, followed by a breakdown by period. A Store Manager sees only their own store.

### 4.3 Request stock from Head Office

1. Open **Inventory**.
2. Either click **Request Stock**, or click **Request** next to a low-stock alert to pre-select that product.
3. Choose the product and quantity, add a note if useful, and click **Send request**.

Head Office reviews the request (section 5.3). Follow its status in the **Activity & alerts** panel.

### 4.4 Transfers

Store Managers can also **Dispatch** and **Receive** transfers for their store, as described in section 3.3.

## 5. Head Office Manager: run the chain

### 5.1 Home and stores

- **Home:** revenue and transactions for the whole chain, with each store's figures. Click **Open dashboard** to see one store.
- **Stores:** list, add (**+ New store**) or delete stores. Deleting a store permanently removes it and its stock and unassigns its staff.

![Organization overview](../screenshots/04_home_dashboard.png)

### 5.2 Sales and reports

- **Sales:** choose a store with the selector at the top right.
- **Reports:** same as section 4.2, plus a **Store** filter: **All stores** or one store.

### 5.3 Review stock requests

![Stock requests page](../screenshots/09_stock_requests.png)

1. Open **Stock Requests**. The table shows each request, the requesting store and its status.
2. To approve, click **Approve** and choose the fulfilment source:
   - **Transfer from another store:** choose the **Source store**. That store then dispatches the goods.
   - **Order from factory/supplier:** the requesting store marks the order received when it arrives.
3. To reject, click **Reject** and enter a reason (required).

### 5.4 Products

On **Products**: add a product with **+ New product** (use **Generate barcode** if it has none), **Edit** a product, or delete it.

![Products page](../screenshots/07_products.png)

### 5.5 Promotions

![Promotions page](../screenshots/10_promotions.png)

1. Open **Promotions** and click **+ New promotion**.
2. Enter a **Name**, a **Code** and a percentage discount from 1 to 100.
3. Choose **Valid from** and **Valid to**, then click **Create**.

Rules:

- A promotion applies to all products in every store.
- Periods cannot overlap with another scheduled or active promotion. The sample promotion `SAVE10` covers 2026, so end it first or choose dates outside 2026.
- The **Status** column shows **Active**, **Scheduled**, **Expired** or **Inactive**.
- **End early** stops an active or scheduled promotion.
- A promotion already used on a receipt cannot be deleted.

Cashiers apply a promotion by entering its code at checkout.

### 5.6 Users

1. Open **Users** and click **+ New user**.
2. Enter **Name**, **Username**, **Password** and **Role**. For store roles, choose the **Store**.
3. Click **Create**.

Use **Disable** to block an account and **Enable** to restore it. Head Office Managers cannot create Head Office Manager or System Admin accounts.

![Users page](../screenshots/12_users.png)

### 5.7 Audit log

**Audit Log** lists who did what and when, including sign-ins and refused requests. Type in the filter box to search by user, action or resource.

![Audit log](../screenshots/14_audit.png)

## 6. System Admin: administer the system

- **Users:** create, disable and enable accounts of any role (section 5.6).
- **Stores:** add and delete stores (section 5.1).
- **Audit Log:** shows administration actions such as sign-ins, user changes and store changes.
- **Roles & Permissions:** open `#/roles` after the site address (for example `http://localhost:3000/#/roles`). Tick or untick a permission to change what a role can do. Changes apply immediately but return to the defaults when the server restarts.

![Roles and permissions](../screenshots/13_roles.png)

## 7. Common messages

| Message | Meaning |
|---|---|
| Invalid credentials | Wrong username or password, or the account is disabled |
| Access restricted | Your role cannot open that page |
| Insufficient stock | Not enough stock for the quantity requested |
| Amount tendered must cover the total | The cash received is less than the total |
| Overlaps the promotion … | Another promotion already covers those dates |
| A reason is required | Enter a reason before rejecting or cancelling |

## 8. Demo environment notes

On the free hosted demo, the data returns to the sample data whenever the server sleeps or restarts. Sales and changes you make may disappear. Enter fake data only.

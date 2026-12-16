# MedLife Pharmacy: Pharmacy Management Information System (PMIS)

Endterm group project for **Business Fundamentals for Information Systems** (4 members).
A pharmacy website prototype with an online SQLite database (Turso) or a local file.

## 1. Business Problem

- Difficulty tracking medicine inventory.
- Shortages of popular medicines.
- Risk of medicines expiring before being sold.
- Time-consuming manual sales and inventory management.
- Lack of data for informed business decisions.

## 2. Features

- **Medicine management:** add, update, view and delete medicines.
- **Sales:** register purchases; stock is reduced automatically in one all-or-nothing transaction.
- **Inventory alerts:** low stock and approaching expiry dates.
- **Reports:** daily sales (managers see all days, pharmacists see today).
- **Planned:** BI dashboard and AI demand forecasting.

## 3. How to Run

### Option A: no installation (recommended)
Double-click **`MedLife.html`**. It opens in your browser (Chrome, Edge, Firefox or Safari) and works right away: no Node.js, no server, no internet needed.

- Your data (stock, sales, pickup lists) is saved inside that browser on that computer.
- It is not shared between computers or between different browsers. Clearing the browser's site data resets it to the starting data.
- To reset manually: open the browser console on the page and run `localStorage.removeItem('medlife_db_v1')`, then reload.
- Staff page: add `#staff` to the address, or click "Log in" on the page.

### Option B: with the Node.js server and SQLite database
Needs Node.js **22.13 or newer** (https://nodejs.org). Data is then stored in `data/medlife.db`, shared by everyone who uses that server.

- **Windows:** double-click `start.bat`
- **Mac:** double-click `start.command` (or `sh start.sh`)
- **Linux:** `sh start.sh`
- **Any system:** `node server.js` or `npm start`

Then open http://localhost:3000. If a `runtime/` folder with a bundled Node.js exists, the start files use it; otherwise they use the Node.js installed on your computer.

Troubleshooting (Option B):
- "Node.js is not installed" / "needs Node.js 22.13 or newer": install or update Node.js (`node -v` shows your version), or just use Option A.
- "Port 3000 is already in use": use another port, e.g. `PORT=3001 node server.js`.

### Online database (Turso)
Used by Option B only. `MedLife.html` (Option A) always keeps data in the browser.

1. Sign up at https://turso.tech and create a database (for example `medlife`).
2. Copy the database URL (`libsql://...`) and create a read and write token.
3. Copy `.env.example` to `.env` and paste both values.
4. Start the server. The console must say `Database: online (Turso)`.

On the first start an empty online database gets the data from `data/medlife.db`.
Never commit `.env` or send it to anyone outside the team: the token gives full access to the data.

## 4. Logins

| Email | Role |
|---|---|
| manager@kbtu.kz | Manager |
| staff1@kbtu.kz to staff4@kbtu.kz | Pharmacist |

Password for all five: `medlife12345`

Managers also see Reports and can delete medicines. Pharmacists can sell, edit stock and record deliveries.

## 5. Database (Option B): `data/medlife.db`

- `accounts`: email, role, salted password hash
- `meds`: medicines and current stock
- `carts`: each user's pickup list
- `sales` and `sale_lines`: completed sales, used for reports

To reset to the starting data, stop the server and delete `data/medlife.db`; a fresh one is created on the next start.

## 6. Useful commands

- Change a password: `node server.js setpw manager@kbtu.kz NewPassword123`
- Other port: `PORT=3001`. Allow other devices: `HOST=0.0.0.0` (plain HTTP, trusted networks only).

## 7. Files

- `MedLife.html`: standalone version, everything in one file (Option A)
- `server.js`: server, API and database logic (Option B)
- `public/index.html`: the website used by the server
- `db.js`: connection to the online or local database
- `data/medlife.db`: the local database
- `docs/`, `diagrams/`: system design, BPMN, ERD and architecture diagrams

## 8. Team

| Team Member | Responsibility |
|---|---|
| Kalygul Amir | Business Analysis and Requirements |
| Gizatulina Ayaulym | System Design and Diagrams |
| Member 3 | Application Development and Database |
| Member 4 | BI Dashboard and AI Component |

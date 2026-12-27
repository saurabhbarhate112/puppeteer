# How Hearth CRM was tested

Last full run: 27 December 2026, Linux, Node.js 22 (the Docker image: Node.js 24), Chromium.

| Suite | Tests | Passed | Command |
|---|---|---|---|
| Calculations and rules | 6 | 6 | `npm run test:unit` |
| Server: every function through the API, with real mail connections | 121 | 121 | `npm run test:api` |
| Browser: what a person clicks and types | 54 | 54 | `npm run test:e2e` |
| Speed with 270,000 records | 37 measurements | all within limits | `npm run test:perf` |
| Known weak spots in used packages | | 0 found | `npm audit` |

The browser tests need Playwright and a built app: `npm i -D playwright && npx playwright install chromium && npm run build:web`. Tests use their own throw-away data and never touch yours.

## What was tried

**From lead to payment, in a real browser.** A lead is typed in with a mistake, corrected, and converted. The deal is dragged across the board. A quote is made, the customer opens its link and accepts. It becomes an invoice, is paid in two parts, and the PDF opens. The deal is won, and home page, forecast and dashboard show it.

**Setting up and shaping.** First start, colleagues, two-step sign-in, own module with fields, pipeline stages, workflow, approval of a big discount, guided process, hidden and renamed modules, dark mode.

**Data.** Import with faulty rows, undo, duplicates, bulk changes, Excel export and back in again without loss, backup, restore on top of changed data.

**Customers.** Web form, booking and cancelling a meeting, portal with invoice and question, opening and clicking emails.

**Email over real connections** to small local mail servers: sending, receiving, replies, bounces, servers that refuse for a while, mailings with opt-outs, Microsoft sign-in with renewal, withdrawal and outage.

**Home, one thing at a time.** The most pressing task comes first with the person, the amount and the last note. Each button does what it says: a call is saved with how it went, “No answer” brings it back tomorrow, “Later” can be undone, and mail goes to the right person.

**Every screen.** About 100 screens and all “New” forms, on a desk and on a phone in dark mode: no errors, nothing cut off, every control has a name for screen readers. Menus work with the keyboard alone.

**Security.** A test finds every route in the program and tries each one signed out, as an ordinary colleague, on other people's private records, and with nonsense. Also: injection, scripts in names, emails and files, forged requests from other sites, guessing passwords, reading other people's sessions, formulas in exports, reaching the internal network, giving yourself more rights.

**Ordinary accidents.** Two people editing the same record, damaged files, a full stop (`kill -9`) while running, a port in use, summer time, 31 January plus a month, a financial year from April, rounding of tax.

**Installing.** From an empty folder with `start.sh` on Linux; with `docker compose` (start, restart with data kept, health check, password reset).

## Speed

270,000 records (90,000 contacts), on one shared server computer. Milliseconds, usual value.

| | ms | Limit |
|---|---|---|
| Sign in and load | 7 | 200 |
| First page of contacts | 5 | 120 |
| Page 200, sorted by name | 23–47 | 250 |
| Search while typing | 6–10 | 150 |
| Deals board | 30–40 | 400 |
| Open a deal | 23 | 100 |
| Dashboard with 10 parts | 77 | 1,500 |
| All 25 reports together | 400 | – |
| Look for duplicates among all contacts | 94 | 3,000 |

| Long jobs | Takes | Others wait at most |
|---|---|---|
| Import 10,000 contacts | 3 s | 89 ms |
| Export 90,000 contacts | 13 s | 22 ms |
| Change 1,000 deals | 0.1 s | 68 ms |
| Back up everything | 5 s | 9 ms |

50 people at once: 96 requests a second, 95% answered within 270 ms, none failed. Memory: about 670 MB.

## Problems found and solved

The ones that mattered most:

| Found | Solved |
|---|---|
| Outlook mailboxes could not work: Microsoft stopped accepting passwords | Sign-in at Microsoft |
| Typing after opening a drop-down list with the mouse was lost, and menus could not be used by keyboard | Focus corrected |
| A large import made colleagues wait up to 0.8 s | Long jobs give others a turn |
| Territory rules could be read by every colleague | Administrators only |
| Without a company mail server, alerts and password resets were not sent although a shared mailbox was connected | The shared mailbox is used |
| Clear messages for wrong fields were replaced by “This is not valid” | Shown again |
| A payment link with an unknown placeholder reached customers unfilled | Refused when saving |
| An email from a colleague with the CRM in BCC was filed as received from a customer | Filed as sent |
| Resetting a password did not work inside Docker | Works |

## Not tested

- **The real services of others**: Microsoft, Gmail, Twilio, Slack, Teams, Google Chat, Anthropic. They need accounts. Microsoft and mail were tested against stand-ins that follow the published rules; the others by their documentation. The CRM tries each connection when you set it up.
- **Windows and macOS**: `start.bat` and `start.sh` there. The program itself has nothing that belongs to one system.
- **Firefox and Safari**: only Chromium was used.
- **People**: no usability sessions with real users.
- **An outside security audit**. Have one done before you open the CRM to the internet with sensitive data.

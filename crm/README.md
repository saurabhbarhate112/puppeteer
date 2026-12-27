# Hearth CRM

A complete CRM that runs on your own computer. Leads, contacts, companies, deals, quotes, invoices, support cases, email, automation, reports and forecasts, with no subscription and no cloud. Your data stays in one folder on your machine.

## Install

You need [Node.js](https://nodejs.org) 22.18 or newer. Nothing else: no database, no web server.

| | |
|---|---|
| **Windows** | Double-click `start.bat` |
| **macOS, Linux** | Run `./start.sh` |
| **By hand** | `npm install`, then `npm start` |
| **Docker** | `docker compose up -d` |

The first start installs and prepares everything (this needs the internet once). Then your browser opens **http://localhost:4600**. With Docker or `npm start`, open that address yourself.

Fill in your company, name and password, and you are in. Tick “Add sample data” if you want to look around first; you can remove it later with one click in Settings → System.

To stop, press Ctrl+C in the window. To start again, do the same as the first time.

## First steps

The **Get set up** list on your home page walks you through these:

1. **Bring in your contacts.** Open Contacts or Leads and choose Import in the menu next to “New”. Drop in an Excel or CSV file, for example an export from your old CRM. Columns are matched for you, and an import can be undone.
2. **Make a deal.** Drag it through the stages on the board.
3. **Connect your email** in Settings → Email accounts. Emails then appear next to the right contact.
4. **Invite your team** in Settings → People.
5. **Add your logo** in Settings → Company.

**Home** shows the next thing to do in one big card. Call or write from there, then press how it went. The call is saved and the next thing comes up. **Later** moves it to another day.

Press `Ctrl K` (`⌘ K` on a Mac) anywhere to find or open anything. **Help** in your account menu explains the rest.

## Let colleagues in

By default only the computer it runs on can open the CRM. To open it to your network, put this in a file named `.env` next to `package.json` and restart:

```
CRM_HOST=0.0.0.0
```

The window then shows the address to use. Before you make it reachable from the internet, read [Security and HTTPS](docs/ADMIN.md#reach-it-from-outside).

## Your data

Everything is in the `data` folder: the database, uploaded files and the key that protects saved passwords. A backup is made every night in `data/backups`; Settings → Backups makes, downloads and restores them. Also choose a second folder there (USB drive or synced folder), so that a broken disk does not take the backups with it.

## Update

Make a backup, replace the program files (keep `data` and `.env`), and start again. The database is updated by itself.

## More

- [What it can do, compared with Zoho CRM](docs/FEATURES.md)
- [Running it: settings, connections, backups, security](docs/ADMIN.md)
- [How it was tested, with results](docs/TESTING.md)

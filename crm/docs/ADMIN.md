# Running Hearth CRM

## Settings in `.env`

Put a file named `.env` next to `package.json` and restart. All lines are optional.

| Setting | Normally | What it does |
|---|---|---|
| `CRM_PORT` | `4600` | Port |
| `CRM_HOST` | `127.0.0.1` | Who can connect. `0.0.0.0` lets your network in |
| `CRM_DATA_DIR` | `./data` | Where everything is stored |
| `CRM_TRUST_PROXY` | off | `1` when an HTTPS proxy stands in front (see below). Leave it off otherwise |
| `CRM_ALLOW_PRIVATE_HOSTS` | off | `1` lets webhooks and ordinary users' mailboxes reach addresses inside your network |
| `CRM_MAX_UPLOAD_MB` | `50` | Largest file |

Everything else is in the CRM, under Settings.

## Start by itself with the computer

**Docker**: `docker compose up -d` does that already.

**Linux**: save as `/etc/systemd/system/hearth.service`, with your own folder and user, then run `sudo systemctl enable --now hearth`.

```ini
[Unit]
Description=Hearth CRM
After=network.target
[Service]
WorkingDirectory=/opt/hearth
ExecStart=/usr/bin/node dist/server/index.js
User=hearth
Restart=always
[Install]
WantedBy=multi-user.target
```

Run `npm install && npm run build` in the folder once before, and after each update.

**Windows**: put a shortcut to `start.bat` in the Startup folder (Win+R, `shell:startup`).

## Reach it from outside

Passwords and customer data must not travel unencrypted over the internet. Two good ways:

1. **A private network (VPN)** such as WireGuard or Tailscale. The CRM is then invisible to everyone else. Web forms, booking pages, the portal and tracking of opens only work for people who can reach the CRM.
2. **An HTTPS proxy.** With [Caddy](https://caddyserver.com) this is the whole configuration; it gets the certificate by itself:

   ```
   crm.example.com {
       reverse_proxy 127.0.0.1:4600
   }
   ```

   Keep `CRM_HOST=127.0.0.1`, set `CRM_TRUST_PROXY=1`, and enter `https://crm.example.com` in Settings → Company → Address of this CRM.

Before you do either: Settings → Security rules → require two-step sign-in for everyone.

## Connections

All are optional and off at first. Each form in Settings → Connections says where to find what it asks for, and tests it when you save.

| Connection | You need | For |
|---|---|---|
| Your own mailbox (Settings → Email accounts) | Email address and password, for most providers an “app password” | Sending and receiving |
| Microsoft 365, Outlook.com | A free app registration at [entra.microsoft.com](https://entra.microsoft.com): client ID, tenant ID, secret | Outlook mailboxes. Microsoft no longer accepts passwords |
| Email for the whole company | Server, user name and password (SMTP) of your provider or a sending service | Mailings, alerts, password resets |
| Twilio | Account SID, Auth Token, phone number | Texts, WhatsApp, calls. To receive, Twilio must reach the CRM from the internet |
| Slack, Microsoft Teams, Google Chat | An “incoming webhook” address | Messages from workflows |
| Writing assistant | An Anthropic API key, or an [Ollama](https://ollama.com) server | Summaries, drafts, questions |

**Microsoft, two things to know.** Its sign-in works only from an `https://` address, or from `http://localhost` on the computer the CRM runs on. And if sending is refused, switch on “Authenticated SMTP” for that person in the Microsoft 365 admin centre (Users → the person → Mail → Manage email apps). If your company does not let people approve apps, an administrator adds the permissions `IMAP.AccessAsUser.All` and `SMTP.Send` to the app and approves them.

**Assistant.** What someone asks about is sent to Anthropic, only at that moment. Fields marked as personal are left out unless you allow them. The standard model needs an Anthropic account with 30-day data retention. If it declines a request, Anthropic answers with another of its models.

## Backups

- Every night, the last 14 are kept (Settings → Backups). One file holds the database, all uploaded files and the key for saved passwords. **Treat it like the CRM itself**; give downloads a passphrase.
- Choose a second folder, on another disk or a synced folder.
- Restoring replaces everything. The CRM first makes a backup of how it was.
- To move to another computer: install and start it there, go through the three short setup steps, then upload the backup in Settings → Backups and restore it. Your people and passwords come along.

**By hand**: stop the CRM and copy the `data` folder.

## Forgotten password

- With company email connected: “Forgot your password?” on the sign-in page.
- An administrator can reset it in Settings → People.
- Nobody can get in: on the computer itself, `npm run reset-password -- you@example.com`. In Docker: `docker compose exec crm node dist/server/reset-password.js you@example.com`. Add `--two-step-off` if the phone is lost too.

## How it is protected

- Passwords: scrypt with a salt. Sessions are stored as hashes. Accounts lock for a while after wrong attempts; public pages limit how often they can be used.
- Saved keys, mail passwords and encrypted fields: AES-256-GCM. The key is `data/secret.key`. **Without it they cannot be read**, so keep it with your backups (CRM backups contain it).
- The data folder can only be read by the account that runs the CRM. The database itself is not encrypted: switch on BitLocker, FileVault or LUKS to protect a stolen computer.
- Every request is checked on the server: profile, record, field. Requests from other websites are refused.
- Webhooks cannot reach your internal network unless you allow it, and carry a signature.
- Nothing is sent to the makers. No tracking, no licence check.

## How much it can take

Measured with 270,000 records: lists in under 50 ms, 50 people at the same time, about 700 MB of memory. See [TESTING.md](TESTING.md). It is one program on one computer: enough for small and medium companies, not for thousands of users.

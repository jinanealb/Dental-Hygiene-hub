# Server quick start

## Open Claude on the server
1. Open **PowerShell** on your laptop.
2. Connect to the server (asks for the **server** password; nothing shows while you type):
   ```
   ssh root@137.184.175.96
   ```
3. Start Claude in your project:
   ```
   cd ~/dental-hygiene-hub && claude
   ```
4. Ask for what you want, in plain words. Refresh the app to see changes.

## Leave
- Quit Claude: `/exit`
- Disconnect from the server: `exit` (the app keeps running)

## Your app
- Address: https://137-184-175-96.sslip.io (sign in with your **app** password)

## Two passwords, don't mix them up
- **Server password**: for `ssh` (from DigitalOcean)
- **App password**: to sign in to Chairside Study (change it on the server with `sudo chairside-password`)

## If something's wrong
- Undo the last app change: `cp /opt/chairside/app.html.prev /opt/chairside/app.html`
- Is the app running? `systemctl status chairside`
- Restart it: `systemctl restart chairside`
- Get the latest project files from GitHub: `cd ~/dental-hygiene-hub && git pull`

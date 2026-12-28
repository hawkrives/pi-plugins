# Alerts

Tells your phone when something in Pi waits for you. A tap opens the session, or the Inbox.

## Connect

On an iPhone (iOS 16.4 or later): open Pi in Safari, **Share**, **Add to Home Screen**, open it from that icon, then
**Alerts** on Home and **Alert this device**. Other browsers with Web Push connect from the page as they are. Pi needs
HTTPS, and only sends out: nothing has to reach it from outside.

## What is sent

| When | On by default |
| --- | --- |
| A request waits for you: an approval or a question, from any plugin | yes |
| A session's run fails | yes |
| A run of at least 5 minutes ends | no |

- Each waits 30 seconds first: a request answered by then sends nothing. Things that came together make one alert.
- Nothing about a session you are looking at: shown on a visible page you touched in the last 2 minutes. A request that
  still waits when you stop is sent then.
- A send is tried three times, then listed as not sent.
- **Quiet hours** hold alerts and send one when they end, for what still waits and the sessions that failed.

## What leaves the machine

Each alert goes to the device's push service (Apple's, for an iPhone), encrypted so that only the device reads it
(Web Push, RFC 8291): the session's name, the kind (*question*, *approval*, *request*, *failed*, *finished*) or their
counts, and the link to your Pi. Never a prompt, question, answer, command, reply or error text.

The push service sees the encrypted bytes, their size and time, the device's push address and the key that identifies
this Pi to it. Pi names a session from its first message, so a name can echo a prompt: **Show session names** turns
names off.

## What is kept

In Pi's data, for owners only: the settings, this Pi's push key and each device's push address and keys (both sealed
with Pi's Secrets), what waits to be sent, and the last 100 sends with how each went. A device the push service reports
gone is removed.

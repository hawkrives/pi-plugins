# Tailscale sign-in

Signs the Pi's owner in on chosen devices by their tailnet login, without a link. For a Pi behind
[tsnsrv](https://github.com/boinkor-net/tsnsrv), which puts who connects in `X-Tailscale-User-LoginName` and
`X-Tailscale-Node` and drops any such header the client sent.

Set both in the server's environment; without either the plugin does nothing:

- `PI_TAILSCALE_OWNER`: the owner's tailnet login (`someone@example.com`).
- `PI_TAILSCALE_DEVICES`: the ids of the devices let in, separated by commas. `tailscale whois --json <address>` has a
  device's as `Node.ID`. A device added to the tailnet anew gets a new one.

**Every program and user of a listed device can sign in**, and so gets what Pi's agents get. List devices only you use,
never a server or the Pi's own machine: what runs there reaches Pi over the tailnet as you.

**Keep other programs off Pi's port too.** Anything on Pi's machine that can connect to it directly can write those
headers, so let only tsnsrv's user and the user Pi runs as connect, by a firewall rule.

The signed-out page signs in as it opens. After signing out, or once its sign-in was ended from another device, it waits
for a press on **Sign in with Tailscale**.

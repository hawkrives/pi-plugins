# Tailscale sign-in

Signs the Pi's owner in by their tailnet login, without a link. For a Pi behind
[tsnsrv](https://github.com/boinkor-net/tsnsrv), which puts the login of whoever connects in
`X-Tailscale-User-LoginName` and drops any such header the client sent.

Set `PI_TAILSCALE_OWNER` in the server's environment to the owner's tailnet login (`someone@example.com`). Without it
the plugin does nothing. Every device logged in to the tailnet as that login then gets into Pi without a further check.

**Keep other programs off Pi's port first.** Anything on the machine that can connect to it can write that header and
sign in as the owner, so let only tsnsrv's user and the user Pi runs as connect, by a firewall rule.

The signed-out page signs in as it opens. After signing out, or once its sign-in was ended from another device, it waits
for a press on **Sign in with Tailscale**.

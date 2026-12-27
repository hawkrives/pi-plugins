# Changelog

## [0.2.0]

- Signs in only on the devices in `PI_TAILSCALE_DEVICES`. Before, any program on any machine logged in to the tailnet as
  the owner could sign in, the Pi's own machine included.

## [0.1.0]

- Signs the owner in by the tailnet login tsnsrv names.

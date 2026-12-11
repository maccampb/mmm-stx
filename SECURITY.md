# Security policy

## Reporting a vulnerability

Please report security problems privately through GitHub:
**Security > Report a vulnerability** on this repository. Do not open a
public issue for a vulnerability.

Include the MMM-stx version (`package.json`), the Stratux version, and steps
to reproduce. Expect an acknowledgement within a week.

## Scope and trust model

- MMM-stx reads from a Stratux on your LAN and shows the data on a
  MagicMirror. It sends nothing out and opens no port of its own.
- Its configuration arrives from the MagicMirror page over socket.io, so
  anyone who can reach the MagicMirror port can change the Stratux host the
  module connects to. Keep MagicMirror's `ipWhitelist` restricted (see
  `docs/USER_GUIDE.md`, Security).
- Data from Stratux is untrusted: it is size-capped, validated and rendered
  with `textContent` only.

## Supported versions

Only the latest release receives fixes.

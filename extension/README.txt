VTO WATCHER V4 — CHROME EXTENSION BUILD

WHAT THIS IS
------------
A Manifest V3 Chrome extension version of the VTO Watcher.

This build does NOT include the license-key system yet.
The extension layer comes first so you can verify the VTO logic and UI.

MAIN FEATURES
-------------
- 5-second minimum refresh interval
- Draggable dashboard
- Minimize button
- Pause / Resume
- Scan Now
- Auto Confirm toggle
- Test Mode
- Sound alerts
- Chrome desktop notifications
- Browser-tab flashing when VTO is found
- Exact detected VTO details when available
- Minimum-hours filter
- Start-after filter
- Prefer-longest-offer mode
- Old / filled / already-accepted VTO protection
- Fresh-confirmation success detection
- Copy / Clear debug log
- Max 1 new VTO per arm
- Settings saved with chrome.storage.local

INSTALL
-------
1. Extract this ZIP to a normal folder.
2. Open Chrome.
3. Go to: chrome://extensions
4. Turn on Developer mode.
5. Click "Load unpacked".
6. Select the extracted "vto_watcher_v4_extension" folder.
7. Open Amazon A to Z.
8. Go to Schedule -> VTO.
9. The VTO Watcher V4 panel should appear.

FIRST TEST
----------
Use:
- Refresh: 5 or 10 seconds
- Auto Confirm: OFF
- Test Mode: OFF
- Notifications: ON
- Tab Flash: ON
- Minimum hours: 0
- Start after: Any time

IMPORTANT
---------
The extension only acts on the visible Amazon A to Z VTO page.
It does not store your Amazon password or scrape login tokens.
It does not bypass CAPTCHA, MFA, access controls, or rate limits.

Amazon can change its page markup at any time. If the current VTO interface
changes, selectors may need to be updated.

For the first REAL available VTO, it is safest to leave Auto Confirm OFF
so the current confirmation UI can be verified once.

NEXT PHASE
----------
After this extension build works correctly, the license system can be added:
- license-key activation screen
- server-side validation
- device limits
- expiration / revocation
- admin license generator
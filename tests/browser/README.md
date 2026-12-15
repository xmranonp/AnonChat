# Browser suites

Real `server.js` nodes (with the real Express, axios and socks-proxy-agent from `npm install`) and the real window in Chromium. Nodes
reach each other through a small fake SOCKS proxy (`fsocks.mjs`) that maps the test `.anyone` addresses to local ports, so the whole
outbound path except the onion hop itself is exercised. The desktop app's own API is stubbed where a suite needs it.

    npm install                                   # in the project root
    pip install playwright && playwright install chromium
    python3 tests/browser/run.py                  # every suite, one after another (about 40 minutes)
    python3 tests/browser/run.py groups backup    # only some

Each suite can also run on its own: `python3 tests/browser/groups.py [APP] [NODE_PATH] [OUT]` (all optional). Screenshots go to OUT,
a new temporary folder by default.

| Suite | What it checks |
| --- | --- |
| `circuits` | Network panel: circuits, the map, per-contact circuit |
| `emoji` | Emoji picker, search by English name, skin tones |
| `firstpass`, `novault`, `security`, `storage` | Encryption on this device: data key, PIN or passphrase, no keyring, history and media in IndexedDB |
| `backup` | Language pill; Create backup; restore on a fresh install; contacts and group members write again afterwards |
| `groups` | Groups with members who aren't each other's contacts, Requests, group picture, Erase everything |
| `notify`, `callnotice`, `ring` | Desktop notifications for messages, requests and calls; the ringing contact card |
| `pin` | Pinned chats |
| `audit_*` | Tests written for the pre-launch audit: hostile contact data, removed contacts, bursts, Escape, load and window sizes |
| `audit2_*` | Tests from the second audit pass: removing a group member (and a modified client's bad reaction), sending to someone offline and quitting, keeping order, the first message long after adding a contact, what the sender sees when the outcome came while the window was closed, group messages for members who were offline, your own address refused and names you didn't choose, Leave group on right-click, removing contacts and writing again |
| `audit3_cross` | Third pass: two people who both write first, on a network where each connection takes a while to open: every message arrives once, both ways, and later ones too |
| `audit3_deadpath` | Third pass: a failed try to a contact closes the route the last try to them used, at most once a minute; their address is looked up again at most every 5 minutes; when they come back online their app tells us, and then (if our messages to them are failing), or when "Rebuild network path" is pressed, the network's stale lookups are cleared (NEWNYM). A fake control port records the commands |
| `audit3_map` | Third pass: the Circuit map button in a conversation shows that contact's circuit the first time the panel opens (needs WebGL); during a call Ana makes, the route carrying it is marked in the Circuits tab and on the map, and unmarked when it ends |
| `audit3_callaudio` | Third pass: a call with the browser's test tone: the other side's voice plays through an audio player in the page (what echo cancellation listens to), the audio arrives and is decoded both ways, a 2–3 s delay counts as good, and hanging up stops the players |
| `audit4_fixes` | Fourth pass (audit fixes): adding someone already in your contacts is refused and their keys stay; a picture named like a program is saved with the ending of what it really is |
| `audit5_groups` | Fifth pass: your own group message shows at once (⏳ while it is handed over) in the group it was written in, even with an unreachable member; a member who missed a leave notice gets the new list from the admin; after a restore from a backup, each group's admin sends the current list |
| `audit6_fixes` | Sixth pass (audit fixes): a group message for a member who is offline waits 24 h at most, like a one-to-one message, not the queue's 7 days; the three selects in Settings have a name for a screen reader |
| `connection_test` | Test connection (conversation menu): the panel's steps with a contact up and down, the verdict, a waiting message going out when the test finds the contact again, Escape and Close, the API refusing strangers and bad addresses |
| `network_ready` | Waiting for the network (switch on, fake network program): nothing is sent below 100% or with a day-old relay list, and what waits goes out after one clear-out; our own address looked up through the network: found, not found (clear-out, then the details sent again), found again; the Status line and Test connection say so; the light beside the app name: amber while connecting, cyan when reachable and findable, amber when not findable or not published, red when the link to the app is lost |
| `undelivered_days` | "Undelivered messages" in the conversation menu: 1 h, 12 h, 24 h (the default), 3 days and 7 days; the choice is kept per contact, and a message to a contact who is offline waits that long |
| `mailbox_problems` | The problems the app explains (1.1.0, mailbox; the backend's list faked): said as the window connects, one after another; once a day (a reload doesn't repeat them, a "said" time from the future doesn't count); a clock off at every peer is "your computer's clock", at one peer it names that peer; one of several peers unreachable stays in Settings; the texts follow the language |
| `report_issue` | Report an issue (1.1.0): the link next to About in Settings opens its own window; the address and the app details each copy to the clipboard; the details name nothing personal; no mail link; Escape and a click outside close it and leave Settings open; the texts follow the language |
| `exit_regions` | Exit regions in the Circuits tab (the backend's answers faked): Global, then Europe, North America, Asia-Pacific and Africa with their own globes (only when one of their countries is offered), then the countries, under headings; the search finds regions; keyboard and click choose one and send its code; the button and the line under the title; a region with no exit left; no headings without regions; the names follow the language |
| `proxy_tab` | Proxy tab and Startup settings (1.1.1): the four tabs; Circuits holds only Request new circuit and the circuits; Proxy holds exit country, Dynamic port, the SOCKS address, "Separate circuit per site" (off by default, saved by the real backend, applies at the next start) and Routing rules (Add rule usable, none yet); Settings → Startup and tray only in the desktop app (stubbed), its four switches and their dependencies, the GNOME note on Linux; the language |
| `routing_rules` | Routing rules (1.1.1), with the real backend: adding a rule through the dialog and the exit picker (countries and regions, search, keyboard), the card with its sites and exit, errors named in the dialog (IP, overlap with another rule), editing, switching off, Change exit, deleting with a confirmation, kept across a reload, the language |
| `address_check` | A typed .anyone address (1.1.2), with the real backend: a typo, a short address and an altered one (another version) refused at once in Add contact with the reason, the field outlined until changed; the same in the mailbox peer form; in Spanish; the tests' made-up addresses pass outside the installed app |
| `circuits_hsdir` | Circuits tab (1.1.1): directory look-ups for a contact's address (HS_CLIENT_HSDIR) are neither listed nor counted; general, rendezvous and our own service's directory circuits still are |
| `circuits_path` | Circuits tab layout (1.1.1): the bar (count, what the circuits are for, Request new circuit), plain names, the path left to right (going down when narrow), relay flags folded away and kept open across refreshes; the Settings footer (About and Report an issue on the left, Close right) |
| `refresh_look` | The 1.1.1 visual Refresh: readable text, time and ticks on your own bubbles, big emoji without a bubble, the search highlight, the narrow-window message box padding; the welcome and PIN screens, line icons instead of text symbols, the online ring in the header, the light theme with the same shapes |
| `mailbox_collect` | Both halves of the mailbox (needs MAILBOX_PEER_DIR): Bob joins a real peer from Settings → Mailbox swarm (a wrong invite says why); his window sends Ana his details by itself; while his app can't be reached directly, Ana's message goes to his mailbox, his app collects it and shows it once, and Ana sees ✓; a call leaves one "Missed voice call" and never rings; Bob leaves and Ana writes directly again |
| `mailbox_send` | Mailbox sending (1.1.0; needs MAILBOX_PEER_DIR, a mailbox-peer source folder): with a contact's mailbox details, a message to them while they are offline shows 📮 and is never tried directly; it is at their peer, sealed for them; once their app takes it in, 📮 turns into ✓ and they see it once; a photo the same way; a call while they are offline leaves a copy at their peer; a contact without a mailbox gets everything directly |
| `spk_rotation` | The signed prekey is replaced every week: a contact still holding the old one can start a chat (the first message is read with the retired key); contacts take the new one from the profile, signature checked; retired keys are deleted after 60 days |

The code checks (`node tools/run-checks.mjs`) are separate and much faster; run both before a release.

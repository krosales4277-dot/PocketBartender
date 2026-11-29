# Apple HIG: Tab bars

Source: https://developer.apple.com/design/human-interface-guidelines/tab-bars (read 2026-11-28).

* "A tab bar lets people navigate between top-level sections of your app." **Don't use a tab bar to provide actions** (our Snap camera action lives on the Snap tab's screen, not as a tab that fires the camera).
* Fewer tabs are easier; if people can customise, "aim for a default list of five or fewer". Avoid overflow tabs.
* "Make sure the tab bar is visible when people navigate to different sections" (except under a modal). "Don't disable or hide tab bar buttons, even when their content is unavailable."
* Labels: "Include tab labels… Use single words whenever possible." Prefer filled symbols.
* Badges only for critical information.
* iOS: the tab bar "floats above content at the bottom of the screen, and its items rest on a Liquid Glass background". It can minimise on scroll when it has an accessory.
* "Avoid applying a similar color to tab labels and content layer backgrounds."

Pocket Bartender tabs (built, `docs/design/app-flows.md` section 1, updated 2026-11-29): **Home · Snap · My bar · Favourites · Settings** (5 tabs, the HIG maximum; the earlier 4-tab list is superseded).
* Agent Console ("Agents", `/console`) is **not a tab**: it is a row in Settings, shown for `super_admin` only. Tab bar stays visible on the `/console` list and is hidden on `/console/agents/:id`, `/console/proposals/:id` and `/auth/*` landing pages.
* Confirmations that remove or publish (Clear my bar, Clear my data, Approve and publish, Reject) are alert-style (`role="alertdialog"`, Cancel first, focus on Cancel). Task sheets stay plain dialogs.

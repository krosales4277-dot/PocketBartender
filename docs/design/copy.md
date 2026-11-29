# Microcopy (every screen and state)

> Owner: `ux-designer-apple-hig` (Wren). Voice: a friendly bartender. Short, second person, says what happened and what to do next. No error codes, no jargon, no exclamation marks except where noted. British spelling ("favourites"). Flows and acceptance criteria: `docs/design/app-flows.md`. Sign-in copy that already exists in `docs/design/auth-flows.md` is reused by key, not repeated.
> Placeholders: `{name}`, `{n}`, `{email}`. Plural forms: "1 drink", "2 drinks". Items marked DRAFT are open with the lead (see the end).
> Rules: no weather (D6); nothing invented (recipes, measures, popularity, reasons); no "strongest", "get wasted", shot counts, drinking games, drink-driving; no health claims; no model names in the UI except values read from the agent files.

## global
| Key | Copy |
|---|---|
| `global.loading` | Loading… |
| `global.loadingSlow` | Still loading. Slow connection? You can keep waiting or try again. |
| `global.offline` | You're offline. Saved drinks, your bar and favourites still work. |
| `global.error` | Something went wrong on our side. Try again. (button: Try again) |
| `global.rateLimited` | Lots of people are mixing right now. Wait a moment, then try again. |
| `global.rateLimited.wait` | You can try again in {n} seconds. |
| `global.updateAvailable` | Update available. (button: Reload) |
| `global.help` | How it works |
| `global.footer` | How it works · Resources · Install app |
| `global.back` | Back |
| `global.cancel` / `global.done` | Cancel / Done |
| `global.opensBrowser` | opens in browser |
| `global.opensPublisher` | opens publisher's site |

## firstRun (DRAFT wording, lead to confirm)
| Key | Copy |
|---|---|
| `firstRun.title` | Welcome to Pocket Bartender |
| `firstRun.body` | For adults of legal drinking age where you live. Mocktails are for everyone. |
| `firstRun.button` | Continue |

## tabs
Home · Snap · My bar · Favourites · Settings. Help icon name: "How it works". The tab bar is hidden on `/console/agents/:id`, `/console/proposals/:id` and the `/auth/*` landing pages; it is shown on the `/console` list.

## home
| Key | Copy |
|---|---|
| `home.top.title` | Today's top |
| `home.top.sub` | Popular on TheCocktailDB. |
| `home.classics.title` | Classic picks |
| `home.classics.sub` | A rotating list of IBA classics, new every day. Not a popularity chart. |
| `home.noBar` | Add what you have to see your score. (buttons: Open My bar, Snap my bar) |
| `home.actions.snap` | Snap my bar |
| `home.actions.type` | Type ingredients instead |
| `home.actions.mocktails` | Mocktails only |
| `home.offlineCached` | Showing saved picks. |
| `home.offlineEmpty` | You're offline and there are no saved picks yet. Your bar and favourites still work. (buttons: Open My bar, Open favourites) |
| `home.error` | Couldn't load today's picks. (button: Try again) |
| `home.fav.title` | Your favourites |
| `home.fav.week` / `home.fav.month` | This week / This month |
| `home.fav.announce.week` | Showing {n} favourites from the last 7 days |
| `home.fav.announce.month` | Showing {n} favourites from the last 30 days |
| `home.fav.emptyAll` | No favourites yet. Tap the heart on any drink to keep it here. (button: Find a drink) |
| `home.fav.emptyWindow` | Nothing saved this week. Your older favourites are in Favourites. (link: See all favourites) |
| `home.fav.local` | Based on favourites saved on this device. Nothing is shared. |
| `home.fav.error` | Couldn't open your saved drinks on this device. (button: Try again) |

## drink card
| Key | Copy |
|---|---|
| `card.score` | {n}, {band} match (number and band word both visible, for example "98, Great match") |
| `card.score.sr` | Score {n} out of 100, {band} match (accessible name of the visible pair, read once) |
| `card.band.great` / `card.band.good` / `card.band.partial` | Great / Good / Partial (fixed scale: Great 80 and above, Good 40 and above, Partial below) |
| `card.scoreNoBar` | Add your bar to see your score (link) |
| `card.have` | You have {a} of {b} |
| `card.canMake` | You can make this now |
| `card.missing` | Missing: {list} |
| `card.needs` | Needs: {list} |
| `card.optional` | optional |
| `card.substitution` | Using {have} for {need} (substitution) |
| `card.alc.alcoholic` | Alcoholic |
| `card.alc.non` | Non-alcoholic |
| `card.alc.optional` | Alcohol optional |
| `card.fav.add` | Save {name} to favourites |
| `card.fav.remove` | Remove {name} from favourites |
| `card.nonAlcPick` | Try a non-alcoholic pick (card link; only for "Alcoholic" drinks when a non-alcoholic match exists in the results) |
| `card.worksWithout` | Works without alcohol (card text; only when `strAlcoholic` is "Optional alcohol") |
| `card.why` | Why it's here (disclosure button) |

The three alcohol labels are the only `card.alc.*` keys. An unknown or missing `strAlcoholic` shows `card.alc.alcoholic` (safe side, D8).

### Reasons (keys are Lou's contract; `reasons()` returns keys plus values)
Each reason is a plain statement computed from the score inputs. A reason is shown only when its condition is true. Maximum 3 per card, in this order. The first is shown inline on the card; the others sit behind the "Why it's here" disclosure (shown only when there is more than one). The drink detail page lists all that apply.
| Key | Values | Copy | Condition |
|---|---|---|---|
| `why.allHave` | none | You have everything it needs. | no missing required ingredient |
| `why.missingOne` | `{name}` | You're one ingredient away: {name}. | exactly one missing required ingredient |
| `why.missingFew` | `{a}` `{b}` | You have {a} of {b} ingredients. | more than one missing; {a} = ingredients you have plus substitutions, {b} = required ingredients |
| `why.substitution` | `{have}` `{need}` | Works with {have} instead of {need}. | a substitution is used |
| `why.iba` | none | An IBA official cocktail. | `strIBA` set or tag `IBA`, and `source` is not `classics` (every classic is IBA, so the classic reason covers it) |
| `why.balance` | `{template}` | Classic proportions: {template}. | balance matched and measures parsed; {template} is one of: sour, dry sour, liqueur sour |
| `why.classic` | none | Picked from the IBA classics list. | `source = classics` |
| `why.popular` | none | On TheCocktailDB's popular list. | `source = popular` |
| `why.pairing` | `{reason}` | Pairs with what you're eating: {reason}. | **v1.1, not shown in v1** (food pairing is not built in v1); reason from Lou when it is |
There is no `why.preference` (dropped). Never shown: weather, health claims, "strongest", counts of people, anything not computed.

## snap
| Key | Copy |
|---|---|
| `snap.title` | Snap my bar |
| `snap.button` | Snap my bar |
| `snap.chooseInstead` | Choose a photo |
| `snap.type` | Type ingredients instead |
| `snap.signInReason` | Sign in to read photos. Typing ingredients needs no account. |
| `snap.analysing` | Looking at your bar… |
| `snap.privacy` | Your photo is read once and not saved. |
| `snap.cancel` | Cancel |
| `snap.confirm.title` | Is this your bar? |
| `snap.confirm.food` | Looks like you're having… (v1.1, food pairing; not shown in v1) |
| `snap.signedInNote` | Signed in. Tap Snap my bar to choose a photo. (shown after sign-in when the browser won't open the picker without a new tap) |
| `snap.confirm.hint` | Remove anything that's wrong and add what we missed. |
| `snap.confirm.save` | Save these to My bar |
| `snap.add` | Add ingredient |
| `snap.show` | Show drinks |
| `snap.empty` | I couldn't spot any drink ingredients. Try a closer photo, or type them in. (buttons: Try another photo, Type ingredients) |
| `snap.badPhoto` | That photo didn't work. Try another one. |
| `snap.failed` | Couldn't read that photo. Try again, or type your ingredients. |
| `snap.offline` | You're offline, so photos can't be read. Use My bar or type ingredients. (button: Use My bar) |
| `snap.rateLimited` | Lots of people are snapping right now. Your photo is kept: try again in a moment. |
| `snap.budget` | Photo reading is paused for today. You can still type ingredients. |
| `snap.results.count` | {n} drinks, {m} you can make now |
| `snap.results.none` | Nothing you can make yet. Here are the closest matches. (Missing 1 first; Mocktails button visible) |
| `snap.results.filter` | Filters |
| `results.reloaded` | Showing drinks for your bar. (shown after a reload of /results; the photo list is not kept) |
| `results.empty` | Add what you have to see drinks. (buttons: Open My bar, Snap my bar) |

## add ingredient sheet
Title "Add ingredient". Label "Ingredient". Buttons Cancel, Done. Announcement on add: "Added {name}". Remove button accessible name: "Remove {name}".

## my bar
| Key | Copy |
|---|---|
| `bar.title` | My bar |
| `bar.count` | {n} items |
| `bar.addLabel` | Add an ingredient |
| `bar.add` | Add |
| `bar.mapped` | Added as {canonical} |
| `bar.empty` | Your bar is empty. Add what you have, or snap it. (starter buttons: Gin, Vodka, Lime juice; buttons: Snap my bar, Type ingredients) |
| `bar.staples` | Always on hand: ice, water, salt, sugar |
| `bar.noMatch` | We don't know "{text}" yet. |
| `bar.didYouMean` | Did you mean {name}? |
| `bar.duplicate` | {name} is already in your bar. |
| `bar.offlineSuggest` | You're offline, so suggestions are limited. You can still type what you have. |
| `bar.storageFail` | Couldn't save on this device. Your list works until you close the app. |
| `bar.local` | Saved on this device only. |
| `bar.show` | Show drinks |
| `bar.clear` | Clear my bar |
| `bar.clear.confirm` | Remove everything from My bar? (buttons: Cancel, Clear my bar) |

## drink detail
| Key | Copy |
|---|---|
| `drink.ingredients` | Ingredients |
| `drink.instructions` | How to make it |
| `drink.have` | You have |
| `drink.missing` | Missing |
| `drink.glass` | Glass: {name} |
| `drink.allergen` | TheCocktailDB is a recipe source, not an allergen guide. Check product labels. |
| `drink.responsible` | Please drink responsibly. (alcoholic drinks only; this is `ALCOHOL_NOTE`, one line) |
| `drink.alcNote` | One note by label, single source `src/lib/match.ts`: `MOCKTAIL_NOTE` "A mocktail: no alcohol in the recipe." for Non-alcoholic; `OPTIONAL_ALCOHOL_NOTE` "Alcohol is optional in this recipe; it works without." for Alcohol optional; `ALCOHOL_NOTE` "Please drink responsibly." for Alcoholic and unknown (code wins; this is the only responsible-drinking line, so `drink.responsible` is the same string and is not shown twice). Copy the strings from the code, never retype them |
| `drink.nonAlcAlt` | See a non-alcoholic alternative (link on the drink detail; alcoholic drinks only, when one exists). The card version is `card.nonAlcPick`. There is no `NON_ALCOHOLIC_ALTERNATIVE` constant |
| `drink.learn` | Learn the technique |
| `drink.link` | {title} (opens publisher's site) |
| `drink.attribution` | Recipe data and imagery: TheCocktailDB |
| `drink.notFound` | We couldn't find that drink. (button: Back to Home) |
| `drink.offlineMiss` | This recipe isn't saved on this device yet. Open it once while online and it will be here next time. |
| `drink.offlineLinks` | Needs internet |
| `drink.noMeasure` | (no measure given) shown only as the ingredient name, nothing added |

## favourites
| Key | Copy |
|---|---|
| `fav.title` | Favourites |
| `fav.filter` | All · Alcoholic · Non-alcoholic. Alcoholic also includes "Alcohol optional" and unknown; Non-alcoholic is strict only |
| `fav.empty` | Nothing saved yet. Tap the heart on a drink to keep it here. (button: Find a drink) |
| `fav.emptyFiltered` | No {filter} favourites yet. |
| `fav.removed` | Removed {name}. (button: Undo; stays 15 seconds) |
| `fav.local` | Saved on this device only. Export a backup any time. |
| `fav.export` / `fav.import` | Export favourites / Import favourites |
| `fav.importBad` | That file isn't a Pocket Bartender backup. Nothing was changed. |
| `fav.storageFail` | Couldn't open your favourites on this device. (button: Try again) |

## settings
| Key | Copy |
|---|---|
| `settings.title` | Settings |
| `settings.account` | Account |
| `settings.signIn` | Sign in or create account |
| `settings.signedInAs` | Signed in as {email} |
| `settings.signOut` | Sign out |
| `settings.signOutNote` | Signs you out on this device. Your bar and favourites stay on this device. |
| `settings.delete` | To delete your account, email us. (link text: Email us; the support address is a placeholder until the lead supplies it) |
| `settings.delete.soon` | To delete your account, email us. Contact details coming soon. (shown, with no link, when no support address is configured) |
| `settings.install` | Install app |
| `settings.mocktailsDefault` | Mocktails only by default |
| `settings.data` | Your data |
| `settings.clear` | Clear my data |
| `settings.clear.confirm` | Remove your bar, favourites and settings from this device? This can't be undone. (buttons: Cancel, Clear my data) |
| `settings.clear.done` | Your data was cleared from this device. |
| `settings.about` | About |
| `settings.ageAgain` | Show age notice again |
| `settings.privacy` | Privacy notice (DRAFT, below) |
| `settings.agents` | Agents (a Settings row, present only for `super_admin`; not a tab) |

### Privacy notice (DRAFT, plain words, lead to confirm)
"Your photo is sent once to be read, then dropped. We don't save it. We never ask for your location. Your bar and favourites stay on your device. If you create an account we keep your email (or Google sign-in) so you can sign in. Recipes and images come from TheCocktailDB. Article links take you to other sites with their own privacy rules."

### Attribution footer (Home, Results, drink detail)
`drink.attribution` "Recipe data and imagery: TheCocktailDB" is a link to https://www.thecocktaildb.com/ (opens in browser). It appears under the footer links on Home, at the foot of Results, and on every drink detail.

## install help
| Key | Copy |
|---|---|
| `install.title` | Install Pocket Bartender |
| `install.android` | Tap Install to add Pocket Bartender to your home screen. (button: Install) |
| `install.ios` | 1. Tap the Share button. 2. Choose Add to Home Screen. 3. Tap Add. |
| `install.ios.note` | Works from Safari, Chrome, Edge and Firefox on iOS 16.4 and later. |
| `install.desktop` | Use your browser's install option, in the address bar or the menu. |

## how it works
Title "How it works". Steps (ordered list):
1. "Snap or type. Take a photo of what you have, or type it in."
2. "Check the list. Remove anything wrong and add what we missed."
3. "See what you can make. Drinks you can make now come first, with a score out of 100."
4. "Make it. Follow the recipe, and try a mocktail any time."
(No food-pairing step in v1; pairing is v1.1.)
Then "What we don't do": "We don't save your photo. We never ask for your location. Mocktails are one tap away." Link: "Resources".

## resources
Title "Resources". Intro: "Links to the sites and tools behind Pocket Bartender. They open the publisher's site; we don't copy their articles."
Groups and labels: Data and images · Technique articles · Guide · Standards · Project.
Link labels: "TheCocktailDB (opens in browser)" · "TheCocktailDB API (opens in browser)" · "Guide (opens in browser)" · "IBA official cocktails (opens in browser)" · technique articles use `drink.link` · project links PENDING from the lead.
Offline note: "Links need internet."

## auth (extends `docs/design/auth-flows.md`; same keys reused)
| Key | Copy |
|---|---|
| `auth.reason.generic` | Sign in to continue. |
| `auth.reason.photo` | Sign in to read photos. |
| `auth.reason.agents` | Sign in to open the Agents page. |
| `auth.sessionExpired` | You've been signed out. Sign in to continue. |
| `auth.notAllowed` | This area is only for the app owner. |
| `auth.offline` | You're offline. Sign in when you're back online. Saved recipes still work. |
| `auth.weakPassword` | Use at least 8 characters. |
| `auth.callback.signing` | Signing you in… |
| `auth.callback.failed` | Couldn't sign in with Google. Try again, or use your email. (button: Back to sign in) |
| `auth.confirm.working` | Confirming your email… |
| `auth.confirm.done` | Email confirmed. Go back to Pocket Bartender and sign in. (button: Open Pocket Bartender) |
| `auth.confirm.expired` | This link has expired. Ask for a new one. (button: Send a new link) |
| `auth.confirm.outside` | You can close this tab and go back to the app. |
| `auth.confirm.otherBrowser` | This link opened in a different browser from the one you signed up in. Go back to Pocket Bartender and sign in. If we still need to confirm your email, we can send a new link. (buttons: Sign in, Go to Home) |
| `auth.reset.otherBrowser` | This link opened in a different browser from the one you asked from. Open it in that browser, or send a new link from this browser. (buttons: Send a new link, Go to Home) |
| `auth.confirm.title` | Confirm your email (title of sheet mode 6) |
| `auth.resend.body` | Your email isn't confirmed yet. We can send the link again. (body of mode 6; button: Resend link) |
| `auth.emailNotConfirmed` | Confirm your email first. We can send the link again. (inline sign-in error only) |
| `auth.busy.google` | Opening Google… |
| `auth.busy.signOut` | Signing out… |
| `auth.checkEmail` | We've sent a link to {email}. Open it on this device to finish. (buttons: Use a different email, Back to sign in; no "Open Mail") |
| `auth.samePassword` | That's your current password. Choose a different one. |
| `auth.notSetUp` | Sign-in isn't set up for this site yet. |
| `auth.busy.signIn` | Signing in… |
| `auth.busy.create` | Creating account… |
| `auth.busy.send` | Sending… |
| `auth.busy.save` | Saving… |
| `auth.busy.confirm` | Confirming… |
| `auth.landing.again` | Try again (landing page failure action) |
| `auth.landing.home` | Go to Home (landing page escape action) |
| `auth.reset.title` | Set a new password |
| `auth.reset.done` | Password changed. You're signed in. (button: Go to Home) |
| `auth.reset.expired` | This link has expired. Ask for a new one. (button: Send a new link) |
| `auth.reauth.title` | Confirm it's you |
| `auth.reauth.body` | For your safety, sign in again to approve changes. |
| `auth.reauth.failed` | That didn't match. Try again. |
| `approve.reauthDone` | You're signed in again. Tap Approve to continue. (after a Google re-sign-in round trip) |
All other sign-in strings (wrong password, not confirmed, too many tries, Google cancelled, service down): see the table in `auth-flows.md`.

## agents
| Key | Copy |
|---|---|
| `agents.title` | Agents (page title at `/console`) |
| `agents.sub` | Your team. Pick one to chat. |
| `agents.notConfigured` | Sign-in isn't set up for this site yet. The site owner needs to add the sign-in settings, then redeploy. See the setup steps in the README. |
| `agents.signedOut` | Sign in to open the Agents page. (button: Sign in) |
| `agents.checking` | Checking your access… |
| `agents.checkFailed` | Can't check your access right now. Try again in a few minutes. (button: Try again) |
| `agents.offline` | You're offline. The Agents page needs internet. |
| `agents.empty` | No agents found. Check that the agent files exist in the repository. |
| `agents.filter` | Filter agents |
| `agents.shown` | {n} agents shown |
| `agents.card.model` | Model: {value from the agent file} |
| `agents.card.personality` | Personality |
| `agents.card.knowledge` | Knowledge: {a} notes, {b} examples |
| `agents.card.noKnowledge` | No knowledge folder yet. |
| `agents.card.more` | Show more |

### chat
| Key | Copy |
|---|---|
| `chat.empty` | Ask {name} anything about the app. Try: "What would you change on the Home screen?" |
| `chat.input` | Message {name} |
| `chat.send` | Send |
| `chat.stop` | Stop |
| `chat.thinking` | Thinking… |
| `chat.streaming` | {name} is replying… |
| `chat.tool` | Reading {path}… / Proposal created: {summary} |
| `chat.working` | Working on it. This can take a few minutes. |
| `chat.continuing` | Still working… |
| `chat.continue` | Continue |
| `chat.stopped` | Stopped. |
| `chat.cutOff` | The reply was cut off. (button: Try again) |
| `chat.failed` | Couldn't reach {name}. (button: Try again) |
| `chat.budget` | The daily Claude budget is used up, so chat is paused. It resets tomorrow, or you can raise the limit in the Claude Console. |
| `chat.tooLong` | That message is too long. Shorten it a little. |
| `chat.offline` | You're offline. Your message is saved here until you're back. |
| `chat.declined` | The agent declined this request. |

### proposal
| Key | Copy |
|---|---|
| `proposal.title` | Proposed changes |
| `proposal.review` | Review changes |
| `proposal.status.*` | Pending · Approving · Committed · Rejected · Conflict · Failed |
| `proposal.action.*` | Create · Update · Delete |
| `proposal.counts` | {a} lines added, {b} removed |
| `proposal.showAll` | Show all {n} lines |
| `proposal.diffLabel` | Changes in {path} |
| `proposal.checks.ok` | All paths are allowed. No secrets found. |
| `proposal.checks.blocked` | Can't approve: {plain reason}. |
| `proposal.approve` | Approve |
| `proposal.reject` | Reject |
| `proposal.reject.confirm` | Reject this proposal? Nothing will be published. (alert-style; buttons: Cancel, Reject. No reason field in v1) |
| `proposal.approveOff` | Approve isn't switched on yet. You can review the change and reject it. (shown beside the disabled Approve when the server switch `CONSOLE_APPROVE_ENABLED` is off) |
| `proposal.notFound` | We couldn't find that proposal. (button: Back to agents, goes to `/console`) |
| `proposal.offline` | You're offline. You can read this, but not approve it. |

### approve
| Key | Copy |
|---|---|
| `approve.confirm.title` | Approve and publish? |
| `approve.confirm.body` | (alert-style, no commit sha) This commits {n} files to main, the live site. The site rebuilds in a minute or two. (buttons: Cancel, Approve and publish) |
| `approve.working` | Publishing… |
| `approve.committed` | Published. Commit {sha} (link, opens in browser). The site is rebuilding. |
| `approve.conflict` | Main changed since this was proposed, so nothing was published. (buttons: Ask the agent to update it, Back to proposals) |
| `approve.blocked` | Not published. A safety check failed: {plain reason}. |
| `approve.failed` | Couldn't publish. Nothing was changed. (buttons: Try again, Check status) |
| `approve.already` | Already published. Commit {sha} (link). |
| `approve.cancelled` | Cancelled. |
| `approve.offline` | You're offline. Reconnect to approve. |

## Open wording (lead to confirm)
1. Age notice and privacy notice text (`firstRun.*`, privacy notice): DRAFT.
2. Support email address for account deletion (D8 #12) and the project repository link on Resources.
3. Minimum password length: the sheet says 8; confirm against the Supabase project setting.
4. Support email address for `settings.delete`: a placeholder until supplied; with none configured the app shows `settings.delete.soon` and no link.
5. List of technique articles and the allergen keyword list come from Lou.

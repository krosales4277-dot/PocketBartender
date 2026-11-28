# Apple HIG: Onboarding and Privacy (permission requests)

Sources (read 2026-11-28): https://developer.apple.com/design/human-interface-guidelines/onboarding · https://developer.apple.com/design/human-interface-guidelines/privacy

## Onboarding
* "Design a brief, enjoyable experience that doesn't require people to memorize a lot of information."
* "Teach through interactivity" — let people try the real action (snap a photo or try the sample bar).
* Optional tutorials: if skipped, "don't present it again on subsequent launches, but make sure it's easy for people to find."
* "Postpone nonessential setup flows… Provide reasonable default settings."
* Avoid licensing/legal walls in onboarding; integrate required notices "in a balanced way". (Our short age notice is the one required item.)
* Ask for permission during onboarding only if the app can't work without it; "Otherwise, present a permission request when people first access the specific function."

## Privacy
* "Request access only to data that you actually need." "Process data on the device where possible."
* "Request permission only when your app clearly needs access." "Avoid requesting permission at launch unless the data or resource is required for your app to function."
* "Write copy that clearly describes how your app uses the ability, data, or resource you're requesting."
* Custom pre-permission screens: "Include only one button and make it clear that it opens the system alert." "Never precede the system-provided alert with a custom screen or window that could confuse or mislead people."
* Location: offer a lightweight way to share location for a specific feature (our optional weather), with a typed-city alternative.

Pocket Bartender: no camera prompt on launch. The file input with `capture` opens the camera picker only when the person taps **Snap my bar**. Location is requested only when they turn on weather suggestions.

# Secret code

A code or a set of words the person has to read, copy or compare: `.secret` for codes in the mono face, `.secret.is-words` for words.

## You provide

- The value, grouped so it can be read aloud: codes in blocks of four with hyphens, words separated by wide spaces.
- An `aria-label` naming it: "Recovery code", "Pairing words", "GitHub code".
- One sentence above it saying what it is for and whether it will be shown again.
- A Copy button for codes. After the press it says how long the value stays on the clipboard.

## Use it for

- The sync recovery code, the device code typed on GitHub, the pairing words compared between two computers.

## Do

- Let one click select the whole value.
- After showing a recovery code, ask for part of it back ("Type groups 2 and 5") before moving on, so it was really saved.
- Say where the secret lives afterwards: "Kept in this computer's system keychain."

## Do not

- Do not show a secret again once the step is passed. Offer a new one instead ("New recovery code").
- Do not put a secret in a toast, a tooltip, the application log or the status line.
- Do not use it for account numbers or prices. Those are plain figures.

# Field

Text entry in two forms: `.inp` for a single field with a caption above it, and `.group` of `.field` rows for a form.

## You provide

- A visible `<label>` tied to the input with `for`. In `.inp` the label is a `.cap` above; in `.field` it sits on the left at 150px.
- A placeholder only as an example, never as the label.
- A hint line under the field in `text-small`, `orange-t` when it reports a problem.

## Use it for

- Server address, command, model name, login, API key.

## Do

- Show the focus ring on the field container (2px `focus`).
- Right-align values in `.field` rows so they line up as a column.
- Say what was wrong and how to fix it: "claude was not found. Install it, or enter its full path."

## Do not

- Do not use a floating label.
- Do not validate on every keystroke with red text. Report on blur or on submit.

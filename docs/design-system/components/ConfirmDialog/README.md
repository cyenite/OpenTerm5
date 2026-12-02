# Confirm dialog

The question asked before an action that sends several orders at once or removes something that cannot be brought back: `.scrim` with a `.glass.sheetc` on it, `role="alertdialog"`.

Read [Sending orders](../../trading.md) first. It lists which actions ask and which do not.

## You provide

- A title that is the action with its count, as a question: "Close 5 positions?".
- One sentence saying what is sent and what it costs or returns at current prices.
- A `.list` of every item the action touches, each with its own result, when there is more than one. The list scrolls past five rows.
- Two buttons in `.acts`. The safe one is a `.pill` and names the outcome: "Keep them open". The other repeats the verb and the count: "Close 5 positions". It is `.is-danger` when it closes, deletes or forgets, and `.is-go` when it only turns something on.

## Behaviour

- Focus starts on the safe button. Escape and a click on the scrim both choose it.
- Focus stays inside the dialog while it is open and returns to the control that opened it.
- The figures in the dialog are the figures at the moment it opened. If prices move the result more than the spread while it is open, update the total in place; do not close the dialog.
- Pressing the action closes the dialog at once and hands over to the trade activity. The dialog never shows a spinner.

## Do

- Use it for: close all, close losing positions, delete pending orders, reverse a position, forget a saved account, and the first time one-click trading is turned on.
- Say the loss in the button when there is one: "Close 3 and take the loss".

## Do not

- Do not label a button "OK", "Yes", "No" or "Cancel". Each button says what happens.
- Do not use it for one position, for the order ticket (the ticket already shows volume, risk and reward before its button) or for anything Undo can bring back.
- Do not stack two dialogs. A second question means the first one was missing information.

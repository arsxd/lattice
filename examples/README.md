# Example JSON files

All names, titles, prices and transactions are fictional demonstration data.

| File                                                                             | Contents                                                                                    |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [01-bookshop-workspace.json](01-bookshop-workspace.json)                         | Keyed books, related orders, reading lists, nested details, tags and precise numeric tokens |
| [02-store-orders.json](02-store-orders.json)                                     | Root array of orders with quantities, statuses, booleans, null notes and nested shipping    |
| [03-application-settings.json](03-application-settings.json)                     | Application wrapper with appearance, notifications and environment settings                 |
| [04-json-value-shapes.json](04-json-value-shapes.json)                           | Empty, missing and null values, simple and nested arrays, and numeric precision             |
| [review/before.json](review/before.json), [review/after.json](review/after.json) | Added and removed books, changed prices and stock, and a revision change                    |

Choose **Try sample** in Lattice to open the bookshop on the **books** sheet. It is the same fictional workspace shown in the [user guide](../docs/USER-GUIDE.md). Download the other files or open local copies through **Open JSON file…**.

To try review, open `review/before.json`, choose **Source → Whole document**, replace its text with `review/after.json`, apply it, then choose **Review changes**.

The precision examples include `9007199254740993`, `1e400`, `-0`, a long decimal and text `00127`. Tools that parse and reserialize numbers may change these tokens.

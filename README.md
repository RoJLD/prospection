# Prospection

Finds customers and suppliers in public registers, ranks them, and says why. One service for several apps: each app gives its
recipe and keeps its own leads. **It contacts no one**: it proposes, a person decides.

A library for Node.js 22.13 or later, without dependency, that works in the app's own SQLite file.

| Part | Does |
|---|---|
| [Aqueduc](https://github.com/RoJLD/aqueduc) | collects the public lists, with their right of use |
| Prospection | sorts, ranks with a reason, groups duplicates, remembers refusals |
| The app | its recipe, its accounts, its screen |

## Try it

```sh
aqueduc lists dechets/chantiers      # writes <HUB_DATA>/etl/shared/open/dechets/chantiers.json
node bin/prospection.js --recipe recipes/skip-hire-worksites.json --commune 69266 chantiers.json
npm test
```

The trial runs in memory and keeps nothing. Two recipes are ready: worksites for a skip hire company, and companies that take or
treat waste. How to write one, and what an app calls: [docs/api.md](docs/api.md).

## What it holds to

- **Public registers alone.** It reads the lists of Aqueduc marked `open`. It scrapes no site.
- **Companies and public bodies, not persons.** A line without a company number is skipped.
- **No points without a reason.** An unknown fact earns nothing. What counts against a lead is shown apart.
- **A refusal holds for the account**, for every site and every recipe, until a person lifts it (`liftRefusal`). The name, the company number
  and the date are kept, and the log of checked calls; the follow-ups are erased.
- **A company that refuses prospecting in the official register is left out.** When nothing is known, it says so:
  `opposed: null`. A silence never erases an opposition.
- **Leads are never mixed.** What an account follows, notes or refuses is not seen by another.
- **A call to a person, a mobile or a doubtful number is refused by default** (`checkCall`). A company's landline may be called, with
  warnings. For a lead, an opposition that was not checked blocks the call. The rules and their sources are in `src/contact.js`.

## Not done, and to settle first

- The rules on calls are a reading, not legal advice: a lawyer has to confirm them before a real use. The limit of four calls a month
  comes from an older program and was not read again.
- The duty to inform a company's contact (GDPR, article 14) belongs to the app: this library sends nothing.
- Aqueduc's licence is noncommercial: a paid app needs a line in its
  [COMMERCIAL-USE.md](https://github.com/RoJLD/aqueduc/blob/main/COMMERCIAL-USE.md).
- How long to keep follow-ups, refusals and the log of checked calls is not decided. `forget(account)` erases them all.
- Alsace-Moselle and overseas holidays are not known.
- `dechets/sites` is not read: its lines have no company number, so a refusal could not be remembered.

`data/communes.json`: the centre of each commune, from geo.api.gouv.fr ([Licence Ouverte](https://www.etalab.gouv.fr/licence-ouverte-open-licence)), read on 2026-12-28; `node tools/communes.mjs`
writes it again. The worksite weights are those of [UberWaste](https://github.com/RoJLD/uberwaste).

## Licence

[PolyForm Noncommercial 1.0.0](LICENSE.md): free for any noncommercial purpose. A paid use needs a commercial licence first
([NOTICE](NOTICE)). It covers the code; the data keep the terms of their sources.

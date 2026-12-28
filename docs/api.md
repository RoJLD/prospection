# What an app calls

```js
import { DatabaseSync } from 'node:sqlite';
import { prospecting, checkOppositions, communeCentre } from 'prospection';

const p = prospecting(db);                 // the app's base; the tables are named prospection_*
p.load(JSON.parse(feed));                  // a list of Aqueduc, whole; the follow-ups stay

const at = communeCentre('69266');         // or the exact { lat, lon } of the depot
const { leads, counts, more, unplaced, lists } = p.leads(account, recipe, { at, view: 'open', near: 30, limit: 30 });

p.follow(account, recipe, { key, siren, at, status: 'contacted', note });   // or 'dismissed', or 'open' to put it back
p.refuse(account, { siren, name });                                         // the company said no
```

`account` is the organisation that prospects, not the person. **The app checks who may act for it**; the library only keeps
accounts apart. Never take `account` from the page: take it from the session.

| Call | What for |
|---|---|
| `load(feed, { force })` | replaces a list. One that is empty, older, or with less than half of its lines or of the former ones usable is refused and nothing changes; `force` takes the last two |
| `leads(account, recipe, { at, view, near, limit, offset })` | `view`: `open`, `contacted`, `dismissed`. `limit`: 500 at most. Without `at`, the last two views still work and `counts.open` and `unplaced` are `null` |
| `follow` | what a person did. Without `note` the former one stays; `null` erases it. A lead follows its permits when their address changes; two sites that become one are joined, with both notes, when a person acts on the new one |
| `refuse`, `refusals(account)`, `liftRefusal(account, siren)` | a refusal is noted even when the lists have changed. Lifting it does not bring the follow-ups back |
| `noteOpposition(siren, opposed, day)`, `noteFailure(siren)` | an answer of the official register learnt otherwise, or a company it could not be asked for |
| `toCheck(before, topics)` then `checkOppositions(p, sirens)` | asks the official register, five a second at most, to run apart, once a month. `toCheck` covers the whole country: give `checkOppositions` the companies of your leads first |
| `checkCall(account, siren, { phone, person, consent, callsIn30Days })` | may this call be made now? Logs the verdict, not the number. An answer older than 90 days has to be asked again |
| `forget(account)` | erases what is held for an account |

`checkRecipe`, `checkCall` (without the lead), `lineType`, `kilometres`, `LAW` and `ProspectingError` are exported too.

An expected refusal is a `ProspectingError`; the app writes its own words from its `code`: `refused`, `opposed`, `unknown_lead`,
`unknown_refusal`, `account`, `siren`, `view`, `status`, `place`, `date`, `opposition`, `note` (over 4,000 characters), `recipe`, and for a list `feed`, `topic`, `usage`, `empty`, `older`,
`shrunk`. A company number is always a text of 9 figures.

## A lead

| Field | |
|---|---|
| `key`, `siren` | to give back to `follow` and `refuse` |
| `name`, `address`, `postcode`, `town`, `lat`, `lon` | `place` says `address` (exact) or `commune` (its centre) |
| `distance_km`, `points`, `reasons`, `cautions` | the reasons are the recipe's own words, to show as they are |
| `opposed` | `false`: may be prospected. `true`: refuses. `null`: not checked, or the register did not say: **the screen must say so** |
| `items` | the lines behind it, each with its `source` and its date (`dated`): show both |
| `status`, `note`, `at` | in the views `contacted` and `dismissed` |

`lists` gives the age of each list. `unplaced` counts what could not be placed: say it rather than hide it.

## A recipe

A JSON file the app keeps. An unknown key is refused.

| Key | |
|---|---|
| `v`, `id`, `title` | `v` is 1. The follow-ups are tied to `id`: do not change it |
| `from` | the lists: `dechets/chantiers`, `dechets/entreprises`, `transport/entreprises` |
| `group` | `site`: one lead for a company at an address. `company`: one for a company, its lists joined |
| `near_km` | the distance, that `near` may replace |
| `keep` | optional: only what meets one of these conditions |
| `rules` | `when`, `points` (below 0 for a caution), `reason`, and `set`: in a set, only the first rule met counts |

Conditions: a value, a list of values, or `{ "min": , "max": }`. All of them must hold, on one same permit. An unknown fact, or a date to come, meets no condition. Facts: `type`, `size`,
`age_days`, `begun`, `distance_km`, `naf`, `company_age_days`, `establishments`, `national_copies`, `community_copies`, `light_copies`.

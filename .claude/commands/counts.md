---
description: Request count and visible-word count per screen, before and after a stage; prints the delta table on "after".
argument-hint: <spec> before|after [<screen> ...]
allowed-tools: [Bash, Read, Write]
---

# /counts — requests and words, before / after

`before` (on the base commit, before the first edit): for each screen the go names (default: the stage's screens),
load it at 1440 signed in as Jack and record: data requests on load (XHR/fetch, the sign-in excluded), heavy reads
(> 100 KB), visible text nodes' word count. Save `audits/<spec>-before.json`.

`after` (on the built tree): the same, then print the delta table:
```
screen        requests before → after   heavy   words before → after
Home/Overview 23 → 22                   2 → 1   175 → 95
```
A rise in requests or heavy reads is a finding the report must name; a rise in words on a screen the go said to
simplify is a FAIL.

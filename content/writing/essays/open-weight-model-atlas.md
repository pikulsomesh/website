---
title: Most small AI models have no independent score, what I learned building an open-weight model atlas
description: I built a free atlas of open-weight AI models that run on ordinary devices. The most useful thing it found is not a ranking. It is how little evidence exists for most of the models people actually download, and what to do about that when you have to pick one.
status: published
date: 2026-12-23
topic: Models & inference
tags: [open-weight models, small language models, edge ai, benchmarks, model selection, ai licensing]
image: /assets/img/writing/essays/open-weight-model-atlas.jpg
image_alt: The Open-Weight Model Atlas home page, showing the three best speech-to-text models for a laptop with 16 GB of memory
---

Every team that wants to run AI on its own hardware hits the same question early: which model? Not which frontier model behind an API, but which free-to-download model will run on a laptop, a factory PC, a phone or a small board, do the job well enough, and carry a license the legal team will sign off on.

I wanted a straight answer to that question, so I built one. The [Open-Weight Model Atlas](https://pikulsomesh.github.io/open-weight-model-atlas/) lists more than 6,000 open-weight models across 24 tasks, from chat and coding to speech recognition, image generation and search. Pick a task and a device, and it shows the best models that fit, how good they are, how fast they run, how much memory they need, and whether the license allows commercial use. It is free, needs no sign-up, and the [code and data are public](https://github.com/pikulsomesh/open-weight-model-atlas).

![The atlas home page: the best speech-to-text models for a laptop with 16 GB of memory](/assets/img/writing/essays/open-weight-model-atlas.jpg "The atlas answers one question: what is the best model for this task on this device?")

I expected the hard part to be the ranking. It was not. The hard part, and the most useful finding, is how thin the evidence is underneath any ranking of small models.

## Most small models have no independent score

The atlas counts a model as "small" if it runs on a 4-core computer with 16 GB of memory. In the December snapshot that is 3,981 models. Of those, **455 (11.4%) have a benchmark score from an outside source** that the atlas reads. Reading every other leaderboard I could match raises that to about 20%. Even the 100 most downloaded small models are not safe: 49 of them have no score of any kind in the sources.

Small models are also scored less often than larger ones. Among models with at least 1,000 downloads, compared within the same area and popularity band, 12.7% of small models have an outside score against 29.3% of larger ones.

"No score in the atlas" does not mean "never tested". When we sampled 200 unscored models and searched the web for each one, about 71% had a published score somewhere. But most of those were the developer's own number on the model page, and most were on benchmarks nobody else uses, so they cannot be compared with anything.

## The scored version is often not the one you would run

Even when a score exists, it frequently describes a different file. Of the 455 scored small models, **31% were scored as original weights that do not fit a 16 GB computer**. What you would actually run is a compressed version, and none of the nearly 10,000 compressed files in the catalog has a benchmark score of its own.

Only 93 of 3,981 small models (2.3%) have all three things a real decision needs: a score, a license someone has read, and a measured speed. Half have none of the three.

## Five things that change how you pick a model

**1. "100% of the best" can mean "never compared".** On benchmarks where no larger open model was scored, the best small model reaches 100% by default. When we went looking for published scores of larger models, that 100% held on reranking but fell to 70 to 88% on speech recognition and 84.5% on audio understanding. A score is only as good as the field it was compared against.

**2. The top model is often tied with a much smaller one.** In our own tests, the best speech recognizer was statistically tied with a model 3.9 times smaller, the best reranker with one 6.9 times smaller, and the best prompt-based segmentation model with one 10.6 times smaller. If two models cannot be told apart on the test, take the one that is cheaper to run.

**3. Downloads are not a quality signal.** Across 12 benchmarks outside language, the median rank correlation between downloads and score is 0.04. The most popular model is the best on one of them.

**4. A best model stays best for about five months.** That is the median time the best small model holds the top spot while its benchmark is still in use. Smaller devices wait longer: a year after the best score on a benchmark improves, no model that fits a 4 GB board has caught up in 61% of cases, against 28% on a 16 GB computer.

**5. You do not need a huge test to choose well.** Fifty test items of your own close 60 to 79% of the gap between a typical model and the best one. That is not enough for a full leaderboard, but it is enough for a decision.

## Label every number

The rule that holds the atlas together is the same one I use in every build: [say where each number came from](/writing/label-what-is-real/). Every value is one of four kinds, and they are never mixed silently:

| Label | Meaning |
|---|---|
| **Measured** | We ran it |
| **Published** | It comes from a paper, model card or leaderboard |
| **Predicted** | We calculated it |
| **User-reported** | A reader timed it on their own machine |

Predicted speeds are useful because they are checked. The speed model's median error on runs left out of the fit is 17% on GitHub's mixed CPUs, and 5.5 to 7.2% once the processor is known. Memory estimates are mostly on the high side, which is the safe side. Licenses get a tier from A (commercial use OK) to E (not reviewed), the stricter reading wins when the text is debatable, and a model is never treated as looser than the model it was made from.

## Publish what did not work

The repository has a [negative results page](https://github.com/pikulsomesh/open-weight-model-atlas/blob/main/results/negative-results/README.md) that is as long as the findings. Some of what is there:

- Several small routed specialists did not beat one larger general model in the pilot (0.783 against 0.865). At equal size, specialists did win.
- Our first search for outside scores missed two thirds of them, because it stopped at the first score it found.
- At least 329 speed rows were labelled 32-bit but actually ran in 16-bit. Those speeds are withheld until they are measured again.
- A build on 18 December lost 110 embedding scores. It was repaired the same day, and a check for lost scores now runs on every build.

Writing these down is what makes the rest believable. It also saves the next person from finding them out again.

## Built to run itself, at no cost

The whole system runs on free infrastructure. GitHub Actions looks for new models every day, rebuilds every score every week as a pull request a person reviews, runs a watchdog four times a day that restarts missed updates and opens an issue on failure, and hosts the site on GitHub Pages. Dated snapshots of the data never change; corrections go into the next one. A reader can run a one-command [speed test](https://pikulsomesh.github.io/open-weight-model-atlas/speeds.html) on their own machine and see the result before deciding to share it.

I built it with AI coding agents doing much of the code, the data pipeline and the analysis, and I reviewed and own the result. The repository says so plainly, including which analyses no person has checked yet. An independent check by people is running now, and some per-model results are held back until it ends.

## What I would tell a team choosing a model

- Start from the device and the license, not the leaderboard. Those two filters remove most of the field before quality matters.
- Treat a single published score as a lead, not an answer. Ask who ran it, on which version of the file, and against which larger models.
- Run 50 items of your own data through the three or four models that remain. Between models that tie, pick the smallest.
- Put a date on the decision and revisit it in about five months.

The atlas will not make that decision for you. What it does is make the evidence, and the gaps in it, visible in one place. For most small models, the honest answer today is "we do not know yet", and saying that clearly is more useful than a confident ranking built on scores that were never compared.

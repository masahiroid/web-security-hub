# Genetic search hands-on

[日本語](GENETIC.ja.md) · [Sample verification](VERIFIER.md) · [Basic course](README.md)

Search a synthetic sample whose violation needs three conditions at once, over several generations.
No external target, real credentials or API key is required. A language model is optional and off by default.

## 1. Open the workspace

Choose **Search (GA)** in the left navigation. Settings and How to use stay on the left; Results and Details stay on the right.
The sample is private to this workspace and independent of the site selected in site management.

## 2. Search the changed sample once

Select **Run once**, **Deliberately changed**, **Genetic algorithm** and model **Off**, then choose **Run**.
The search proposes candidates, runs each one with an independent normal control, keeps the better ones, recombines and mutates them, and repeats.
When a candidate looks like a violation, it is re-executed in a separate session; only that independent run counts as **Independently reproduced**.

![Search result for the deliberately changed sample](images/genetic-run-en.png)

Each row of the table is one generation: the best score, the number of distinct candidates and how many came from a model.
Click a row, or focus it and press Enter, to see every candidate of that generation (operator, parents, values, score) under **Details**.
The score only ranks candidates for the next generation. It is never a verdict.
A candidate is never executed twice. The best candidates of a generation are carried into the next one as parents with their existing observations instead of being re-run, so every request tests something new.

## 3. Confirm that baseline and fixed are not reproduced

Run **Baseline** and **Fixed** with the same settings. The result must read **Nothing to reproduce**.
The search also stops for an explained reason when a limit is reached, when it is cancelled, when the normal control fails or when the sample source changes.
Finite trials that find no violation do not prove safety.

## 4. Compare three methods

Select **Compare 3 methods**. The workspace runs, under the same HTTP trial limit and the same pre-fixed seeds, on the changed and fixed samples:

| Method | What it does |
|---|---|
| Fixed rules | A deterministic list of boundary and power-of-two values. It learns nothing from results |
| GA | Selection, crossover and mutation guided by observed reachability and novelty |
| GA + model | The same GA, with part of the candidate slots offered to a model. Needs a model setting other than Off |

![Comparison of three methods](images/genetic-compare-en.png)

Read the table as measurements, not as a ranking: reproduction rate (independent re-execution confirmed the violation), trials until the first reproduction, measured points reached, duplicate candidates, time and tokens.
A reproduction on the fixed sample would be a false positive; the table highlights it.
A run that ended because the environment failed (for example the operating system ran out of local ports during many back-to-back runs) is retried once after a cooldown; if it is still invalid it is excluded from the rates and counted as *valid / total runs*.
Results depend on the seeds and the trial limit; raise the limit to compare under a larger budget.

## 5. Model candidates (optional)

- **Off** is the default. The search is complete without a model.
- **Mock** is a deterministic test stand-in that nudges the best candidates. It is not a language model; use it to try the workflow.
- **Model on this machine** connects to an OpenAI-compatible server on `127.0.0.1`. Only typed candidate values and scores are sent, never URLs, credentials, files or evidence.
  Examples: a llama.cpp server (`http://127.0.0.1:8080`), Ollama (`http://127.0.0.1:11434`, with a model name from `ollama list`) or an mlx_lm server (`http://127.0.0.1:8080`).
  Models that think (reason) before answering are asked to answer directly.
  llama.cpp and Ollama enforce the response shape with the schema. The mlx_lm server does not, so if the model does not answer in the required shape its candidates are not used and the search continues without the model.
  The first request may take long while the model loads and can time out. Start the model once beforehand to avoid this.
  Every reply is checked against a strict schema and the allowed values. An invalid, truncated, refused, oversized or duplicate reply is not executed; after a limited number of retries the GA continues without the model.
- The model cannot change the scope, profiles or HTTP trial limit. Candidates that replace part of the GA's slots do not consume extra trials.
- Sending to a remote service is intentionally not offered in this window. The command line needs an explicit permission flag, an environment variable name for the key and a cost ceiling.

## 6. Progress, cancel and storage

While a search runs, the status line shows the current generation, candidates evaluated in it, HTTP trials used and the best score so far. The generation count is the upper limit; a search can stop earlier, for example when scores stop improving. After a violation is found, the line shows that the independent re-execution is running.

**Cancel** stops the current search or comparison; a cancelled comparison is marked incomplete. Results are stored as JSON and HTML in the application's private data directory. The stored report contains the exact synthetic inputs, so do not publish it.

## Use the same search from the CLI

```sh
npm run verifier:run -- --genetic-fixture --mode changed
npm run verifier:run -- --genetic-fixture --mode changed --method rules
npm run verifier:run -- --genetic-fixture --mode changed --llm mock
npm run verifier:run -- --genetic-compare --llm mock
```

Source dependencies are required for CLI use. Ordinary application operations need no commands.

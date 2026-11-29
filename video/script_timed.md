# Script with timings

Total 4:19.2. Two narrators: A tells the story, B gives the evidence. Times are where each line starts in the film.

| Time | Scene | Voice | Narration (as captioned) | Picture |
|---|---|---|---|---|
| 0:00.2 | story | A | Picture a team. Their coding agent fixes bugs all day, and the bill climbs every week. | A scenario, labelled as one from the first frame: the dusk drive with SEARCH FILES, READ LOGS, RUN TESTS on the road, then the fork with two work-zone boards (illustration, no figures) |
| 0:05.0 |  | A | Most of it is grunt work: searching files, reading logs, running tests, all at the frontier price. |  |
| 0:11.8 |  | A | One engineer says: just use the cheap model. |  |
| 0:14.4 |  | A | Another says: it will fix fewer bugs. |  |
| 0:17.8 | hello | owner | Hi, I'm Prashant from team CoffeeAndToggle. We wanted to know: can a coding agent spend less and still fix bugs just as well? So that is why we put that question behind one Flagsmith flag and tested it on real bugs. | The owner on camera, in a corner box with a name plate, over the fork as the story left it |
| 0:35.2 | turn | A | A Flagsmith flag decides every lane, and judges the result. | The FLAGSMITH gantry lands over the fork; the label changes to real experiment, real figures |
| 0:39.1 | why | B | The frontier price is 20 times the small model's, and grunt work was 62.5% of our all-Sonnet bill. | LED board: two cited market figures with their sources, the price gap and the worker lane's share of the bill; small citation |
| 0:45.9 | answer | A | On 145 real bug fixes, Flagsmith's verdict: over 99% chance the cheaper lane wins. | Real Flagsmith results page: the hypothesis, then the winner banner |
| 0:52.8 | money | B | Each solved bug: $0.1753 before, $0.0837 after. | LED board: worker-lane spend per task, cost per solved bug, the projection ladder and the example team (labelled as arithmetic) |
| 0:58.5 | title | A | This is Fork in the Bill. | Title sign |
| 1:00.5 | better | B | Why Flagsmith? It assigns by hash, so nobody picks. | Lane board: by hand, coned off, against Flagsmith with its evidence; the flag's own description in the Flagsmith dashboard; the site's home page, whose notice sign and routing line are read from Flagsmith flags |
| 1:03.6 |  | B | It measures, and it judges. |  |
| 1:05.8 |  | B | It rolls out with no deploy. |  |
| 1:07.8 |  | B | Every assignment can be re-derived from its own engine. |  |
| 1:10.8 |  | B | And the flag carries its own history, streamed to the public site. |  |
| 1:14.6 | map1 | B | Tasks are drawn with a fixed seed, checked against their gold patch, blind to the arm, then queued. | Route map (diagram): task pool, validation, queue, worker |
| 1:20.0 | assign | B | The worker asks Flagsmith. One identity per task. | Route map to the Flagsmith gantry; the get_experiment_flag line with real identities; the real flag page; the one-field diff |
| 1:23.4 |  | B | Flagsmith hashes it into a lane and returns that lane's policy. |  |
| 1:27.2 |  | B | One flag carries the whole policy. The lanes differ in one field. |  |
| 1:31.3 | map2 | B | Planner and worker fix the bug in a sealed container. A fresh container runs the tests. | Route map: planner and worker lanes in a sealed container, grading container |
| 1:35.8 | metrics | B | Two events go back to Flagsmith: task_cost is the goal, task_solved is the guardrail. | Route map to the second Flagsmith gantry; the real Flagsmith metrics page |
| 1:41.1 | verdict | A | Experiment one, the main one. Flagsmith's results page: cost per task, down −56.6%. | Real Flagsmith results page: lift, credible interval, win probability; LED card of our own means |
| 1:48.3 |  | A | The whole credible interval sits below −44%. |  |
| 1:51.8 |  | A | Our replication matches Flagsmith's means to a hundredth of a cent. |  |
| 1:56.7 | guard | A | The guardrail: solve rate fell 4.2 points, 97.7% likely inside our margin. | One car per task; solved tasks light up |
| 2:03.0 | ship | A | All three conditions met. The rule said: ship it. | The registered rule as three barriers that lift |
| 2:07.3 | rollout | A | We ended the experiment in Flagsmith, and the winner became the flag's own value. | Real Flagsmith page: lanes_v1 rolled out to everyone; rollout batch figures |
| 2:11.6 |  | A | A fresh batch ran on it, with no code change. |  |
| 2:15.2 | limits | A | The caveat: a big drop in solve rate is excluded, a small one is not, and on the newest tasks alone the check did not clear its bar. | The barrier that stays down; then the caveat inside the result card on the site's home page |
| 2:23.9 | exp2 | A | A follow-up, experiment two: let the small model draft the fix. | Real Flagsmith page of experiment 2 (Completed): chance to be best, the control arm rolled out; LED card of its figures; the decision record in the run's ledger |
| 2:27.8 |  | A | Cheaper per task, but it fixed fewer bugs, so each fix cost more. |  |
| 2:32.4 |  | A | The rule said keep the winner, and code applied it in Flagsmith. |  |
| 2:36.2 | exp3 | A | And a replication, experiment three, on tasks nobody had touched. | Real Flagsmith page of experiment 3 (Completed): chance to be best; LED board of experiment 1 beside experiment 3 with the pooled row marked secondary; lanes_v1 rolled out to everyone |
| 2:40.3 |  | A | The same rule, the same answer: each fix cost less than half, again. |  |
| 2:45.7 | proof | B | All 146 lanes re-derived with Flagsmith's own engine. | Proof run, one real capture per line: verify_assignment; /verify in the browser; a planted edit failing; the transcripts; the grader's counts and the CI runs |
| 2:49.5 |  | B | A hash-chained ledger and a Merkle root, checkable in your browser. |  |
| 2:53.2 |  | B | Edit one record, and it fails. |  |
| 2:55.6 |  | B | 434 transcripts and graded patches, published. |  |
| 2:59.4 | research | B | Four more checks, in code: an always-valid test, a specification curve, a cost frontier, a Merkle proof for any task. | The real charts (always-valid test, specification curve, frontier) and the Merkle proof in the terminal |
| 3:07.2 | track2 | B | Track two: an agent. | Track 02, recorded run read from examples/10-approval-rollout/output-person: the MCP tools, the proposal, the refused apply, the prompt a person answered at their own terminal, the applied rollout and its times |
| 3:09.5 |  | B | Through its own MCP server, it reads Flagsmith's results, applies the written rule and proposes the rollout. |  |
| 3:15.9 |  | B | Then it stops, until a person approves. |  |
| 3:20.0 | track3 | A | Track three: open source. | Track 03, recorded run read from docs/self-hosted-starter: the quickstart log, the self-hosted dashboard, the sample app, the results page, the examples run against it |
| 3:22.2 |  | A | One command puts self-hosted Flagsmith with Experimentation on your machine, with a sample app and a results dashboard. |  |
| 3:28.7 |  | A | Plug in the kit, OpenFeature or the Edge Proxy. |  |
| 3:32.8 | track4 | B | Track four: a skill. | Track 04, recorded demo run read from skills/flagsmith-preregistered-rollout: the skill and its steps, the token board, a dry-run plan, the production refusal |
| 3:34.9 |  | B | One skill does the whole job through the Flagsmith CLI, in under five thousand tokens. |  |
| 3:40.7 |  | B | Every production change waits for an approved plan and a typed name. |  |
| 3:45.7 | run | B | One flag is the whole agent policy. | Closing checklist, What makes it different, lighting one row per line with its evidence; then the four tracks and the flag row |
| 3:48.3 |  | A | The rule was hashed first. Code applied two decisions in Flagsmith. |  |
| 3:52.6 |  | B | Every lane re-derived with Flagsmith's own engine. |  |
| 3:56.1 |  | A | A loss published, and a replication that agreed. |  |
| 3:59.4 |  | B | And an agent that waits for a person. |  |
| 4:01.6 |  | A | Four tracks. |  |
| 4:02.9 |  | B | One flag. |  |
| 4:04.9 | close | owner | That's Fork in the Bill. Everything you just saw is in the repo: the runs, the data and the checks. So you don't have to take our word for it. Thanks for watching, and let's go. | End sign with the repository and site addresses; the owner on camera in a corner box for the last line |

Scene starts: story 0:00.0, hello 0:17.3, turn 0:35.0, why 0:38.9, answer 0:45.4, money 0:52.6, title 0:58.3, better 1:00.2, map1 1:14.4, assign 1:19.8, map2 1:31.1, metrics 1:35.6, verdict 1:40.6, guard 1:56.5, ship 2:02.8, rollout 2:07.0, limits 2:14.8, exp2 2:23.6, exp3 2:35.9, proof 2:45.4, research 2:59.1, track2 3:06.9, track3 3:19.7, track4 3:32.5, run 3:45.4, close 4:03.9

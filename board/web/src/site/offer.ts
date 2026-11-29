// What the updates window offers, in one place so the booth, the footer line, the menu ticket
// and the updates page cannot drift apart. The keys are what the worker stores as `wants`;
// the ones offered before experiment 2's result was published are still accepted there. Experiment 3's
// result is published, so `replication` now asks for the write-up of all three experiments.

export const OFFER_LINE = "One email with the write-up of all three experiments";
export const OFFER_TEXT = "one email with the write-up of all three experiments, and one when the kit's next version ships";

export type WantKey = "replication" | "release" | "all";

export const WANTS: { key: WantKey; label: string; said: string }[] = [
  { key: "replication", label: "The write-up of all three experiments", said: "The write-up of all three experiments." },
  { key: "release", label: "A note when the kit's next version ships", said: "A note when the kit's next version ships." },
  { key: "all", label: "Both", said: "Both: the write-up and the kit note." },
];

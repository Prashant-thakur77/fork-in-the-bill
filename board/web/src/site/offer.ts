// What the updates window offers, in one place so the booth, the footer line, the menu ticket
// and the updates page cannot drift apart. The keys are what the worker stores as `wants`;
// the ones offered before experiment 2's result was published are still accepted there.

export const OFFER_LINE = "One email when experiment 3's replication result is published";
export const OFFER_TEXT = "one email when experiment 3's replication result is published, and one when the kit's next version ships";

export type WantKey = "replication" | "release" | "all";

export const WANTS: { key: WantKey; label: string; said: string }[] = [
  { key: "replication", label: "Experiment 3's replication result", said: "Experiment 3's replication result." },
  { key: "release", label: "A note when the kit's next version ships", said: "A note when the kit's next version ships." },
  { key: "all", label: "Both", said: "Both: the replication result and the kit note." },
];

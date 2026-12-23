import type { LabMeta } from "./meta";

export const STORAGE: LabMeta[] = [
  {
    id: "durability",
    variants: [["compare", "Which way fits?"], ["backup", "A backup while Redis works"]],
    title: "How should you save your data?",
    module: 15,
    mode: "Exact calculation",
    blurb: "Say what you store and what you may lose, and see which way of saving fits.",
    goal: "Shows what each way of saving can lose, how long a start takes, and what it costs.",
    start: {
      compare: "Look at the last column for the carts in a shop. Then choose Payments, and see which ways are left.",
      backup: "Press BACKUP START and wait until the base file is ready. Let clients add keys, then press BACKUP SEAL and copy the files.",
    },
    limits: "The loss follows from when Redis writes to the disk. The other numbers are calculated from the speeds that you set, and your own server can be faster or slower. With the setting no, Linux writes after 30 seconds here. For the extra memory, each change copies one page of 4 KB. In the version with the backup, a base file is ready when you say so.",
  },
];

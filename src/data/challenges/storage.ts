import { near, type Challenge } from "./kit";

export const STORAGE: Challenge[] = [
  {
    id: "durability-loss",
    lesson: "persistence-compare",
    type: "answer",
    title: "How much can a snapshot lose?",
    prompt: "A server uses only snapshots. After each finished save it waits 600 seconds before the next one begins. Each save takes 80 seconds. The power is cut just before a save is finished. How many seconds of changes are lost?",
    hint: "The file shows the moment when the last good save began. Add up: that save, the waiting time, and the save that was not finished.",
    unit: "seconds",
    ok: near(760, 5),
    solution: "760",
    explain: "80 seconds for the last good save, 600 seconds of waiting, and 80 seconds of the save that was not finished: 80 + 600 + 80 = 760 seconds, almost 13 minutes.",
  },
  {
    id: "switch-order",
    lesson: "persistence-both",
    type: "order",
    title: "Turn on the log",
    prompt: "A server has its data only in snapshots. Turn on the append-only file without losing anything. Put the steps in the right order.",
    hint: "Redis must write the first base file from its memory. So the restart comes last.",
    steps: [
      "Copy dump.rdb to a safe place",
      "Send CONFIG SET appendonly yes to the running server",
      "Wait until aof_rewrite_in_progress is 0",
      "Send CONFIG REWRITE, so that the settings file is right too",
      "Restart Redis and compare the number of keys",
    ],
    explain: "If you restart first, Redis looks for a log that doesn't exist and starts empty. Without CONFIG REWRITE, the next start would use snapshots again.",
  },
  {
    id: "backup-order",
    lesson: "persistence-backups",
    type: "order",
    title: "A backup, from start to test",
    prompt: "Put the steps of a backup with the BACKUP commands in the right order.",
    hint: "A backup can be sealed only when the base file is ready. And CLEANUP deletes the files, so copy them first.",
    steps: [
      "BACKUP START",
      "Wait until BACKUP STATUS says incrementing",
      "BACKUP SEAL",
      "Copy the files that BACKUP LIST shows to another computer",
      "BACKUP CLEANUP",
      "Start a spare server with the copy and compare the number of keys",
    ],
    explain: "SEAL works only in the state incrementing. The manifest exists only after it. CLEANUP deletes the files on this computer. And a backup counts only when a server has loaded it.",
  },
];

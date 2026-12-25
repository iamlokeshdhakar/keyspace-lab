/**
 * Six bad days for one server, played against its redis.conf. Every outcome follows a rule in the
 * 8.12.2 source: clientAcceptHandler (networking.c), performEvictions (evict.c), loadDataFromDisk and
 * writeCommandsDeniedByDiskError (server.c), masterTryPartialResynchronization (replication.c).
 * The machine, the load and the sizes belong to the example. Nobody measured them.
 */
export type ConfKey = "bind" | "protected-mode" | "aclfile" | "enable-protected-configs" | "maxmemory" | "maxmemory-policy" | "save" | "appendonly" | "stop-writes-on-bgsave-error" | "repl-backlog-size";
export type Conf = Record<ConfKey, string>;

/** Each directive with the values the lab offers. The names in the file are the same. */
export const DIRECTIVES: { key: ConfKey; options: string[]; fallback: string }[] = [
  { key: "bind", options: ["0.0.0.0", "127.0.0.1 -::1", "10.0.0.5 127.0.0.1"], fallback: "127.0.0.1 -::1" },
  { key: "protected-mode", options: ["no", "yes"], fallback: "yes" },
  { key: "aclfile", options: ["(not set)", "/etc/redis/users.acl"], fallback: "(not set)" },
  { key: "enable-protected-configs", options: ["yes", "local", "no"], fallback: "no" },
  { key: "maxmemory", options: ["0", "15gb", "12gb"], fallback: "0" },
  { key: "maxmemory-policy", options: ["noeviction", "allkeys-lru", "volatile-lru"], fallback: "noeviction" },
  { key: "save", options: ['""', "3600 1 300 100 60 10000"], fallback: "3600 1 300 100 60 10000" },
  { key: "appendonly", options: ["no", "yes"], fallback: "no" },
  { key: "stop-writes-on-bgsave-error", options: ["no", "yes"], fallback: "yes" },
  { key: "repl-backlog-size", options: ["1mb", "256mb"], fallback: "1mb" },
];
/** The file as the lab hands it over. */
export const BROKEN: Conf = {
  bind: "0.0.0.0",
  "protected-mode": "no",
  aclfile: "(not set)",
  "enable-protected-configs": "yes",
  maxmemory: "0",
  "maxmemory-policy": "allkeys-lru",
  save: '""',
  appendonly: "no",
  "stop-writes-on-bgsave-error": "no",
  "repl-backlog-size": "1mb",
};

export const MACHINE = { ramGb: 16, dataGb: 14, sessionsGb: 4, copyGb: 3, writeMbs: 2, outageS: 30 };

export type EventId = "stranger" | "app" | "memory" | "power" | "disk" | "replica";
export const EVENTS: { id: EventId; name: string }[] = [
  { id: "app", name: "The application connects" },
  { id: "stranger", name: "A stranger on the internet tries" },
  { id: "memory", name: "The data grows to 14 GB" },
  { id: "power", name: "The power goes out" },
  { id: "disk", name: "The disk fills up" },
  { id: "replica", name: "The replica is away for 30 s" },
];
export interface Outcome {
  ok: boolean;
  text: string;
  /** The directives that decided it. */
  because: ConfKey[];
}

export function play(c: Conf, e: EventId): Outcome {
  const password = c.aclfile !== "(not set)";
  const refused = c["protected-mode"] === "yes" && !password;
  const out = (ok: boolean, text: string, ...because: ConfKey[]): Outcome => ({ ok, text, because });
  const gb = c.maxmemory === "0" ? 0 : parseInt(c.maxmemory);
  switch (e) {
    case "app":
      if (c.bind.startsWith("127.")) return out(false, "The application runs on another machine, 10.0.0.9. The server listens only to programs on its own machine. So the connection fails.", "bind");
      if (refused) return out(false, "The connection opens, and Redis answers -DENIED. Protected mode is on, and the default user has no password.", "protected-mode", "aclfile");
      if (!password) return out(true, "It works. It would also work for every other machine that reaches the port, without a password.", "bind", "protected-mode");
      return out(true, "It logs in as its own user and gets the rights from users.acl.", "bind", "aclfile");
    case "stranger":
      if (c.bind !== "0.0.0.0") return out(true, "Redis doesn't listen on the public address. The connection fails before Redis sees it.", "bind");
      if (refused) return out(true, "The port is open, but protected mode refuses with -DENIED. Only this one setting protects you now.", "bind", "protected-mode");
      if (password) return out(true, "The port is open, and every command gets -NOAUTH. But the stranger can try passwords, as fast as Redis answers.", "bind", "aclfile");
      return c["enable-protected-configs"] === "yes"
        ? out(false, "The stranger is the default user and may do everything. They read all sessions. They can even choose with CONFIG SET dir where Redis writes a file on your machine.", "bind", "protected-mode", "aclfile", "enable-protected-configs")
        : out(false, "The stranger is the default user. They can read every session and run FLUSHALL. At least Redis refuses CONFIG SET dir.", "bind", "protected-mode", "aclfile");
    case "memory": {
      const used = gb ? Math.min(gb, MACHINE.dataGb) : MACHINE.dataGb;
      const save = c.save !== '""' || c.appendonly === "yes";
      const peak = used + (save ? MACHINE.copyGb : 0);
      if (peak > MACHINE.ramGb) return out(false, `${used} GB of data, and ${MACHINE.copyGb} GB of copied pages during a save. Together that is ${peak} GB, but the machine has ${MACHINE.ramGb} GB. Linux ends Redis.`, "maxmemory");
      if (!gb) return out(false, `${used} GB of data on a ${MACHINE.ramGb} GB machine, and there is no limit. The next copy for a new replica needs extra memory, too. Then Linux may end Redis.`, "maxmemory", "save", "appendonly");
      if (gb >= MACHINE.dataGb) return out(true, `${used} GB fit under the limit.`, "maxmemory");
      if (c["maxmemory-policy"] === "allkeys-lru") return out(false, "Redis deletes the keys that nobody has used for the longest time. Some of them are orders, and there is no other copy of those.", "maxmemory-policy");
      if (c["maxmemory-policy"] === "volatile-lru") return out(true, "Redis deletes old sessions, because only they have an end. Some visitors must log in again. The orders are safe.", "maxmemory", "maxmemory-policy");
      return out(true, "New writes fail with an OOM error. Everybody notices this, and nothing is lost.", "maxmemory", "maxmemory-policy");
    }
    case "power":
      if (c.appendonly === "yes") return out(true, "The append only file has everything, up to about the last second.", "appendonly");
      if (c.save === '""') return out(false, "There is no file to load. The server starts empty. Its replicas copy that and become empty, too.", "save", "appendonly");
      return out(false, "Redis loads the last snapshot. All orders after it are gone. On a quiet day that is up to one hour.", "save", "appendonly");
    case "disk":
      if (c.save === '""') return c.appendonly === "yes" ? out(true, "Redis can't write the append only file. So it refuses writes with -MISCONF until there is space again.", "appendonly") : out(true, "This server writes nothing to the disk, so nothing fails.", "save", "appendonly");
      if (c.appendonly === "yes" || c["stop-writes-on-bgsave-error"] === "yes") return out(true, "Redis refuses writes with -MISCONF. Somebody notices it quickly, and the last good file is still new.", "stop-writes-on-bgsave-error", "appendonly");
      return out(false, "Every snapshot fails, and only a line in the log says so. After some weeks, your newest dump.rdb is some weeks old.", "stop-writes-on-bgsave-error");
    case "replica": {
      const need = MACHINE.writeMbs * MACHINE.outageS;
      const have = parseInt(c["repl-backlog-size"]);
      return have >= need
        ? out(true, `It missed ${need} MB. The backlog holds ${have} MB, so the replica gets only the missing part.`, "repl-backlog-size")
        : out(false, `It missed ${need} MB. The backlog holds only ${have} MB, so the primary must send all data again.`, "repl-backlog-size");
    }
  }
}

export const survived = (c: Conf) => EVENTS.filter((e) => play(c, e.id).ok).length;
/** What a review would still say about a file that survives all six. */
export function remarks(c: Conf): string[] {
  const r: string[] = [];
  if (c.aclfile === "(not set)") r.push("The default user has no password. Only the network protects you.");
  if (c["protected-mode"] === "no") r.push("Protected mode costs nothing. Leave it on. It helps on the day when somebody removes the password.");
  if (c.bind === "0.0.0.0") r.push("The port is open on the public address, and nobody needs it there.");
  if (c["enable-protected-configs"] === "yes") r.push("Everybody who may run CONFIG SET can choose where Redis writes files.");
  if (c["stop-writes-on-bgsave-error"] === "no" && c.save !== '""') r.push("Nobody notices when a snapshot fails.");
  if (c.save === '""' && c.appendonly === "yes") r.push("Without snapshots you have no single file to copy as a backup. BGSAVE or BACKUP can make one.");
  return r;
}

/** The checks that a command has to pass, in the order of processCommand() in server.c. Only the ones that a reader meets most. */
export interface Situation {
  /** The server has a password, and this client has not sent it. */
  noLogin: boolean;
  /** This client is logged in as a user that may only read. */
  readUser: boolean;
  /** maxmemory is reached, and Redis may not delete keys to make room. */
  full: boolean;
  replica: boolean;
  loading: boolean;
}
export const CALM: Situation = { noLogin: false, readUser: false, full: false, replica: false, loading: false };
interface Spec {
  /** Exact number of words, or the least number as a negative number. Like the arity in Redis. */
  arity: number;
  write?: boolean;
  denyoom?: boolean;
  /** @read, the group that the user of the lab has. */
  read?: boolean;
  noAuth?: boolean;
  loading?: boolean;
}
const SPECS: Record<string, Spec> = {
  GET: { arity: 2, read: true },
  SET: { arity: -3, write: true, denyoom: true },
  DEL: { arity: -2, write: true },
  PING: { arity: -1 },
  AUTH: { arity: -2, noAuth: true, loading: true },
};
export const COMMANDS = ["SET name Ana", "GET name", "DEL name", "PING", "AUTH secret", "SET name", "SETT name Ana"] as const;
export interface Check {
  name: string;
  question: string;
  result: "ok" | "stop" | "not asked" | "not reached";
  why: string;
}
export interface Verdict {
  checks: Check[];
  error: string | null;
}
export function gate(command: string, s: Situation): Verdict {
  const argv = command.split(" ");
  const name = argv[0]!.toUpperCase();
  const spec = SPECS[name];
  const checks: Check[] = [];
  let error: string | null = null;
  const check = (title: string, question: string, run: () => { stop?: string; why: string; skip?: boolean }) => {
    if (error) return checks.push({ name: title, question, result: "not reached", why: "Redis has already refused the command." });
    const r = run();
    if (r.stop) error = r.stop;
    checks.push({ name: title, question, result: r.stop ? "stop" : r.skip ? "not asked" : "ok", why: r.why });
  };
  check("Name", "Does Redis know this command?", () => (spec ? { why: `${name} is in the table of commands.` } : { stop: `ERR unknown command '${argv[0]}', with args beginning with: ${argv.slice(1).map((a) => `'${a}' `).join("")}`, why: `${name} isn't in the table of commands.` }));
  check("Number of parts", "Is anything missing, or is there too much?", () => {
    const { arity } = spec!;
    const fine = arity > 0 ? argv.length === arity : argv.length >= -arity;
    const rule = arity > 0 ? `exactly ${arity}` : `at least ${-arity}`;
    return fine ? { why: `${name} needs ${rule} part${rule.endsWith(" 1") ? "" : "s"}, and it has ${argv.length}.` } : { stop: `ERR wrong number of arguments for '${name.toLowerCase()}' command`, why: `${name} needs ${rule} parts, but it has ${argv.length}.` };
  });
  check("Login", "Has this client logged in?", () => (!s.noLogin ? { why: "This connection may send commands." } : spec!.noAuth ? { why: "AUTH is the login itself, so it is allowed." } : { stop: "NOAUTH Authentication required.", why: "The server wants a password first." }));
  check("Rights", "May this user do that?", () => (!s.readUser || spec!.read || spec!.noAuth ? { why: s.readUser ? `This user may send ${name}.` : "This user may do everything." } : { stop: `NOPERM User reader has no permissions to run the '${name.toLowerCase()}' command`, why: `This user may only send commands that read data. ${name} isn't in that group.` }));
  check("Memory", "Is there room for more data?", () => {
    if (!s.full) return { why: "The memory limit isn't reached." };
    if (s.replica) return { skip: true, why: "A replica leaves the memory limit to its primary (replica-ignore-maxmemory yes)." };
    return spec!.denyoom ? { stop: "OOM command not allowed when used memory > 'maxmemory'.", why: `The memory is full, and ${name} may need more of it.` } : { why: `The memory is full, but ${name} doesn't need more of it.` };
  });
  check("Replica", "May this server change its data?", () => (!s.replica ? { why: "This server is a primary." } : spec!.write ? { stop: "READONLY You can't write against a read only replica.", why: `This server is a replica, and ${name} can change data.` } : { why: `This server is a replica, but ${name} changes no data.` }));
  check("Loading", "Is the server ready?", () => (!s.loading ? { why: "All data is loaded." } : spec!.loading ? { why: `${name} is allowed while the server loads its data.` } : { stop: "LOADING Redis is loading the dataset in memory", why: "The server has just started and is still loading its data." }));
  return { checks, error };
}

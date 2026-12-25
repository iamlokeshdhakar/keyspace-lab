import type { LabMeta } from "./meta";

export const PROGRAMMING: LabMeta[] = [
  {
    id: "transactions",
    variants: [["race", "Two programs, one balance"], ["guarantees", "Mistakes and a crash"]],
    title: "Several commands as one",
    module: 25,
    mode: "Command simulator",
    blurb: "Let two programs take money from one account, command by command. Then break a transaction in three ways.",
    goal: "Shows when two programs disturb each other, and what is left of a transaction after a mistake or a crash.",
    start: {
      race: 'Press "A sends GET balance" and then "B sends GET balance". Now finish both. Is the balance right?',
      guarantees: 'Press "Move 30 from alice to bob", and read the answers and the log.',
    },
    limits: "You decide who sends the next command. On a real server, that depends on who arrives first. The rules and the bytes in the log are the real ones, and we compared them with Redis 7.0.15. In the lab, a crash always hits the end of the log.",
  },
  {
    id: "script",
    variants: [["eval", "Write and run a script"], ["cache", "Send it once, call it often"], ["functions", "Functions with a name"], ["slow", "A script that never ends"], ["cluster", "Three servers and one script"]],
    title: "Small programs inside Redis",
    module: 26,
    mode: "Command simulator",
    blurb: "Write a script in Lua, run it next to the data, and see what it does to everybody else.",
    goal: "Shows what a script does, what is left after a mistake, and when Redis refuses it.",
    start: {
      eval: 'Press "EVAL" until the stock is empty. Then choose another example.',
      cache: 'Press "EVALSHA" first. The server doesn\'t know the script yet. Then press "EVAL", and "EVALSHA" again.',
      functions: 'Press "FCALL" first. Then press "FUNCTION LOAD", and "FCALL" again.',
      slow: 'Press "EVAL". Then ask as another client: press "PING".',
      cluster: 'Press "EVAL". If the answer is MOVED, send it to the server that it names.',
    },
    limits: "The page has its own small Lua, which was compared with a real Redis 7.0.15. A few rare parts of Lua are missing. The clock stands still. A script with very many steps counts as one that never ends.",
  },
  {
    id: "messaging",
    variants: [["pubsub", "Pub/Sub next to a stream"], ["groups", "Groups that share the work"], ["keep", "Make the stream shorter"], ["recovery", "Crash and take over"], ["sharded", "Copies in a cluster"]],
    title: "Messages",
    module: 27,
    mode: "Visual simulation",
    blurb: "Lose a message, share work between workers, crash one of them, and count what one message costs a cluster.",
    goal: "Shows who gets a message, who misses it, and what happens to work that nobody has finished.",
    start: {
      pubsub: 'Press "PUBLISH". Then press "Disconnect" on mail, and publish again.',
      groups: 'Press "Read one" on ana, then on ben, then on indexer.',
      keep: 'Press "Read one" on ana. Then press "XTRIM MAXLEN 2", and read the log.',
      recovery: 'Press "Read one" on ana, and then "Work, crash before XACK".',
      sharded: 'Look at the copies for each message. Then press "SPUBLISH".',
    },
    limits:
      "Who gets a message, the limits for slow listeners, pending entries and the lag follow the source of Redis 8.12.2. Entry IDs are 1-0 and 2-0, not times. Time moves only when you press a button. Copies between servers are counted, not measured.",
  },
  {
    id: "search",
    variants: [["index", "An index follows your keys"], ["text", "Words, tags and numbers"], ["vector", "Nearest, with a filter"], ["hybrid", "Two searches, one list"], ["semantic", "A cache for questions"]],
    title: "Search bench",
    module: 28,
    mode: "Visual simulation",
    blurb: "Build an index, ask it by words, prices and meaning, and find out when a cache gives a wrong answer.",
    goal: "Shows how Redis finds data by what is in it, and where such a search goes wrong.",
    start: {
      index: 'Press "FT.CREATE". Then press "HSET p:4 (new)", and look at the lists.',
      text: 'Press one of the example queries. Then change it, and read the plan.',
      vector: 'Set "Price up to" to 60. Then press "Filter in your program".',
      hybrid: "Compare list 1 and list 2 with the new list. Then type another word.",
      semantic: 'Move "Similarity needed" up and down, and watch the cost.',
    },
    limits:
      "The products, the vectors with two numbers and the similarities are invented. The search language has only its most important parts, without stems. Scores count words only, with the BM25 formula and the usual numbers 1.2 and 0.75. The vector search compares all products, so it never misses one. It follows the documentation of Redis Search and was not compared with a real server.",
  },
];

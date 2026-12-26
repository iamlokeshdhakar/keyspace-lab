/** The practice projects, in the order of the page. Each one has its own screen in src/screens. */
export interface Project {
  id: string;
  title: string;
  /** One sentence for the list of projects. */
  decision: string;
  /** The two sentences of the heading on its page. */
  heading: [string, string];
  intro: string;
  /** What to read or try first: ids of lessons and labs. */
  lessons: string[];
  labs: string[];
  /** Pages of the official docs, without https://redis.io/docs/latest/. */
  docs: [title: string, path: string][];
  /** What the page leaves out or makes simpler. */
  limits: string;
}
export const projectPath = (id: string) => `/system-design/${id}`;
export const DOCS = "https://redis.io/docs/latest/";
export const PROJECTS: Project[] = [
  {
    id: "rate-limiter", title: "Rate limiter", decision: "Stop a user from sending too many requests, for example more than 10 a minute. You choose how to count, and what happens when Redis is down.",
    heading: ["Build a rate limiter", "Step by step"],
    intro: "A rate limiter is a rule that stops somebody from sending too many requests. For example: each user may send 10 requests a minute. On this page you choose how to count the requests, and you see what each choice lets through.",
    lessons: ["strings-counters", "expiration-commands", "tx-scripts", "lua-eval", "cluster-slots"], labs: ["string", "script"],
    docs: [["Rate limiter", "develop/use-cases/rate-limiter/"], ["INCR, with a rate limiter", "commands/incr/"], ["Scripting with Lua", "develop/programmability/eval-intro/"]],
    limits: "The requests are made up. The numbers show how each way of counting works, and not how many requests a real server can handle.",
  },
  {
    id: "short-links", title: "Short links", decision: "Turn long web addresses into short ones, and answer popular links from memory.",
    heading: ["Build short links", "Few letters, many visits"],
    intro: "A long web address is hard to type and to share. A short link like go.example/k7Qp2 leads to the same page. On this page you decide how to make the codes, where to keep the addresses, and what happens when somebody tries out codes.",
    lessons: ["strings-basics", "strings-counters", "cache-strategies", "eviction-policies", "problem-stampede"], labs: ["string", "eviction", "cache-strategy"],
    docs: [["SET and its options", "commands/set/"], ["Key eviction", "develop/reference/eviction/"], ["Bloom filter", "develop/data-types/probabilistic/bloom-filter/"]],
    limits: "The visits are made up: a few links get most of them, as on many real sites. The time that a database needs is not measured.",
  },
  {
    id: "leaderboard", title: "Leaderboard", decision: "Show the best players of a game, and each player's own place.",
    heading: ["Build a leaderboard", "Who is first, and where are you?"],
    intro: "A game has many players. Everybody wants to see the ten best ones and their own place, right after each round. On this page you choose what a score means, who wins when two players have the same, and what to do when one server is not enough.",
    lessons: ["zset-basics", "zset-ranks", "zset-ranges", "zset-skiplist", "problem-big-keys"], labs: ["skiplist", "read-range"],
    docs: [["Leaderboards", "develop/use-cases/leaderboard/"], ["Sorted sets", "develop/data-types/sorted-sets/"], ["ZADD and its options", "commands/zadd/"], ["ZUNIONSTORE", "commands/zunionstore/"]],
    limits: "The board on this page has eight players. The number of steps for millions of players is calculated, not measured.",
  },
  {
    id: "login-sessions", title: "Login sessions", decision: "Remember who is logged in, and log people out after a while.",
    heading: ["Build login sessions", "Remember people, but not forever"],
    intro: "After the login, a website has to remember who you are. It gives your browser a long random text, and keeps the rest itself. On this page you decide where this memory is, when a login ends, and how somebody can log out on all devices.",
    lessons: ["hashes-basics", "hashes-field-ttl", "expiration-commands", "eviction-policies", "persistence-compare"], labs: ["hash", "expiration"],
    docs: [["Session storage", "develop/use-cases/session-store/"], ["EXPIRE", "commands/expire/"], ["Hashes", "develop/data-types/hashes/"]],
    limits: "This page is about Redis. A real login also needs a safe way to keep passwords, cookies that scripts can't read, and an encrypted connection.",
  },
  {
    id: "job-queue", title: "Job queue", decision: "Put slow jobs in a line, and don't lose one when a worker crashes.",
    heading: ["Build a job queue", "Lose nothing, repeat nothing"],
    intro: "Some work is too slow to do while a user waits, for example making a video smaller. So the website writes down the job, and another program does it later. On this page you crash that program and see which designs lose the job.",
    lessons: ["lists-queue", "streams-basics", "streams-groups", "streams-recovery", "streams-keep"], labs: ["list", "stream"],
    docs: [["Job queue", "develop/use-cases/job-queue/"], ["LMOVE", "commands/lmove/"], ["Streams and consumer groups", "develop/data-types/streams/"]],
    limits: "Time moves only when you press a button. A real worker waits for the next job with a command that blocks, such as XREADGROUP with BLOCK.",
  },
  {
    id: "locks", title: "Locks between servers", decision: "Make sure that only one server does a job at a time.",
    heading: ["Build a lock", "One server at a time"],
    intro: "Three servers run the same program. Every night at two o'clock, one of them should send the invoices, and only one. On this page you build a lock for that, break it in several ways, and decide how much safety this job needs.",
    lessons: ["lock-basics", "lock-fencing", "lock-redlock", "tx-scripts", "replication-failover"], labs: ["lock", "replication"],
    docs: [["Distributed locks", "develop/clients/patterns/distributed-locks/"], ["SET with NX and PX", "commands/set/"], ["DELEX", "commands/delex/"]],
    limits: "The times are examples that you can change. All clocks on this page run at the same speed, which real clocks do only roughly.",
  },
  {
    id: "visitor-counter", title: "Live visitor counter", decision: "Count visits and visitors while they happen.",
    heading: ["Build a visitor counter", "Count people, not only clicks"],
    intro: "A news site wants to see at every moment how many people read an article. Counting clicks is easy. Counting people is harder, because one person can click many times. On this page you choose between an exact number and very little memory.",
    lessons: ["strings-counters", "hyperloglog", "bitmaps", "problem-hot-keys", "probabilistic"], labs: ["hll", "bitmap", "sketch"],
    docs: [["HyperLogLog", "develop/data-types/probabilistic/hyperloglogs/"], ["Bitmaps", "develop/data-types/strings/bitmaps/"], ["PFCOUNT", "commands/pfcount/"]],
    limits: "The visitors are numbers that the page makes up. The estimates come from the same method that Redis uses.",
  },
  {
    id: "who-is-online", title: "Who is online", decision: "Show which users are here now or were here a minute ago.",
    heading: ["Build a list of who is online", "Here now, or just gone?"],
    intro: "A chat shows a green dot beside everybody who is online. But a phone that loses its connection can't say goodbye. On this page you find out from silence that somebody has left, and decide how quickly the dot should disappear.",
    lessons: ["expiration-commands", "zset-ranges", "expiration-in-practice", "expiration-messages", "choosing-a-type"], labs: ["expiration", "read-range"],
    docs: [["ZRANGEBYSCORE and ranges", "commands/zrange/"], ["ZREMRANGEBYSCORE", "commands/zremrangebyscore/"], ["Keyspace notifications", "develop/pubsub/keyspace-notifications/"]],
    limits: "The lost signals follow a fixed pattern, so that you see the same picture each time. In a real network they come by chance.",
  },
  {
    id: "notifications", title: "Notifications", decision: "Send messages to people who are online, and keep them for people who aren't.",
    heading: ["Build notifications", "Now, or when you come back"],
    intro: "Somebody answers your comment, and a small number appears on the bell. This should happen at once if the page is open, and later if it isn't. On this page you send messages to a user who comes and goes, and make sure that none gets lost.",
    lessons: ["pubsub", "pubsub-sharded", "streams-basics", "streams-keep", "net-buffers"], labs: ["messaging", "stream"],
    docs: [["Pub/Sub", "develop/pubsub/"], ["Streams", "develop/data-types/streams/"], ["XADD with MAXLEN", "commands/xadd/"]],
    limits: "This page covers the way through Redis. Messages on the lock screen of a phone go through a service of Apple or Google, which is not shown.",
  },
  {
    id: "correct-cache", title: "Keeping a cache correct", decision: "Make sure that people don't see old data after a change.",
    heading: ["Keep a cache correct", "When the price changes"],
    intro: "A shop keeps prices in Redis, because the database is slow. Then somebody changes a price in the database, and Redis still has the old one. On this page you decide how old a price may be, and look for the moments in which an old price comes back.",
    lessons: ["cache-strategies", "cache-invalidation", "cache-stampedes", "net-client-caching", "scale-read-replicas"], labs: ["cache-strategy", "stampede"],
    docs: [["Client-side caching", "develop/clients/client-side-caching/"], ["Cache-aside", "develop/use-cases/cache-aside/"], ["DEL", "commands/del/"]],
    limits: "The page goes through every order in which two programs can do their steps. It doesn't say how often each order happens in a real shop.",
  },
  {
    id: "busy-cache", title: "A cache for very high traffic", decision: "Share the work between many Redis servers, even when everybody wants the same key.",
    heading: ["Build a cache for very high traffic", "When everybody wants the same"],
    intro: "A ticket shop has ten times more visitors than usual, and half of them look at the same concert. On this page you add servers and see when this helps and when it doesn't. Then you find a way for the one key that everybody wants.",
    lessons: ["cluster-slots", "problem-hot-keys", "scale-read-replicas", "problem-avalanche", "net-large-replies"], labs: ["cluster", "stampede", "eviction"],
    docs: [["Scale with Redis Cluster", "operate/oss_and_stack/management/scaling/"], ["Client-side caching", "develop/clients/client-side-caching/"], ["Redis benchmark", "operate/oss_and_stack/management/optimization/benchmarks/"]],
    limits: "How much one server can handle is a number that you set. Measure it with your own commands and values before you buy servers.",
  },
  {
    id: "service-messages", title: "Messages between services", decision: "Let several programs share a stream of messages, and handle each one.",
    heading: ["Send messages between services", "Every program at its own speed"],
    intro: "An online shop has several programs. After an order, one program updates the stock, one sends an email, and one counts sales. On this page you connect them with a stream, stop one of them for hours, and see what it finds when it comes back.",
    lessons: ["pubsub", "streams-groups", "streams-recovery", "streams-keep", "streams-structure"], labs: ["stream", "messaging"],
    docs: [["Streams and consumer groups", "develop/data-types/streams/"], ["XTRIM", "commands/xtrim/"], ["XACK", "commands/xack/"]],
    limits: "The page shows one shop with three programs. It doesn't compare Redis with other systems for messages.",
  },
  {
    id: "global-limiter", title: "Rate limiter for several countries", decision: "Keep one limit for a user when your servers are far apart.",
    heading: ["One limit for several countries", "Quick, or exact?"],
    intro: "Your service runs in Frankfurt, Virginia and Singapore. A user may send 100 requests a minute, no matter where they arrive. A question to another continent takes time. On this page you choose between a quick answer and an exact count.",
    lessons: ["strings-counters", "perf-latency", "replication-lag", "tx-scripts", "design-method"], labs: ["network", "replication"],
    docs: [["INCR, with a rate limiter", "commands/incr/"], ["Active-Active databases", "operate/rs/databases/active-active/"], ["Replication", "operate/oss_and_stack/management/replication/"]],
    limits: "The times between the countries are round examples. The page sends the same requests through each design, once a second.",
  },
];

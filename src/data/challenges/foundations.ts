import { items, near, type Challenge } from "./kit";

const WAIT = ["They wait", "They don't"];
const HOME = ["PostgreSQL only", "PostgreSQL + Redis cache", "Redis only"];

export const FOUNDATIONS: Challenge[] = [
  {
    id: "keep-last-five",
    lesson: "what-is-redis",
    type: "terminal",
    title: "Keep the last five",
    prompt: "The list `visits` holds five page views, with the newest at the front. Now a visitor opens the page `/pricing`. Add it at the front of the list. Then keep only the newest five page views.",
    hint: "You need the two commands from the example in this lesson. `LPUSH` adds a value at the front. `LTRIM` keeps the values between two positions. Counting starts at 0, so the first five values have the positions 0 to 4.",
    setup: ["RPUSH visits /home /blog /about /docs /jobs"],
    goals: [
      { label: "`/pricing` is at the front of the list", ok: (r) => items(r, "visits")[0] === "/pricing" },
      { label: "The list has exactly five page views", ok: (r) => items(r, "visits").length === 5 },
      { label: "After `/pricing` come `/home`, `/blog`, `/about` and `/docs`", ok: (r) => items(r, "visits").slice(1, 5).join() === "/home,/blog,/about,/docs" },
    ],
    solution: ["LPUSH visits /pricing", "LTRIM visits 0 4"],
  },
  {
    id: "who-waits",
    lesson: "server-anatomy",
    type: "choice",
    title: "Who has to wait?",
    prompt: "Many clients send small, quick commands to one Redis server. At the same time, the server has another piece of work to do. Do the clients have to wait until that work is finished?",
    hint: "For each line, ask: who does this work? If the main thread does it, everybody waits. If a helper does it, nobody waits. The table in this lesson has most of the answers.",
    items: [
      { text: "Somebody sends `KEYS *`, and there are ten million keys", options: WAIT, answer: "They wait", why: "The main thread runs every command. It has to list all ten million keys before it can do anything else." },
      { text: "The child process writes the snapshot file", options: WAIT, answer: "They don't", why: "The child process is a helper. The main thread goes on with the commands." },
      { text: "The child process is started, and there is a lot of data", options: WAIT, answer: "They wait", why: "The main thread has to start the child process. The more data there is, the longer that takes. It is only a short moment, but everybody waits." },
      { text: "Somebody deletes a set of a million members with `UNLINK`", options: WAIT, answer: "They don't", why: "The main thread only removes the key. A background thread frees the memory of the members." },
      { text: "Somebody deletes the same set with `DEL`", options: WAIT, answer: "They wait", why: "With normal settings, the main thread frees the memory of all the members itself before it answers." },
      { text: "A replica (a server with a copy of the data) is slow and hasn't got the newest changes yet", options: WAIT, answer: "They don't", why: "The main thread sends each change to the replica, but it doesn't wait until the replica has it." },
    ],
  },
  {
    id: "visit-bytes",
    lesson: "redis-vs-others",
    type: "answer",
    title: "Count the bytes",
    prompt: "A list holds 1,000 page views, and each one has 40 bytes. In Memcached, the whole list is one value. Your program wants to add one page view, and the oldest one is thrown away. So it reads the whole list and then writes a list of 1,000 page views back. How many bytes travel over the network in total? Count only the page views themselves.",
    hint: "How many bytes does the whole list have? It travels two times: once to your program and once back. An example with other numbers: 10 page views of 5 bytes are 50 bytes. There and back, that makes 100 bytes.",
    unit: "bytes",
    ok: near(80000, 0),
    solution: "80000",
    explain: "The list has 1,000 × 40 = 40,000 bytes. It travels two times, so that makes 80,000 bytes. With a Redis list, the command `LPUSH` sends only the new page view: 40 bytes.",
  },
  {
    id: "place-the-data",
    lesson: "where-redis-fits",
    type: "choice",
    title: "Place the data",
    prompt: "An online shop has six kinds of data. Where should each one be? \"PostgreSQL + Redis cache\" means that PostgreSQL keeps the real data and Redis keeps a copy of a part of it.",
    hint: "Ask the questions from this lesson. Is it a disaster if the last changes are lost? Then PostgreSQL has to keep the real data. Is it too big for memory? Then it can't be in Redis. Do people read the same few things again and again? Then a copy in Redis helps.",
    items: [
      { text: "Orders and payments", options: HOME, answer: "PostgreSQL only", why: "Nothing may be lost, and an order needs a customer and a product that exist. PostgreSQL checks that." },
      { text: "Login sessions that end after 30 minutes", options: HOME, answer: "Redis only", why: "You always look them up by their ID, and they are small. If one is lost, the customer logs in again." },
      { text: "The product pages: people open the same 500 pages 2,000 times a second", options: HOME, answer: "PostgreSQL + Redis cache", why: "The product data must not be lost, so PostgreSQL keeps it. Copies of the 500 popular pages fit easily into memory." },
      { text: "A counter for each visitor: how many requests did they send in this minute?", options: HOME, answer: "Redis only", why: "The number changes with every request, and after a minute nobody needs it. If it is lost, you just start to count again." },
      { text: "Every click of the last eight years, for reports", options: HOME, answer: "PostgreSQL only", why: "This is far too big for memory, and people rarely read it. Every report also asks a new question." },
      { text: "The list \"most viewed today\"", options: HOME, answer: "Redis only", why: "It changes with every page view, and Redis has a type for it: the sorted set. If it is lost, it fills up again." },
    ],
  },
];

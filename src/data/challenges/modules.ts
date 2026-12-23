import { near, type Challenge } from "./kit";

const PATHS = ["$.visits", "$..total", "$.cart.total", "$.cart.items[1]", "$.cart.items[2]"];
const SKETCHES = ["Bloom or cuckoo filter", "HyperLogLog", "Count-min sketch", "Top-k"];
const SLICES = ["Sparse", "Dense, 16 places", "Dense, 4,096 places"];

export const MODULES: Challenge[] = [
  {
    id: "json-paths",
    lesson: "json",
    type: "choice",
    title: "Find the path",
    prompt: "The key `user:1` holds this document: `{\"visits\": 41, \"cart\": {\"items\": [\"pen\", \"ink\"], \"total\": 12.5}, \"gift\": {\"total\": 3}}`. Which path fits?",
    hint: "One dot goes one step down. Two dots look everywhere in the document. The first item of a list has the number 0.",
    items: [
      { text: "Add 1 to the number of visits", options: PATHS, answer: "$.visits", why: "visits is directly in the document, so one step is enough." },
      { text: "Read the total of the cart, but not that of the gift", options: PATHS, answer: "$.cart.total", why: "The path goes into cart first, and then to total." },
      { text: "Read every total in the document", options: PATHS, answer: "$..total", why: "Two dots find total at every place: 12.5 and 3." },
      { text: "Change the second item, ink", options: PATHS, answer: "$.cart.items[1]", why: "Counting starts at 0, so the second item has the number 1." },
    ],
  },
  {
    id: "bloom-size",
    lesson: "probabilistic",
    type: "answer",
    title: "How large is the filter?",
    prompt: "You expect 5 million names. A wrong yes is fine for 1% of the unknown names. The filter doesn't have to grow. About how many MB does it need? Use the table in the lesson, and 1 MB = 1,000,000 bytes.",
    hint: "Multiply the names by the bits for each item. A byte has 8 bits.",
    unit: "MB",
    ok: near(6, 0.3),
    solution: "6",
    explain: "5,000,000 × 9.6 bits = 48,000,000 bits. Divided by 8, that is 6,000,000 bytes, or 6 MB.",
  },
  {
    id: "pick-a-sketch",
    lesson: "sketch-counts",
    type: "choice",
    title: "Which one do you take?",
    prompt: "All these questions are about hundreds of millions of events. A small mistake is fine. Which structure answers each question?",
    hint: "Is the question \"was it there\", \"how many different\", \"how often\" or \"which ones\"?",
    items: [
      { text: "Has this phone already seen this advertisement?", options: SKETCHES, answer: "Bloom or cuckoo filter", why: "It is a question with yes or no about one item." },
      { text: "How many different phones opened the app today?", options: SKETCHES, answer: "HyperLogLog", why: "It counts different things and forgets which ones they were." },
      { text: "How often was the word \"weather\" searched today?", options: SKETCHES, answer: "Count-min sketch", why: "You know the word and want its number." },
      { text: "Which 20 words were searched most?", options: SKETCHES, answer: "Top-k", why: "You don't know the words yet. Top-k keeps the list of the most frequent ones." },
    ],
  },
  {
    id: "array-slices",
    lesson: "arrays",
    type: "choice",
    title: "Sparse or dense?",
    prompt: "An array has the normal settings: a slice has 4,096 positions, and the sparse form is for up to 10 values. Which form does the first slice have in the end? The number of places in the dense form is a power of two.",
    hint: "First count the values. With more than 10, Redis needs places from the first to the last position. Then it takes the next power of two.",
    items: [
      { text: "3 values, at the positions 0, 1,000 and 4,000", options: SLICES, answer: "Sparse", why: "Three values are far below the limit. It doesn't matter how far apart they are." },
      { text: "11 values, at the positions 0 to 10", options: SLICES, answer: "Dense, 16 places", why: "The 11th value makes it dense. It needs 11 places, and the next power of two is 16." },
      { text: "11 values, at the positions 0, 400, 800 and so on up to 4,000", options: SLICES, answer: "Dense, 4,096 places", why: "Redis needs places from position 0 to 4,000. That is the whole slice: about 32 KB for only 11 values." },
    ],
  },
  {
    id: "vsim-order",
    lesson: "vector-sets",
    type: "order",
    title: "In the right order",
    prompt: "You search for the 10 dresses that are most similar to a red one, with `VSIM ... COUNT 10 EF 50`. Put the steps in the right order.",
    hint: "The search begins where there are only a few points, and ends where all points are.",
    steps: [
      "Your program sends the numbers of the red dress",
      "Redis starts at a point on the highest layer",
      "It goes from point to point, always nearer, and then one layer down",
      "On the lowest layer it collects the 50 nearest points that it finds",
      "It sends back the 10 nearest of them",
    ],
    explain: "The upper layers only help to come near quickly. The care, EF, counts on the lowest layer, where all points are.",
  },
  {
    id: "ts-day",
    lesson: "time-series",
    type: "answer",
    title: "One day of samples",
    prompt: "A sensor sends the same number exactly every second, for a whole day. A day has 86,400 seconds. About how many bytes does Redis need for these samples? Count 2 bits for each one.",
    hint: "Do it as in the example with one hour. First multiply by 2 bits, then divide by 8.",
    unit: "bytes",
    ok: near(21600, 200),
    solution: "21,600",
    explain: "86,400 × 2 bits = 172,800 bits. Divided by 8, that is 21,600 bytes. Without compression it would be 86,400 × 16 = 1,382,400 bytes.",
  },
];

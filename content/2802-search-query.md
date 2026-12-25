---
title: Querying, scoring and aggregating
minutes: 12
summary: A query can ask for words, categories and prices together. Redis puts the best result first, and a rare word in a short text counts most. With FT.AGGREGATE you get sums and averages without loading the documents. With FT.EXPLAIN and FT.PROFILE you find out why a query is wrong or slow.
versions: The formula BM25STD is called by this name since Redis 8.4. Before, it was called BM25.
objectives:
- Put words, tags and prices into one query
- Say why one result comes before another
- Find out why a query is slow
concepts:
- Search index
- Search score
- BM25
- Aggregation
- Stop word
---
## problem: The right thing on page four

A customer types "wireless keyboard". Your shop shows 300 products with one of these words, and the keyboards are on page four. No result is wrong. But the customer leaves.

So a search has three jobs. It must find the right products, show the best ones first, and be quick.

## concept: A small language for questions

You write the conditions one after another. A space means **and**.

| You write | Redis finds |
|---|---|
| `wireless keyboard` | Both words, in any order |
| `keyboard\|mouse` | One of the two words, or both |
| `wireless -speaker` | "wireless", but without "speaker" |
| `"noise cancelling"` | The two words next to each other |
| `key*` | Words that start with "key" |
| `@category:{audio}` | The tag audio |
| `@price:[50 100]` | From 50 to 100. With `(100`, the 100 itself is not included |

**Always add `DIALECT 2`.** Redis has several versions of this language, and it still starts with the oldest one. The same text can mean something else there. `-hello world` leaves out both words in dialect 1, but only "hello" in dialect 2.

## example: Words, a category and a price

```text
FT.SEARCH idx "wireless @category:{audio} @price:[0 $max]"
  PARAMS 2 max 100 RETURN 2 title price LIMIT 0 10 DIALECT 2
```

1. `PARAMS 2 max 100` puts 100 in the place of `$max`. The `2` counts the name and the value.
2. `RETURN 2 title price` asks for two fields only.
3. `LIMIT 0 10` means: begin at the first result, and give me 10. That is also what you get without `LIMIT`.

Put everything that a user types into `PARAMS`, and not into the query itself. Otherwise the minus in a product name can become a "without".

## visual: Try the queries

The lab has ten products. The table at the bottom shows which lists Redis reads for your question.

:::lab search text

1. Look at `wireless speaker`. How many entries does Redis read, and how many products are found?
2. Type `wireless`. Five products have the word, once each. Which one comes first? Look at the length of its title.
3. Press `speaker|microphone`. One product has both words. Where is it?
4. Type `noise cancelling` without quotation marks, and then press `"noise cancelling"`. What changes in the plan?
5. Press `@category:{sport} @category:{home}`. Then type `@category:{sport|home}`. Which one means "both"?
6. Type `quiet the office`. Which word is not in the plan?

:::reveal What you should see
1. Eight entries in two lists, and two products. The other products are never opened.
2. The keyboard, because its title has only two words.
3. In first place. Its score is the sum for both words.
4. `INTERSECT` means "all of these words". `EXACT` means "right next to each other". Here both find the same product.
5. The first one. It finds one product that has both tags. The second one finds three.
6. "the" is missing. It's a stop word.
:::

## concept: Why is this one first?

Redis gives each result a [[score|Search score]]. The usual formula is [[BM25]]. You don't have to know it by heart, but you should know its three ideas:

1. **A rare word counts more.** If half of your products are wireless, "wireless" says little. "microphone" says much more.
2. **More often is better, but only a little.** A word that stands there ten times isn't ten times as good.
3. **A short text counts more.** One of two words is more than one of twelve.

You can change the order:

- `title TEXT WEIGHT 5` in the schema makes the title more important than other fields.
- `SORTBY price ASC` sorts by the price and ignores the score.
- `WITHSCORES EXPLAINSCORE` shows how a score was calculated.

## example: Numbers instead of documents

You want the average price in each category. Don't load all products into your program to calculate it. Let Redis do it. This is an [[aggregation]]:

```text
> FT.AGGREGATE idx "keyboard|microphone" GROUPBY 1 @category
    REDUCE AVG 1 @price AS average
    SORTBY 2 @average DESC DIALECT 2
category audio   average 199
category office  average 84
```

Read it like steps, one after another: find the keyboards and microphones, put them into groups by category, calculate the average of each group, and sort the groups.

**The expensive word is `LOAD`.** Fields that are `SORTABLE` are at hand. For all others, Redis has to open the document of every row. With a million rows, that makes a quick query a very slow one.

## performance: Why is my query wrong, or slow?

**It finds the wrong things?** `FT.EXPLAIN idx "..." DIALECT 2` shows the plan and doesn't run it. You see how Redis has understood your question: which words must all be there (`INTERSECT`), and where one is enough (`UNION`).

**It's slow?** `FT.PROFILE idx SEARCH QUERY "..."` runs the query and shows the time of each part. Look for the part that reads most. Often it's one of these:

| Slow part | What helps |
|---|---|
| A short beginning like `co*`, which stands for many words | Ask for more letters |
| A word that nearly every document has | Add a tag or a price |
| Only a "without", such as `-speaker` | Add something that must be there |
| Sorting by a field that isn't `SORTABLE` | Make it `SORTABLE` |

And ask for less: `RETURN` only the fields that you show, and don't let people go to page 500. For that page, Redis must first find and sort everything before it.

## application: Who has to wait?

A query on the main thread makes all other clients wait. With the setting `search-workers`, extra threads do this work. The documentation names 0 as the default in one place and more than 0 in another. So ask your own server: `CONFIG GET search-workers`.

Inside [a transaction](/learn/tx-multi) or a script, a query always runs on the main thread. If your data is spread over several servers, Redis refuses it there with an error.

**In a cluster**, each server has an index for its own documents. A question goes to all of them, and the answers are put together. So more servers give you room for more data. But each search still makes work for every server.

## internals: A thread that may not touch the data

This part is for people who like to read code. You don't need it for the questions.

A module makes its commands with `RM_CreateCommand()`. If a thread does the work, `RM_BlockClient()` lets the client wait while Redis goes on with others. The thread can't simply read a hash. It first needs the big lock, with `RM_ThreadSafeContextLock()`.

## check: Check yourself

:::quiz
? Two titles have the word "wireless" once. One title has 2 words, the other has 12. Which comes first?
- [x] The short one
- [ ] The long one
- [ ] The one that was stored first
> In the short title, the word is a larger part of the text.
? A query finds nothing, but you are sure that one product fits. What do you try first?
- [ ] Delete the index and build it again
- [x] FT.EXPLAIN
- [ ] Add more servers
> It shows how Redis has read your question. A minus may have become a "without", or a word may be a stop word.
? FT.AGGREGATE with LOAD * needs 20 seconds. What is a likely reason?
- [ ] The formula for the score is slow
- [x] Redis opens the document of every row
- [ ] There are too many categories
> Load only what you need. Or make these fields SORTABLE, so that they are at hand.
:::

## challenge: Which query is it?

:::challenge query-match

## next: The same meaning in other words

"Headset" doesn't find "headphones", because it's another word. Next you'll search by meaning, and then put both ways together.

## refs
- src: module.c RM_CreateCommand | How a module makes a command
- src: module.c RM_BlockClient | A client waits while a thread works
- src: module.c RM_ThreadSafeContextLock | A thread asks for the big lock
- doc: https://redis.io/docs/latest/develop/ai/search-and-query/advanced-concepts/query_syntax/ | The language for queries
- doc: https://redis.io/docs/latest/develop/ai/search-and-query/advanced-concepts/dialects/ | What the dialects change
- doc: https://redis.io/docs/latest/develop/ai/search-and-query/advanced-concepts/scoring/ | The formulas for the score
- doc: https://redis.io/docs/latest/commands/ft.aggregate/ | FT.AGGREGATE
- doc: https://redis.io/docs/latest/commands/ft.profile/ | FT.PROFILE
- doc: https://redis.io/docs/latest/develop/ai/search-and-query/advanced-concepts/transactions/ | Queries in transactions and clusters

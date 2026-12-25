---
title: Semantic caching and retrieval
minutes: 12
summary: A semantic cache gives an old answer again when a new question means nearly the same. This saves calls to a language model. But near isn't the same, so it can give a wrong answer. You choose the limit by what a mistake costs, and a filter must keep customers apart.
objectives:
- Decide whether such a cache is worth its mistakes
- Choose a limit from costs, not by feeling
- Keep the answers of different customers apart
concepts:
- Semantic cache
- Threshold
- Vector
- Distance
- Language model
- Retrieval
---
## problem: The same question in forty ways

The help chat of your shop asks a [[language model]] for every answer. Each call takes two seconds and costs money. And half of the questions are the same few:

- "How do I reset my password?"
- "Forgot my password"
- "I can't log in, need a new password"

A normal cache compares letter by letter. For it, these are three different questions, and the model has to answer each one.

## concept: Near enough counts as the same

Think of an experienced person at a help desk. They don't wait for the exact words. "Ah, the password. Here is what you do."

A [[semantic cache]] works like this:

```text
question -> vector -> nearest old question
   similar enough      -> give the old answer
   not similar enough  -> ask the model, and store the answer
```

You decide what "similar enough" is. This limit is called the [[threshold]].

:::note trap
You often think in **similarity**, but Redis gives you a **distance**. With `COSINE`, the distance is 1 minus the similarity. So a similarity of 0.90 is a distance of 0.10, and a small distance is good.
:::

There is one big difference to a normal cache. There, a key fits or it doesn't. Here, a hit can be **wrong**. "How do I reset my PIN?" is very near to "How do I reset my password?", but the answer isn't the same.

## example: Look for an old answer

Each answer is a hash with the question, its vector, the answer and the customer. The index has `customer` as `TAG` and `v` as `VECTOR` with `COSINE`.

```text
FT.SEARCH cache "(@customer:{c42})=>[KNN 1 @v $q AS d]"
  PARAMS 2 q "<the numbers of the question>" RETURN 2 answer d DIALECT 2
```

Your program then looks at `d`. If it is 0.10 or less, it takes the answer. If not, it asks the model and stores the new answer:

```text
HSET cache:91 question "..." answer "..." customer c42 v "<numbers>"
EXPIRE cache:91 86400
```

`EXPIRE` lets the answer disappear after one day. So a wrong or old answer doesn't stay forever.

## visual: Where do you draw the line?

Twelve new questions come in. Without a cache, the model answers all twelve, so that costs 12 calls. The similarities in this lab are invented.

:::lab search semantic

1. The similarity needed is 0.85. How many answers are wrong? Read these rows. What do these questions have in common with the old ones?
2. Compare "Cost with the cache" and "Cost without a cache". One wrong answer costs as much as 20 calls here. Is this cache a good idea?
3. Move "Similarity needed" to 0.92. What do you win, and what do you lose?
4. Tick "Only answers of the same customer". Which row changes? Could a higher limit have done that?
5. Press "Change the price of Pro". The similarities stay the same. What is wrong now?

:::reveal What you should see
1. Four. Nearly all words are the same, but one word is different and changes the answer: PIN, Team, not. And one question belongs to another customer.
2. No. It costs 82, and without a cache it costs 12.
3. Only one wrong answer is left, and the cost is 28. But three right answers from the cache are gone, too.
4. "What is the status of my order?" No limit helps here, because the similarity is 1.00. Only the filter does. Now the cost is 9, less than without a cache.
5. The cache still gives the old price. The question fits, but the answer is out of date.
:::

## concept: Three things that no limit can do

**1. It can't see that one small word changes everything.** "Can I cancel?" and "Can I not cancel?" are near, because all other words are the same. It's the same with numbers, names and dates. For some topics, it's better to have no such cache.

**2. It can't keep customers apart.** Everybody asks "What is the status of my order?" with the same words. So store the customer as a tag, and put it into the filter. Do the same with the language and with the version of the model.

**3. It can't know that something has changed.** Give every answer an end with `EXPIRE`. Also store which page an answer came from, as a tag. When the page changes, delete the answers with this tag.

## application: How to choose the limit

Redis has a cache service of its own, called LangCache. Its documentation names 0.85 as the default and 0.8 to 0.9 as a good range to begin. But this is **not a number that you can simply copy**. Another model gives other similarities for the same two sentences.

So do it with your own questions:

1. Take a few hundred real questions.
2. For each one, find the nearest older question.
3. A person decides: would the old answer have been right?
4. Count, for each possible limit, the right and the wrong answers from the cache.
5. Calculate the cost.

```text
1,000 questions in a day, and a wrong answer costs as much as 20 calls

limit 0.85:  400 right,  30 wrong,  570 calls   570 + 30 * 20 = 1,170
limit 0.92:  250 right,   4 wrong,  746 calls   746 +  4 * 20 =   826
no cache:                         1,000 calls                   1,000
```

At 0.85, the cache does more harm than good. At 0.92, it saves 174 calls in a day.

In a chat about cooking, a mistake costs little. In a chat about medicine, no saved call is worth a wrong answer.

**First try the simple way:** a normal cache, with the question in small letters and without extra spaces. It never mixes up two different questions. Maybe that's enough.

## concept: The other way: help the model

You can also use the same search to help the model, not to replace it. This is called [[retrieval]], or RAG:

1. Cut your help pages into short pieces, and store each piece with its vector.
2. When a question comes, find the five nearest pieces.
3. Give these five pieces to the model, together with the question.

Here, one piece that doesn't fit does little harm, because the model gets four others, too. [Hybrid search](/learn/search-vectors) is useful for this, because questions often have exact names in them.

:::note trap
Check in the filter who may read a piece. What a person may not see must never reach the model, because the model could repeat it.
:::

## performance: Where does the time go?

The search in Redis is the small part. Often the model that makes the vector takes longer. And **every** question needs this vector, also when the cache doesn't help.

So count both. If 20 of 100 questions find an old answer, you pay for 100 vectors and save 20 calls.

One answer needs about 3 KB for a vector with 768 numbers, plus the texts. A cache may lose something at any time. So set `maxmemory` and [a policy](/learn/eviction-policies), and keep data that you can't lose on another server.

## check: Check yourself

:::quiz
? You use COSINE and want a similarity of at least 0.9. Which results do you take?
- [x] Distance 0.1 or less
- [ ] Distance 0.9 or more
- [ ] Distance 0.9 or less
> The distance is 1 minus the similarity. Small means near.
? People of company A sometimes see answers for company B. What helps?
- [ ] A higher limit for the similarity
- [x] The company as a filter in the search
- [ ] A shorter time with EXPIRE
> The questions can be exactly the same. Then the similarity is 1, and no limit helps.
? A wrong answer costs you as much as 50 calls. The cache gives 10 right answers for each wrong one. Is it worth it?
- [ ] Yes, 10 to 1 is a good result
- [x] No, one mistake costs more than 10 right answers save
- [ ] Yes, if the cache gets more memory
> 10 saved calls, but 50 lost. Take a higher limit, or no such cache.
:::

## challenge: Is the cache worth it?

:::challenge semantic-cost

## next: You can find things now

You can find data by words, by numbers and by meaning. And you know what a cache costs that sometimes gives a wrong answer. Everyday caches make other mistakes. They keep a copy of a database, and the copy can become old.

## refs
- src: expire.c expireGenericCommand | EXPIRE gives an answer an end
- src: evict.c performEvictions | What Redis removes when the memory is full
- doc: https://redis.io/docs/latest/develop/use-cases/semantic-cache/ | A semantic cache with Redis
- doc: https://redis.io/docs/latest/develop/ai/langcache/concepts/ | The limit, and hits that are wrong
- doc: https://redis.io/docs/latest/develop/use-cases/memory-layer/ | Memory for conversations
- doc: https://redis.io/docs/latest/develop/ai/search-and-query/vectors/ | How distances are measured

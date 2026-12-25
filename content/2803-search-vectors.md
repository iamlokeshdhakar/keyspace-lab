---
title: Vector and hybrid search
minutes: 13
summary: A vector search finds things with a similar meaning, even if no word is the same. A filter belongs inside this search, or you get too few results. Hybrid search does a word search and a vector search, and joins the two lists by place.
versions: FT.HYBRID came with Redis 8.4, the index type SVS-VAMANA with 8.2, and the smaller SQ8 vectors for HNSW with 8.12.
objectives:
- Search by meaning, with a filter
- Choose between an exact and a fast index
- Join a word search and a vector search
concepts:
- Vector
- Nearest neighbour
- Distance
- HNSW
- Hybrid search
- Rank fusion
---
## problem: Something against noise

A customer types "something against noise on the train". Your best product for this is called "wireless headphones with noise cancelling". Only one word is the same. A search by words can't know that this is exactly what the customer wants. A person sees it at once.

## concept: Meaning as a place on a map

You know this from [vector sets](/learn/vector-sets): a model, outside of Redis, turns a text into a row of numbers. This row is called a [[vector]] or embedding. Texts with a similar meaning get similar numbers. So a text becomes a point on a map, and "similar" becomes "near".

A [[search index]] can store such vectors, too, next to words, tags and prices:

```text
FT.CREATE idx ON HASH PREFIX 1 p: SCHEMA category TAG price NUMERIC
  embedding VECTOR HNSW 6 TYPE FLOAT32 DIM 768 DISTANCE_METRIC COSINE
```

The `6` counts the words that follow: type, number of numbers, and how to measure the [[distance]].

Two rules:

- **One model for everything.** The question and the products must go through the same model.
- **A new model means new vectors.** If you change the model, you have to calculate all of them again.

## example: The three nearest under 60

```text
FT.SEARCH idx "(@price:[0 60])=>[KNN 3 @embedding $v AS d]"
  PARAMS 2 v "<the numbers of the question>" SORTBY d DIALECT 2
```

1. The part before `=>` is the filter: only products up to 60.
2. `KNN 3` means: the three [[nearest neighbours|nearest neighbour]].
3. `$v` is the vector of the question. It's sent as bytes.
4. `AS d` gives the distance a name, and `SORTBY d` puts the nearest first.

A small distance is good: 0 means the same place.

## visual: Where does the filter work?

This lab has a map with ten products and two numbers for each: how loud, and how far outdoors. The numbers are invented. A real model gives hundreds of numbers, and they have no names.

:::lab search vector

1. The cross is your question. Which three products are the nearest?
2. Set "Price up to" to 60. Are three products found?
3. Now press "Filter in your program". How many are left, and why?
4. Press "Nearest first, in batches". How many batches does Redis need?
5. Look at "Distances calculated" for this one and for "Filter first, then measure". Which is less work here?

:::reveal What you should see
1. The studio headphones, the headphones and the keyboard.
2. Yes: the keyboard, the noise machine and the speaker.
3. Only one. Your program took the three nearest, and two of them were too expensive.
4. Three. In each batch, Redis looks at the next three products and keeps those that fit.
5. "Filter first" needs 4 distances, because only four products pass the filter. The other way needs 10 in this lab.
:::

**So put the filter into the query**, and never after it. Redis then chooses between the two good ways by itself. If only a few documents pass the filter, it measures all of these. If many pass, it takes the nearest in batches.

## concept: Exact or fast?

| Type | How it searches | Take it when |
|---|---|---|
| `FLAT` | Compares the question with every vector | You have fewer than a million vectors, or the result must be exact |
| `HNSW` | Follows links from point to point | You have more than a million, and it may miss one now and then |

That's the advice of the Redis documentation. How [[HNSW]] finds its way, you have seen in [vector sets](/learn/vector-sets). There is a third type, `SVS-VAMANA`, for vectors that are stored in a smaller form.

With `HNSW`, begin with the setting `EF_RUNTIME`. It says how carefully Redis searches. The default is 10, and you can change it for each query. `M` (16) and `EF_CONSTRUCTION` (200) are fixed when you make the index.

**Measure it with your own data.** Take 100 real questions. Ask a `FLAT` index and an `HNSW` index. How many of the true neighbours does `HNSW` find? If it finds 950 of 1,000, the recall is 95%.

## concept: Words and meaning together

A search by meaning is bad at exact things: an order number, a name, or a word that the model has never seen. A search by words is good at that. [[Hybrid search]] does both.

But how do you join two lists? You can't add a score and a distance. That would be like adding a temperature and a weight. So only the **place** in each list counts. This is called [[rank fusion]] (RRF):

```text
points = 1 / (60 + place)        for each list, then add them

headphones:  place 2 in words, place 1 in meaning
             1/62 + 1/61 = 0.0161 + 0.0164 = 0.0325
noise machine:  only in meaning, place 2
             1/62 = 0.0161
```

A product that is good in both lists wins against one that is first in only one of them. Since Redis 8.4, one command does all of this: `FT.HYBRID`. 60 is its default.

:::lab search hybrid

1. The words are `wireless`, and the meaning is "quiet, for indoors". Which product is first in the new list? Which place does it have in each of the two lists?
2. The first in list 2 is only second in the new list. Why?
3. Type `headset`. What does the word search find now, and what is left in the new list?

:::reveal What you should see
1. The keyboard. It's first by words and fourth by meaning: 1/61 + 1/64 = 0.0320.
2. The studio headphones are not wireless, so they are in one list only. They get 1/61 = 0.0164.
3. Nothing, because no title has this word. But the search by meaning still finds four products.
:::

## performance: Vectors need a lot of memory

```text
768 numbers * 4 bytes             = 3,072 bytes for one vector
1,000,000 vectors * 3,072 bytes   = about 3 GB
```

The links of `HNSW` come on top, and the hash has its own copy of the vector, too.

Two things help. A model with fewer numbers needs less from the start. And [[quantization]] stores each number in 8 bits, not 32. For `HNSW` you write `COMPRESSION SQ8`, since Redis 8.12. The vectors in the index are then about a quarter as large, and the results are a little less exact.

## application: An index or a vector set?

| | Search index | Vector set |
|---|---|---|
| Where is the data? | In many hashes or JSON documents | In one key |
| Filter | Words, tags, prices, places | Rules about attributes |
| Together with words | Yes | No |
| In a cluster | Spread over all servers | On one server |

Take [a vector set](/learn/vector-sets) for "show me more like this". Take the index if the products are in Redis anyway and people also filter by price or category.

And ask yourself whether you need vectors at all. If a search by words already answers most questions, stay with it. A model costs money, and every question has to go through it first.

## check: Check yourself

:::quiz
? You ask for the 10 nearest products. Then your program throws away what is sold out. Sometimes only 2 are left. What do you change?
- [ ] Ask with a higher EF_RUNTIME
- [x] Put "in stock" into the query, before =>
- [ ] Change from HNSW to FLAT
> The filter must be part of the search. Then Redis goes on until 10 products fit.
? What can go wrong with HNSW, but not with FLAT?
- [ ] The distances are wrong
- [x] A true neighbour is missing
- [ ] Deleted documents are found
> What it finds is really near. But something nearer may be missing.
? Why does rank fusion look only at the places?
- [x] Because a score and a distance can't be added
- [ ] Because places need less memory
- [ ] Because a vector search has no order
> A score has no upper end, and a distance is best when it is small. "First" and "second" mean the same in both lists.
:::

## challenge: Join two lists

:::challenge fused-rank

## next: Answer a question only once

A vector search can also find a question that somebody has asked before. This saves money. But it can also give a wrong answer, as you'll see next.

## refs
- src: modules/vector-sets/hnsw.c hnsw_insert | An HNSW graph that you can read, from vector sets
- src: modules/vector-sets/vset.c VSIM_RedisCommand | The search in vector sets, with FILTER and TRUTH
- doc: https://redis.io/docs/latest/develop/ai/search-and-query/vectors/ | FLAT, HNSW, filters and SQ8
- doc: https://redis.io/docs/latest/commands/ft.hybrid/ | FT.HYBRID and how it joins lists
- doc: https://redis.io/docs/latest/develop/data-types/vector-sets/ | Vector sets

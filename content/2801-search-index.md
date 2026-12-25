---
title: An index over your hashes and JSON
minutes: 11
summary: Redis finds a value by its key, not by what is in it. With FT.CREATE you make an index for that. After that you write your hashes as before, and the index follows them by itself. It costs memory, and every write has a little more to do.
versions: The search commands are part of Redis Open Source since version 8.0. Before that you had to add them as a module called RediSearch, or use Redis Stack.
objectives:
- Create an index that follows your keys
- Choose the right type for a field
- Know what an index costs
concepts:
- Search index
- Schema
- Inverted index
- Stop word
- Stemming
---
## problem: Wireless, and under 60

Your shop has 200,000 products. Each one is a hash: `p:1`, `p:2`, and so on. If you know the key, Redis finds the product at once.

Now a customer wants "something wireless, under 60". There is no key with this name. You could read all 200,000 hashes, but that's far too slow. You could also keep [your own sets](/learn/sets-algebra) next to the products. That's fast, but every part of your program has to update them, and one day somebody forgets it.

## concept: The last pages of a book

Think of a thick cookbook. You don't read it all to find the recipes with rice. You look at the last pages. There stands: "rice: 12, 48, 103."

A [[search index]] in Redis works like this. For each word it has a list of the documents with this word. This is called an [[inverted index]], because it goes from the word to the document, and not the other way.

There is one big difference to a book: when you change a product, Redis changes the lists, too.

## example: Create an index and search

```text
> HSET p:3 title "portable wireless speaker" category audio price 59
> FT.CREATE idx ON HASH PREFIX 1 p: SCHEMA title TEXT category TAG price NUMERIC SORTABLE
OK
> FT.SEARCH idx "wireless @price:[0 60]" DIALECT 2
1) 1
2) p:3
3) title portable wireless speaker, category audio, price 59
```

1. `idx` is the name of the index.
2. `ON HASH PREFIX 1 p:` means: follow all hashes whose key starts with `p:`. The `1` says that one prefix comes next.
3. `SCHEMA` starts the list of fields, each with a type. This list is called the [[schema]].
4. The answer begins with the number of results. (It's written in a shorter way here.)

For [JSON documents](/learn/json) you write `ON JSON`, and a path for each field: `$.price AS price NUMERIC`.

If the server answers `unknown command 'FT.CREATE'`, it was installed without the search part.

## visual: Watch the lists

This lab has three products and shows the lists of the index. The names in curly brackets, like `{office}`, are categories.

:::lab search index

1. Press "FT.CREATE". What does the search for `wireless` find now?
2. Press "HSET p:4 (new)". Is the new product found, although the old ones aren't yet?
3. Press "Scan one old key" until no old key is left. What is `percent_indexed` now?
4. Press "HSET p:2 (change)". The title of `p:2` changes from "wireless speaker" to "party speaker". What happens to its number?
5. Press "DEL p:1", and then "Clean up". Which entries disappear?
6. Press "HSET user:1". Why does the index not change?

:::reveal What you should see
1. Nothing. `FT.CREATE` answers at once, and the old keys are read later, in the background.
2. Yes, at once. It is even number 1.
3. 1.00, which means all of it. The search finds `p:4`, `p:1` and `p:2`.
4. Number 3 is marked as deleted, and `p:2` gets the new number 5. Three old entries stay in the lists, but the search leaves them out.
5. The six old entries of number 2 and number 3. Before "Clean up", they still took memory.
6. The key doesn't start with `p:`.
:::

## concept: The type decides what you can ask

| Type | Good for | What Redis does with the value |
|---|---|---|
| `TEXT` | Titles, descriptions | Makes small letters, cuts it into words, finds the stems |
| `TAG` | Categories, states, order numbers | Keeps it whole. In a hash, a comma separates several tags |
| `NUMERIC` | Prices, dates | Can find "from 40 to 60" |
| `GEO` | Places on the map | Can find "within 5 km" |

With `TEXT`, two more things happen:

- **[[Stemming]]:** Redis also stores the stem of a word. So "speakers" finds "speaker".
- **[[Stop words|Stop word]]:** very common words like "the" and "for" are left out. They stand nearly everywhere, so they don't help.

:::note trap
Many people take `TEXT` for everything. Take `TAG` for a value that you compare as a whole, such as `paid` or `A-1027`. As `TEXT`, `A-1027` is cut into two words. A tag also needs less memory: 1 to 2 bytes for each entry, says the documentation. An entry for a word needs at least 6.
:::

There is also a type `VECTOR`, for the meaning of a text. It has [its own lesson](/learn/search-vectors).

## performance: What does an index cost?

- **Time for each write.** A new product with a title of six words means entries in six lists. Redis does this before it answers. So put only fields into the schema that you search.
- **Memory.** It depends on your texts, so don't guess. Load a part of your real data and read the sizes with `FT.INFO idx`.
- **`SORTABLE`** keeps a second copy of the value, so that sorting is fast. Good for a price, bad for a long description.

**Changing the fields later:** make a new index next to the old one. Wait until `percent_indexed` is 1. Your program should ask an alias and not the index itself: `FT.ALIASUPDATE products idx2` then moves the name `products` to the new index. Nobody notices it. `FT.DROPINDEX idx` removes the old one, and your hashes stay.

## application: Do you need an index?

- **Yes**, if the data is in Redis anyway and people search it by several fields.
- **No**, if you always look for one thing, for example a user by email. One more key does it: `email:ana@example.com` holds the number of the user.
- **No**, for a list of the best players. [A sorted set](/learn/zset-ranks) is made for that.
- **Be careful**, if Redis is only your cache. The search knows only what is in Redis at this moment. A product that [was removed to save memory](/learn/eviction-policies) isn't found.

And always write a `PREFIX`. Without it, the index follows every hash on the server.

## internals: How does the index hear about a write?

This part is for people who like to read code. You don't need it for the questions.

The search part is a module with its own source code, in another repository. This site has read its documentation, not its code. But in the source of Redis you can see the door that it uses:

- A module can ask for messages about changes with `RM_SubscribeToKeyspaceEvents()`.
- After a change, `moduleNotifyKeyspaceEvent()` calls every module that asked. This happens before the client gets its answer.
- With `RM_Scan()`, a module can go through the keys that are there already.

So it makes no difference whether a program or [a Lua script](/learn/lua-eval) has written the hash.

## check: Check yourself

:::quiz
? The index is finished. You write a new product with HSET and search for it right after the answer. Is it found?
- [x] Yes, the index changes as part of the write
- [ ] Only after the scan in the background
- [ ] Only after you call FT.CREATE again
> New and changed keys go into the index at once. Only keys that are older than the index are read in the background.
? Which type fits the state of an order, such as paid or sent?
- [ ] TEXT
- [x] TAG
- [ ] NUMERIC
> You compare the whole value. TEXT would cut it into words and look for stems.
? You change the title of a product. What happens to its old entries in the lists?
- [ ] Redis removes them before HSET answers
- [x] They are marked as deleted and cleaned up later
- [ ] They stay forever
> Adding at the end of a list is fast. Looking through all lists for old entries is slow, so this happens later in the background.
:::

## challenge: A product gets a new title

:::challenge index-change

## next: Ask better questions

You have an index that follows your data. Next you'll put several conditions together, and see how Redis decides which result comes first.

## refs
- src: module.c RM_SubscribeToKeyspaceEvents | How a module asks for messages about changes
- src: module.c moduleNotifyKeyspaceEvent | Calls the modules after a change
- src: module.c RM_Scan | Goes through keys that are there already
- doc: https://redis.io/docs/latest/commands/ft.create/ | FT.CREATE
- doc: https://redis.io/docs/latest/develop/ai/search-and-query/indexing/ | When documents are indexed
- doc: https://redis.io/docs/latest/develop/ai/search-and-query/indexing/field-and-type-options/ | The field types
- doc: https://redis.io/docs/latest/develop/ai/search-and-query/administration/design/ | How the lists are stored
- doc: https://redis.io/docs/latest/develop/ai/search-and-query/administration/gc/ | Cleaning up after changes
- doc: https://redis.io/docs/latest/develop/ai/search-and-query/best-practices/index-mgmt-best-practices/ | Changing to a new index

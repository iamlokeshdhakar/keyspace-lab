---
title: Read and write strategies
minutes: 11
summary: Everybody agrees that a cache makes reads fast. The hard question is what happens when something changes. There are six known ways. Most programs need only one of them, called cache-aside. One of the others can lose changes that a user has already saved.
objectives:
- Name the six ways, and say what each one costs
- Choose a way for your data
- Know which way can lose saved changes
concepts:
- Cache-aside
- Stale read
- TTL
- Hit rate
---
## problem: Where does the new price go?

A shop shows a price. From the database it takes 8 ms, and from Redis 0.3 ms. So you keep a copy in Redis. So far, this is easy.

Now somebody changes the price. Do you write it into Redis, into the database, or into both? Which one first? And what does a customer see in between?

## concept: The menu on the wall

Think of a restaurant. The kitchen has the real list of dishes. On the wall there is a copy for the guests, so that nobody has to ask the kitchen each time.

When a dish changes, you can:

- wipe it off the wall, and the next guest asks the kitchen again,
- write the new dish on the wall at the same moment,
- change only the wall, and tell the kitchen later,
- change only the kitchen, and wait until somebody writes a new wall next week.

These are the ways of a cache, too. Here are their names:

| Way | What happens with a change |
|---|---|
| **[[Cache-aside]]** | Change the database. Then delete the copy |
| **Read-through** | The same, but a library does it for you |
| **Write-through** | Change the database and the copy, and only then say "saved" |
| **Write-behind** | Change the copy, say "saved", and change the database later |
| **Write-around** | Change the database only. The copy gets old |
| **Refresh-ahead** | Like cache-aside, and load busy copies again shortly before they end |

## example: Cache-aside in code

```python
def get_price(id):
    price = r.get(f"price:{id}")
    if price is None:                          # not in the cache
        price = load_from_database(id)
        r.set(f"price:{id}", price, ex=300)    # a copy for 5 minutes
    return price

def change_price(id, new):
    save_in_database(id, new)                  # first the database
    r.delete(f"price:{id}")                    # then delete the copy
```

`ex=300` is important. The copy and its end are written in one step. So no copy can stay forever, even if your program crashes right after it.

## visual: Try all six

One price is in the database, and it is 100. A copy lives for 30 seconds.

:::lab cache-strategy strategies

1. The way is "Cache-aside". Press "Read the price" twice, then "Change the price", and read again. How often was the database read?
2. Choose "Write-around". Read, change the price, and read again. What does the customer get? Then press "Wait 10 seconds" three times, and read once more.
3. Choose "Write-behind". Press "Change the price" twice, and then "Restart the cache". What is in the database?
4. Press "Reset". Press "Stop the database", and then "Change the price". Do the same with "Write-through". Which of the two tells the user the truth?
5. Choose "Cache-aside" again. Read the price, press "Another program changes the database", and read again. What is wrong?

:::reveal What you should see
1. Twice: for the first read, and for the one after the change. The second read came from the cache.
2. The customer gets the old price. After 30 seconds the copy is gone, and the new price comes.
3. Still 100. Both changes are lost, although the user has read "saved" twice.
4. "Write-through" does. It says at once that the change has failed. "Write-behind" says "saved", and nobody knows whether that will be true.
5. The other program has not deleted the copy. So the old price stays until its time is over.
:::

## application: Which one do you need?

**Begin with cache-aside.** It's easy to understand. If Redis is down, everything gets slower, but nothing is wrong.

| Your situation | Way |
|---|---|
| Nearly everything | Cache-aside |
| A user must see their own change at once, and quickly | Write-through |
| Numbers that you may lose, for example how often a page was opened | Write-behind |
| Old data for a few minutes is fine | Write-around |
| A few very busy keys that must never be missing | Refresh-ahead |

:::note trap
Never use write-behind for orders or money. The user reads "saved", but the change is only in the memory of the cache.
:::

And sometimes you need no cache at all: if the data changes as often as it is read, or if it's read only once.

## performance: A copy inside your program

You can also keep a copy in the memory of your own program. Then you don't even need the way to Redis. But now each running program has its own copy, and each can be old.

Redis can help here: [it tells your program when a key has changed](/learn/net-client-caching). Still give each copy a short end, because such a message can get lost when the connection breaks.

## internals: Which commands do the work?

This part is for people who like to read code. You don't need it for the questions.

`setGenericCommand()` writes the value and its end in one go. No other command can come in between. `GETEX key EX 300` reads a value and gives it a new end at the same time. That's useful for copies that should live as long as somebody uses them.

For the copies inside your program, `trackingRememberKeys()` notes which keys a client has read. `trackingInvalidateKey()` sends the message when one of them changes.

## check: Check yourself

:::quiz
? Which way can lose a change, although the user has read "saved"?
- [ ] Write-through
- [x] Write-behind
- [ ] Cache-aside
> It says "saved" before the database knows about it. If the cache fails now, the change is gone.
? With write-around, how long can a customer get an old price?
- [ ] Not at all
- [x] Until the time of the copy is over
- [ ] Until somebody changes the price again
> Nobody deletes the copy, and nobody changes it.
? What is different in read-through, compared with cache-aside?
- [x] Who does the work: a library, and not your own code
- [ ] There are no old prices any more
- [ ] It needs no database
> The steps are the same.
:::

## challenge: Choose the way

:::challenge cache-way

## next: An old price that stays

Cache-aside deletes the copy after each change. And still an old price can stay in the cache. Next you'll see how, step by step.

## refs
- src: t_string.c setGenericCommand | SET with EX, in one step
- src: tracking.c trackingRememberKeys | Notes which keys a client has read
- src: tracking.c trackingInvalidateKey | Tells the clients that a key has changed
- doc: https://redis.io/docs/latest/develop/use-cases/cache-aside/ | Cache-aside
- doc: https://redis.io/docs/latest/develop/use-cases/prefetch-cache/ | Filling a cache in advance
- doc: https://redis.io/docs/latest/develop/reference/client-side-caching/ | Copies inside your program

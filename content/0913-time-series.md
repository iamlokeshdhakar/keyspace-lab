---
title: "Time series: numbers over time"
minutes: 12
summary: A time series stores measured values, each with its time. If the values come regularly, Redis needs only a few bits for each one. It can delete old values by itself, and keep an average for each minute or hour.
versions: Time series are part of Redis since version 8.0. Before that, they were an extra module.
objectives:
- Add values and read a range of time
- Explain why a regular value needs only two bits
- Keep old data small with a retention and a rule
concepts:
- Time series
- Timestamp
- Bit
- Chunk
- Retention
---
## problem: 864 million values a day

You have 10,000 sensors. Each one sends a temperature every second. That is 864 million values a day.

A time needs 8 bytes, and a number needs 8 bytes too. So one day needs about 14 GB. But look at the values: they come exactly every second, and the temperature hardly changes. Do you really need 16 bytes for "one second later, the same as before"?

## example: Add and read

```redis
TS.ADD temp:kitchen * 21.5
TS.RANGE temp:kitchen - +
TS.RANGE temp:kitchen - + AGGREGATION avg 60000
```

1. `TS.ADD` adds a value. The `*` means "now". You can also give a time in milliseconds.
2. `TS.RANGE` reads a range of time. `-` is the oldest value, and `+` the newest.
3. The third command gives you one average for each minute, because 60,000 ms are one minute.

A value together with its time is called a sample.

## concept: Store only what is new

Imagine that you write down when a bus comes: 10:00, 10:10, 10:20, 10:30. It is shorter to say: "from 10:00, every ten minutes". You only have to write something when a bus is early or late.

Redis does the same with each sample:

- **The time.** Redis compares the gap with the last gap. If it is the same, one [[bit]] is enough.
- **The number.** Redis compares it with the last number. If it is the same, one bit is enough.

So a sample that comes on time with the same number needs **2 bits**, and not 128.

**An example.** A sensor sends the same number every second for one hour:

```text
3,600 samples × 2 bits = 7,200 bits = 900 bytes
without compression: 3,600 × 16 bytes = 57,600 bytes
```

## visual: Count the bits

:::lab timeseries compression

1. Press "Add one (TS.ADD)" twice. How many bits does the second sample need?
2. Press "Add 100". What is the average now?
3. Choose "Always different" and press "Add 100".
4. Go back to "Always 21.5", choose "A little early or late", and press "Add 100".

:::reveal What you should see
1. 16 bits: 15 for the time, because Redis sees the gap of one second for the first time, and 1 for the number.
2. 2.1 bits for each sample.
3. 55 bits. If each number is different, Redis can save little. But it is still less than half of 128.
4. About 11 bits. Only the times need more bits now.
:::

So two things help: send values at regular times, and don't store more decimal places than you need.

## concept: Delete old values by themselves

Redis packs the samples into [[chunks|chunk]]. A chunk is one block of memory, normally with 4 KB.

With a [[retention]] you say how long to keep them:

```redis
TS.CREATE temp:hall RETENTION 86400000
```

This series keeps one day. The number is in milliseconds. Older samples are not in the answers any more. But Redis deletes only whole chunks. So some old samples stay in memory a little longer.

## concept: Keep an average for later

You want to delete the single values after a day, but keep one average for each hour. A rule does that:

```redis
TS.CREATE temp:hall:hour
TS.CREATERULE temp:hall temp:hall:hour AGGREGATION avg 3600000
```

From now on, Redis adds one sample to the second series for each hour. It does this when the first sample of the **next** hour arrives, because only then the hour is complete.

:::lab timeseries retention

The series keeps 30 seconds. A chunk is very small here, and the rule makes one average for each 10 seconds.

1. Press "Add 10 seconds" four times. Compare "Samples in memory" with "Samples that a query gives you".
2. Press it once more. What was deleted?
3. Look at the second series. Which 10 seconds are still waiting?
4. Press "Send the last time again". What does Redis do with a second value for the same time?

:::reveal What you should see
1. 40 are in memory, but a query gives you 31. The others are older than 30 seconds.
2. The whole first chunk, with 19 samples.
3. The newest ones. They wait for the first sample of the next 10 seconds.
4. Redis refuses it. You can choose another rule for this case, for example "Take the new one (LAST)".
:::

## performance: Send values in order

A new sample at the end is quick to add. A sample that comes late is more work: Redis has to find the right chunk, unpack it, and pack it again. In a test in the Redis documentation, this made adding up to 75% slower when a quarter of all samples came late.

## application: Time series, stream or array?

| Your data | Good choice |
|---|---|
| One number with a time, and you ask for averages | Time series |
| Events with several fields | [Stream](/learn/streams-basics) |
| Values with a position, not a time | [Array](/learn/arrays) |

You can also give each series labels, such as `room=kitchen`. Then `TS.MRANGE` reads all series with a certain label at once.

## internals: An idea from Facebook

This part is for people who like to read code. You don't need it for the questions.

- The method for the bits is called Gorilla, after a system that Facebook described in 2015.
- For the time it stores the change of the gap ("delta of deltas"). Zero needs 1 bit. Small changes need 7 to 15 bits.
- For the number it compares all 64 bits with those of the last number, and stores only the part that is different.
- Time series come from a module, which is delivered with Redis 8. Modules add their types with `RM_CreateDataType()`.

## check: Check yourself

:::quiz
? A value comes exactly every 10 seconds, and it never changes. How many bits does one sample need?
- [x] 2
- [ ] 16
- [ ] 128
> One bit says "same gap", and one bit says "same number".
? The retention is one minute. Is a sample gone from memory after exactly one minute?
- [ ] Yes, at once
- [x] No. You don't see it any more, but it stays until its whole chunk is too old
- [ ] No, Redis never deletes samples
> Redis deletes only whole chunks.
? A rule makes an average for each hour. When does Redis store the average for 12:00 to 13:00?
- [ ] At 13:00 exactly
- [x] When the first sample after 13:00 arrives
- [ ] When somebody asks for it
> Before that, another sample for this hour could still arrive.
:::

## challenge: One day of samples

:::challenge ts-day

## next: What does one key cost?

You now know the types of Redis and what each one is good for. The next module is about memory. It begins with the question how many bytes a single key needs.

## refs
- src: module.c RM_CreateDataType | How a module adds a type
- doc: https://redis.io/docs/latest/develop/data-types/timeseries/ | Time series
- doc: https://redis.io/docs/latest/develop/data-types/timeseries/configuration/ | Chunk size, retention and rules
- doc: https://redis.io/docs/latest/commands/ts.createrule/ | TS.CREATERULE
- doc: https://redis.io/docs/latest/develop/data-types/timeseries/out-of-order_performance_considerations/ | Samples that come late

---
title: "Vector sets: find similar things"
minutes: 13
summary: A vector is a long row of numbers that describes a picture, a sentence or a product. Similar things have similar numbers. A vector set stores them and finds the nearest ones quickly, without comparing all. It can miss one now and then, and you choose how careful it is.
versions: Vector sets are part of Redis since version 8.0.
objectives:
- Say what a vector is, and what near means
- Follow a search from the top layer to the bottom
- Choose between speed, memory and exact results
concepts:
- Vector
- Vector set
- Nearest neighbour
- Recall
- Skip list
---
## problem: Show me something like this

A customer looks at a red summer dress. You want to show ten similar dresses. There is no word for "similar" that you could search for. The names and the prices are all different.

Today, a computer model can turn a picture or a sentence into a long row of numbers. The model makes sure that similar things get similar numbers. Then the question becomes: which rows of numbers are near to this one?

## concept: A place on a map with many directions

Such a row of numbers is called a [[vector]]. With two numbers you can draw it as a point on a map. A real vector has hundreds of numbers. You can't draw that, but the idea is the same: **near means similar**.

```text
red summer dress      0.9  0.1
orange beach dress    0.8  0.2     near: similar
black winter boots   -0.7  0.6     far away: different
```

Redis doesn't make these numbers. A model does it, outside of Redis. You give the finished numbers to Redis, and it finds the [[nearest neighbours|nearest neighbour]].

## example: Add and search

```redis
VADD dresses VALUES 2 0.9 0.1 red-summer
VADD dresses VALUES 2 0.8 0.2 orange-beach
VSIM dresses VALUES 2 0.9 0.15 COUNT 10
VSIM dresses ELE red-summer COUNT 10
```

1. `VADD` adds a dress. `VALUES 2` says that two numbers follow. Then comes the name.
2. The first `VSIM` asks for the ten nearest dresses to a row of numbers.
3. The second one asks for the ten nearest to a dress that is already there.

## concept: Layers, like fast and slow roads

With three million dresses, Redis can't compare each one for every search. So it connects each dress with some near ones, and it adds layers on top:

- The **lowest layer** has all dresses, with many short connections.
- Each layer above has only about a quarter of them, with longer connections.

You know this idea from the [skip list](/learn/zset-skiplist). A search begins at the top and goes from point to point, always nearer. Then it goes one layer down, and does the same with shorter steps.

This method is called HNSW. It compares a few hundred points and not three million.

:::lab vector layers

1. Press "Go one layer down" until you are on the lowest layer. How many points did Redis compare?
2. Set both "Neighbours to find (COUNT)" and "Care when searching (EF of VSIM)" to 1. Move your point to -0.8 and 0.35. Go to the lowest layer again. Did Redis find the nearest one?
3. Move "Care when searching (EF of VSIM)" to 20. What changes?

:::reveal What you should see
1. 26 of 120 points, and all five nearest are found.
2. No. Redis stopped at a point that is near, but not the nearest. A dashed circle shows the one that it missed.
3. Redis looks at more points now, and it finds the right one.
:::

## concept: Fast or exact?

So the answer can miss something. [[Recall]] says how much was found. If 9 of the 10 real neighbours are in the answer, the recall is 90%.

Three numbers change it:

| Number | What it does | What it costs |
|---|---|---|
| EF of `VSIM` | More care when searching | Time for each search |
| EF of `VADD` | More care when adding | Time when adding |
| M | More connections for each point | Memory |

You can change the first one at any time, for each search. The other two are fixed when a point is added.

:::lab vector tradeoffs

1. Read the table. What happens to the recall when the care goes up from 5 to 40? And to the points compared?
2. Set "Care when adding (EF of VADD)" to 200. Which line gets better?

:::reveal What you should see
1. The recall goes from 95% to 100%, and Redis compares 70 points and not 28.
2. The first one: 98% and not 95%. The better connections help most when a search is not very careful.
:::

## performance: Memory for the numbers

A vector with 300 numbers of 4 bytes needs 1,200 bytes. For three million dresses that is 3.6 GB. So Redis makes the numbers smaller:

| Form | Memory for each number | How exact? |
|---|---|---|
| `NOQUANT` | 4 bytes | As you gave it |
| `Q8`, the normal form | 1 byte | Almost as good |
| `BIN` | 1 bit | Much less exact, but very small |

With `Q8`, the three million dresses need 0.9 GB for the numbers. The connections come on top, about 300 bytes for each dress with the normal settings.

`VSIM` can use several processor cores at the same time. So many searches don't have to wait for each other.

## application: Good uses

- Products, songs or films that are similar to this one.
- Questions with the same meaning: "How do I get my money back?" and "refund".
- Pictures that show the same thing.

You can store extra information with each dress and use it as a filter, for example `FILTER '.price < 50'`.

If you need text search and similar things in one question, Redis Search fits better. If every answer must be exact, `VSIM` has the word `TRUTH`. It compares all points, and that takes time.

## internals: Three steps in the code

This part is for people who like to read code. You don't need it for the questions.

- `random_level()` decides by chance on how many layers a new point is. The chance for one more layer is 1 in 4.
- `select_neighbors()` chooses the connections. It avoids points that all lie in the same direction.
- `search_layer_with_filter()` searches one layer. On the upper layers it remembers only the best point. On the lowest one it remembers as many as EF says.
- Before all that, Redis brings each vector to the length 1. So it compares directions and not lengths.

## check: Check yourself

:::quiz
? Who turns a picture into a vector?
- [ ] Redis does it with VADD
- [x] A computer model outside of Redis
- [ ] You choose the numbers by hand
> Redis stores the numbers and finds near ones. It doesn't know what the picture shows.
? Your searches sometimes miss a similar product. What is the easiest thing to try?
- [x] Use a higher EF with VSIM
- [ ] Add all products again with a higher M
- [ ] Use the form BIN
> The EF of VSIM can be changed for each search. BIN saves memory, but it finds less.
? Why does the search begin on the top layer?
- [ ] The best results are there
- [x] There are few points with long connections, so it comes near quickly
- [ ] The top layer has all points
> All points are on the lowest layer. The upper ones only help to find a good place to start.
:::

## challenge: In the right order

:::challenge vsim-order

## next: Numbers over time

You can find things that are similar. The last type of this module stores measured values with a time, and needs only a few bits for each.

## refs
- src: modules/vector-sets/hnsw.c random_level | On how many layers a point is
- src: modules/vector-sets/hnsw.c select_neighbors | Chooses the connections
- src: modules/vector-sets/hnsw.c search_layer_with_filter | Searches one layer
- src: modules/vector-sets/vset.c VSIM_execute | VSIM
- doc: https://redis.io/docs/latest/develop/data-types/vector-sets/ | Vector sets
- doc: https://redis.io/docs/latest/develop/data-types/vector-sets/memory/ | How much memory they need
- doc: https://redis.io/docs/latest/commands/vsim/ | VSIM
- doc: https://redis.io/docs/latest/commands/vadd/ | VADD

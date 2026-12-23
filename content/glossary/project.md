## Building with Redis

Window | The time that a limit is about. | In "10 requests a minute", the window is one minute.
Fixed window | A way to count requests with one counter for each minute. Every new minute starts again at 0. | The limit is 10 and the counter of 12:00 is at 10. More requests are refused until 12:01.
Sliding log | A way to count requests that keeps the time of every allowed request. It is exact, but it needs more memory. | At 12:01:30 it counts all requests since 12:00:30.
Sliding counter | A way to count requests with two counters, one for this minute and one for the minute before. It estimates how many requests came in the last 60 seconds. | 15 seconds into a new minute, the old counter still counts for three quarters.
Token bucket | A way to limit requests. A bucket holds some tokens, each request takes one, and new tokens come in slowly. | A bucket with 10 tokens and one new token every 6 seconds. Ten requests at once are fine, and after that one every 6 seconds.
Error 429 | The answer of a web server that means "too many requests". | You try to log in too often, and the website asks you to wait.

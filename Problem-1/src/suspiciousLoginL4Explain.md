Level 4 – Handling Logins Across Multiple Servers

In Level 3, I used a JavaScript Map to store login timestamps for each user. However, this approach works only when the application runs on a single server because each server has its own separate memory.

Now, our application runs on three servers, and a user's login requests can reach any of them. So, if one user logs in once on each server, every server might see only one login instead of recognising that the user has logged in three times.

My Approach: Redis

To solve this, I would use Redis as a shared in-memory data store. Instead of storing login timestamps in the local memory of each server, all three servers would store and access the login data from the same Redis instance.

I would use Redis Sorted Sets (ZSET) to store each user's login timestamps. The timestamp would be the score, and a unique event ID would be the member.

Whenever a new login arrives, I would perform these steps:

1 Calculate the cutoff time by subtracting 600 seconds from the current login timestamp.
2 Remove all login records older than the cutoff time.
3 Add the new login timestamp to the user's Sorted Set.
4 Count the remaining login records.
5 If the count reaches 3, return true to indicate that the user has just crossed the suspicious login limit.

Handling Concurrent Requests

There is another important problem: multiple servers might receive login requests for the same user at exactly the same time.

To avoid race conditions, I would use a Redis Lua script to perform the cleanup, insertion and counting operations atomically. This ensures that these operations are executed together without another request interfering in between.

I would also configure Redis TTL (Time To Live) so that login data belonging to inactive users is automatically removed after a specified period.

Time and Space Complexity

- Sorted Set insertion: O(log N)
- Removing expired records: O(log N + M)
- Counting records: O(1)
- Memory: O(N), where N is the number of currently stored login records.

Conclusion

This approach allows all three servers to share the same login information. Redis handles the shared storage, Sorted Sets help manage timestamps efficiently, and Lua scripts prevent race conditions during concurrent requests.

It also makes the application easier to scale by avoiding server-specific login tracking.
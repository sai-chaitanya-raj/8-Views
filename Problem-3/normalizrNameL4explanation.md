Level 4: Optimizing Duplicate Detection for 10,000 Client Names

Comparing every name with every other name would result in approximately 50 million comparisons for 10,000 clients. Since each comparison also involves calculating Levenshtein Distance, which takes O(L²) time for names of length L, this approach becomes expensive.

To solve this, I would use Blocking + Candidate Generation + Similarity Scoring instead of comparing every possible pair.

1. Normalize the names first:

Before comparing names, I would normalize them by converting everything to lowercase, removing unnecessary spaces and punctuation, and standardizing common variations like Pvt/Private and Ltd/Limited. I would also remove legal suffixes without removing meaningful words like Foods or Media.

2. Use Blocking to reduce comparisons:

Instead of comparing all 10,000 names with each other, I would divide them into smaller groups based on common characteristics. For example, names sharing significant words or similar character patterns can be placed into relevant groups. This helps avoid comparing obviously unrelated companies.

3. Use Character N-grams and an Inverted Index:

To catch spelling mistakes like "Blue Ocen Media" and "Blue Ocean Media", I would generate character trigrams (groups of three consecutive characters) for each normalized name. I would store these trigrams in a JavaScript Map, where each trigram points to the client names containing it.

When two names share enough useful trigrams, they become potential candidates for comparison. I would also use token-based and phonetic blocking to catch variations that character trigrams might miss.

4. Generate Unique Candidate Pairs:

Since the same pair might be identified by multiple blocking methods, I would use a JavaScript Set to store unique pairs and avoid comparing the same two names multiple times.

5. Apply Levenshtein Distance:

Once the candidate pairs are generated, I would use my existing Levenshtein Distance algorithm to calculate their similarity. I would also apply additional checks to avoid grouping companies like "Acme Pvt Ltd" and "Acme Foods Pvt Ltd" just because their names are similar.

Time Complexity:

Instead of comparing all possible pairs, let C represent the number of candidate pairs generated after blocking, n represent the number of clients, and L represent the average name length.

The overall work is approximately:

- Normalization and index construction: O(nL)
- Candidate generation: Depends on how many records share the blocking keys.
- Similarity calculation: O(CL²)

Therefore, the expensive comparison stage becomes O(CL²) instead of O(n²L²).

Conclusion:

This approach reduces unnecessary comparisons by identifying potentially similar names first and applying Levenshtein Distance only to those candidates. I would test it using 10,000 sample records and measure execution time, precision and recall to ensure that it is fast without missing genuine duplicates.
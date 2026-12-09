function NormalizeName(name) {
    return name.toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\b(pvt|private|ltd|limited|llp|inc)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();  
}
function levenshteinDistance(word1, word2) {
    const dp = [];
    for (let i = 0; i <= word1.length; i++) {
        dp.push([]);
        for (let j = 0; j <= word2.length; j++) {
            dp[i].push(0);
        }
    }
    for (let j = 0; j <= word2.length; j++) {
        dp[0][j] = j;
    }
    for (let i = 0; i <= word1.length; i++) {
        dp[i][0] = i;
    }
    for (let i = 1; i <= word1.length; i++) {
        for (let j = 1; j <= word2.length; j++) {
            if (word1[i - 1] === word2[j - 1]) {
                dp[i][j] = dp[i - 1][j - 1];
            } else {
                dp[i][j] = 1 + Math.min(
                    dp[i - 1][j - 1], 
                    dp[i - 1][j],     
                    dp[i][j - 1]      
                );
            }
        }
    }
    return dp[word1.length][word2.length];
}
function calculateSimilarity(name1, name2) {
    const normalized1 = NormalizeName(name1);
    const normalized2 = NormalizeName(name2);
    const distance = levenshteinDistance(normalized1, normalized2);
    const maxLength = Math.max(
        normalized1.length,
        normalized2.length
    );
    if (maxLength === 0) return 100;
    const similarity = (1 - distance / maxLength) * 100;
    return similarity;
}
function findDuplicates(name1, name2) {
    const similarity = calculateSimilarity(name1, name2);
    const threshold = 85;
    return {
        name1,
        name2,
        similarity: similarity.toFixed(2) + "%",
        potentialDuplicate: similarity >= threshold
    };
}
const clients = [
    "Blue Ocean Media",
    "Blue Ocen Media",
    "BlueOcean Media",
    "Acme Pvt Ltd",
    "Acme Foods Pvt Ltd",
    "ACME Private Limited"
];
for (let i = 0; i < clients.length; i++) {
    for (let j = i + 1; j < clients.length; j++) {
        const result = findDuplicates(clients[i], clients[j]);
        console.log(result);
    }
}

// time complexity O(N square*L square)
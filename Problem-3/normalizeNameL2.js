// Level-2 of Prpoblem-3
function NormalizeName(name) {
    return name
        .toLowerCase()
        .replace(/&/g, " and ")
        .replace(/[^\p{L}\p{N}\s]/gu, "")
        .trim()
        .replace(/\s+/g, " ")
        .split(" ")
        .map(word => {
            if (word === "pvt") return "private";
            if (word === "ltd") return "limited";
            if (word === "llp") return "llp";
            return word;
        })
        .join(" ");
}
const clientNames = [
    "Acme Pvt Ltd",
    "ACME Private Limited",
    "Acme PVT. LTD.",
    "Google & Company",
    "Google and Company",
    "XYZ LLP",
    "XYZ L.L.P.",
    "Microsoft Corporation"
];
const clients = new Map();
for (const Name of clientNames) {
    const normalized = NormalizeName(Name);
    if (!clients.has(normalized)) {
        clients.set(normalized, []);
    }
    const existingNames = clients.get(normalized);
    existingNames.push(Name);
}
for (const [normalizedName, originalNames] of clients) {
    console.log("Original Names:", originalNames);
}

//Proble-3 --> Level-1;
const clientNames = [
    "Acme Pvt Ltd",
    "ACME Pvt Ltd",
    "Blue Ocean Media",
    "BLUE OCEAN MEDIA",
    "Google",
    "Microsoft",
    "Google"
];
function NormalizeName(name){
     return name.toLowerCase().trim().replace(/\s+/g, " ");  
}

const clients = new Map();
for (const Name of clientNames) {

const normalized = NormalizeName(Name);

    if(!clients.has(normalized)){
        clients.set(normalized,[]);
    }

    const existingNames = clients.get(normalized);
    existingNames.push(Name);

}
console.log(clients);

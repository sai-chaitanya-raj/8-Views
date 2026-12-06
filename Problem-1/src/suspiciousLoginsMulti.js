// Level-2 of Problem 1
//here i imported the logic from the level 1 file 
// the first loop is for mapping the userId and also the time stamp and that will be pushed into the 
//new logins variable.O(n)
//second loop is for sorting the timestamps for each user O(n log n)
//third loop is for pushing the userId that have suspicious activity. time complexity - O(n)
import { hasSuspiciousLogin } from "./suspiciousLogins.js";
function findSuspiciousUsers(logins){
    const newlogins = new Map();
    for(let i = 0;i<logins.length;i++){
        const userId = logins[i].userId;
        const timestamp = logins[i].at;
        if(!newlogins.has(userId)){
            newlogins.set(userId,[]);
        }
        newlogins.get(userId).push(timestamp);
        
    }
    for (const [userId, times] of newlogins) {
        times.sort((a,b)=>a-b);
    }
    const suspiciousUsers = [];
    for (const [userId, times] of newlogins) {
        if(hasSuspiciousLogin(times)){
            suspiciousUsers.push(userId)
        }
    }
    return suspiciousUsers;
}   


const logins = [
    { userId: "A", at: 100 },
    { userId: "B", at: 200 },
    { userId: "A", at: 600 },
    { userId: "B", at: 100 },
    { userId: "A", at: 400 },
    { userId: "C", at: 700 },
    { userId: "B", at: 200 },
    { userId: "B", at: 300 }
];
const result = findSuspiciousUsers(logins);
console.log(result)
//Time complexity  - O(n log n);
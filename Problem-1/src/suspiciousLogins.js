// level 1
// so here the code is related to single user and the array is sorted.
//explanation: here we are checking if the array is having elements less than 3 then just return the function,
//If array is have 3 or more than 3 elements then it reaches the forloop there it used the sliding window
//concept for the efficiency 
export function hasSuspiciousLogin(times){
    let elem = times.length;
        if(elem<3){
            return false;
    }
    let isunder = false;
    for(let i = 0;i<elem - 2;i++){
        if(times[i+2]-times[i]<=600){
            isunder = true;
            break;
        }
    }
    return isunder;
}
let result = hasSuspiciousLogin([100, 200, 300, 800, 1000]);



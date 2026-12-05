// level 1
function hasSuspiciousLogin(times){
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
console.log(result);
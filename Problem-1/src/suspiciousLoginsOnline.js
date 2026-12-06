//Level-3 of Problem-1;
class SuspiciousLoginDetector {
    constructor(threshold = 3, windowSeconds = 600) {
        this.threshold = threshold;
        this.windowSeconds = windowSeconds;
        this.users = new Map();
    }
    processLogin(event) {
        const { userId, at } = event;
        if (!this.users.has(userId)) {
            this.users.set(userId, {
                timestamps: [],
                head: 0,
                wasSuspicious: false
            });
        }
        const userState = this.users.get(userId);
        const { timestamps } = userState;
        const cutoff = at - this.windowSeconds;
        while (
            userState.head < timestamps.length &&
            timestamps[userState.head] < cutoff
        ) {
            userState.head++;
        }
        timestamps.push(at);
        const activeCount = timestamps.length - userState.head;
        const isSuspicious = activeCount >= this.threshold;
        const newlySuspicious = isSuspicious && !userState.wasSuspicious;
        userState.wasSuspicious = isSuspicious;
        return newlySuspicious;
    }
}
export { SuspiciousLoginDetector };

const detector = new SuspiciousLoginDetector();

console.log(detector.processLogin({ userId: "A", at: 100 }));
console.log(detector.processLogin({ userId: "A", at: 300 }));
console.log(detector.processLogin({ userId: "A", at: 400 }));
console.log(detector.processLogin({ userId: "A", at: 800 }));
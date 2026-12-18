#include "DisconnectLock.h"
#include <cstdio>
#include <cstdlib>

using Clock = tv::DisconnectAutoLock::Clock;

static int gChecks = 0;

#define CHECK(cond)                                                                      \
    do {                                                                                 \
        ++gChecks;                                                                       \
        if (!(cond)) {                                                                   \
            std::fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond);         \
            std::exit(1);                                                                \
        }                                                                                \
    } while (0)

int main() {
    const Clock::time_point t0{};
    tv::DisconnectAutoLock lock;

    CHECK(!lock.consumeIfDue(t0));
    lock.onLastSessionEnded(t0);
    CHECK(!lock.consumeIfDue(t0 + std::chrono::seconds(14)));
    CHECK(lock.consumeIfDue(t0 + tv::DisconnectAutoLock::kGrace));
    CHECK(!lock.consumeIfDue(t0 + std::chrono::seconds(60)));

    lock.onLastSessionEnded(t0);
    lock.onSessionStarted();
    CHECK(!lock.consumeIfDue(t0 + std::chrono::seconds(60)));

    lock.onLastSessionEnded(t0);
    lock.onLastSessionEnded(t0 + std::chrono::seconds(5));
    CHECK(!lock.consumeIfDue(t0 + std::chrono::seconds(19)));
    CHECK(lock.consumeIfDue(t0 + std::chrono::seconds(20)));

    std::printf("test_disconnect_lock: %d checks passed\n", gChecks);
    return 0;
}

#pragma once
#include <chrono>
#include <optional>

namespace tv {

// Grace period after the last session ends so a refresh or reconnect does not lock the host.
struct DisconnectAutoLock {
    using Clock = std::chrono::steady_clock;
    static constexpr auto kGrace = std::chrono::seconds(15);

    void onSessionStarted() { deadline.reset(); }
    void onLastSessionEnded(Clock::time_point now) { deadline = now + kGrace; }
    bool consumeIfDue(Clock::time_point now) {
        if (!deadline || now < *deadline) return false;
        deadline.reset();
        return true;
    }

    std::optional<Clock::time_point> deadline;
};

} // namespace tv

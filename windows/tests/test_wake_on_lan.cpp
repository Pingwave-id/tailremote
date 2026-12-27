#include "WakeOnLAN.h"
#include <cassert>
#ifdef _WIN32
#include "Tailnet.h"
#endif
#include <cstdio>

using namespace tv;
using namespace tv::wol;

static int g_checks = 0;
#define CHECK(cond)                                                                      \
    do {                                                                                 \
        ++g_checks;                                                                      \
        if (!(cond)) {                                                                   \
            std::fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond);        \
            return 1;                                                                    \
        }                                                                                \
    } while (0)

int main() {
    // 1. Magic packet exact 102-byte format
    {
        std::array<uint8_t, kMagicPacketLength> pkt{};
        assert(buildMagicPacket("aa:bb:cc:11:22:33", pkt));
        for (size_t i = 0; i < 6; ++i) assert(pkt[i] == 0xFF);
        const std::array<uint8_t, 6> expected{0xAA, 0xBB, 0xCC, 0x11, 0x22, 0x33};
        for (size_t r = 0; r < 16; ++r) {
            for (size_t b = 0; b < 6; ++b) {
                assert(pkt[6 + r * 6 + b] == expected[b]);
            }
        }
    }

    // 2. MAC parsing & strict validation
    {
        assert(normalizeMac("00:11:22:aa:bb:cc") == "00:11:22:AA:BB:CC");
        std::array<uint8_t, 6> out{};
        assert(parseMac("DE:AD:BE:EF:01:23", out));
        assert(out[0] == 0xDE && out[5] == 0x23);

        assert(!parseMac("AA-BB-CC-DD-EE-FF", out));
        assert(!parseMac("AABBCCDDEEFF", out));
        assert(!parseMac("AA:BB:CC:DD:EE", out));
        assert(!parseMac("AA:BB:CC:DD:EE:FF:00", out));
        assert(!parseMac("GG:11:22:33:44:55", out));
        assert(!parseMac("00:00:00:00:00:00", out));
        assert(!parseMac("FF:FF:FF:FF:FF:FF", out));
        assert(!parseMac("ff:ff:ff:ff:ff:ff", out));
        assert(!parseMac(" AA:BB:CC:DD:EE:FF", out));

        std::array<uint8_t, kMagicPacketLength> pkt{};
        assert(!buildMagicPacket("invalid", pkt));
    }

    // 3. IPv4, broadcast, and subnet math
    {
        uint32_t ip = 0, net = 0, bcast = 0;
        std::string cidr;
        assert(parseIPv4("192.168.1.42", ip));
        assert(computeSubnet(ip, 24, net, bcast, cidr));
        assert(cidr == "192.168.1.0/24");
        assert(formatIPv4(bcast) == "192.168.1.255");

        assert(parseIPv4("10.0.4.130", ip));
        assert(computeSubnet(ip, 25, net, bcast, cidr));
        assert(cidr == "10.0.4.128/25");
        assert(formatIPv4(bcast) == "10.0.4.255");

        assert(!computeSubnet(ip, 0, net, bcast, cidr));
        assert(!computeSubnet(ip, 31, net, bcast, cidr));
        assert(!computeSubnet(ip, 32, net, bcast, cidr));

        assert(ipInSubnet("192.168.1.99", "192.168.1.0/24"));
        assert(!ipInSubnet("192.168.2.99", "192.168.1.0/24"));
        assert(subnetsMatch("192.168.1.0/24", "192.168.1.50/24"));
        assert(!subnetsMatch("192.168.1.0/24", "192.168.1.0/16"));

        assert(isValidBroadcastIPv4("192.168.1.255"));
        assert(isValidBroadcastIPv4("255.255.255.255"));
        assert(!isValidBroadcastIPv4("127.0.0.1"));
        assert(!isValidBroadcastIPv4("0.0.0.0"));
        assert(!isValidBroadcastIPv4("01.2.3.4"));
        assert(!isValidBroadcastIPv4("not-an-ip"));

        std::vector<LanInterface> lans{
            LanInterface{"Ethernet", "AA:11:22:33:44:55", "192.168.1.10", "192.168.1.255", "192.168.1.0/24"}
        };
        assert(matchesSubnet(lans, "192.168.1.0/24"));
        assert(matchesSubnet(lans, "", "192.168.1.77"));
        assert(!matchesSubnet(lans, "10.0.0.0/24", "10.0.0.5"));

        // Local broadcast whitelist
        assert(isAllowedLocalBroadcast("192.168.1.255", lans));
        assert(isAllowedLocalBroadcast("255.255.255.255", lans));
        assert(!isAllowedLocalBroadcast("8.8.8.8", lans));
        assert(!isAllowedLocalBroadcast("192.168.1.42", lans));
        assert(!isAllowedLocalBroadcast("10.0.0.255", lans));

        // Multi-homed explicit secondary MAC resolution
        CachedPeerWol cached;
        cached.id = "node-multi";
        cached.name = "Workstation";
        cached.mac = "11:22:33:44:55:01";
        cached.lan = {
            LanInterface{"Eth0", "11:22:33:44:55:01", "10.0.0.10", "10.0.0.255", "10.0.0.0/24"},
            LanInterface{"Eth1", "11:22:33:44:55:02", "192.168.2.10", "192.168.2.255", "192.168.2.0/24"}
        };
        auto resolvedSec = resolveInterfaces("11:22:33:44:55:02", &cached);
        assert(resolvedSec.size() == 1 && resolvedSec[0].mac == "11:22:33:44:55:02" && resolvedSec[0].broadcast == "192.168.2.255");
        auto resolvedAll = resolveInterfaces("Workstation", &cached);
        assert(resolvedAll.size() == 2);
    }

    // 4. Overlapping unequal prefixes: findMatchingLan & matchesSubnet
    {
        const LanInterface local25{"Eth0", "AA:11:22:33:44:01", "192.168.1.10", "192.168.1.127", "192.168.1.0/25"};
        const LanInterface local24{"Eth1", "AA:11:22:33:44:02", "192.168.1.11", "192.168.1.255", "192.168.1.0/24"};
        const std::vector<LanInterface> only25{local25};
        const std::vector<LanInterface> both{local25, local24};

        const auto* m1 = findMatchingLan(only25, "192.168.1.0/24", "192.168.1.50");
        CHECK(m1 != nullptr && m1->broadcast == "192.168.1.127");
        CHECK(findMatchingLan(only25, "192.168.1.0/24", "192.168.1.200") == nullptr);
        CHECK(!matchesSubnet(only25, "192.168.1.0/24", "192.168.1.200"));
        CHECK(findMatchingLan(only25, "192.168.1.0/24", "") == nullptr);
        CHECK(findMatchingLan(only25, "192.168.1.0/25", "") == &only25[0]);
        CHECK(findMatchingLan(only25, "192.168.1.0/25", "not-an-ip") == nullptr);
        CHECK(findMatchingLan(only25, "not-a-cidr", "") == nullptr);
        const auto* m2 = findMatchingLan(both, "192.168.1.0/24", "192.168.1.200");
        CHECK(m2 != nullptr && m2->broadcast == "192.168.1.255");
    }

#ifdef _WIN32
    // 5. wakeInterfaces local vs relay routing on unequal overlapping prefixes
    {
        struct Capture {
            int localCalls = 0;
            int relayCalls = 0;
            std::string mac;
            std::string bcast;
            std::string relayDns;
            size_t localLansCount = 0;
        };
        auto localHook = [](std::string_view mac, std::string_view broadcast,
                            const std::vector<LanInterface>* lans,
                            std::string*, int*, void* ctx) -> bool {
            auto* c = static_cast<Capture*>(ctx);
            ++c->localCalls;
            c->mac = std::string(mac);
            c->bcast = std::string(broadcast);
            c->localLansCount = lans ? lans->size() : 0;
            return true;
        };
        auto relayHook = [](const std::string& dns, std::string_view mac, std::string_view broadcast,
                            std::string& viaOut, std::string&, void* ctx) -> bool {
            auto* c = static_cast<Capture*>(ctx);
            ++c->relayCalls;
            c->relayDns = dns;
            c->mac = std::string(mac);
            c->bcast = std::string(broadcast);
            viaOut = "Relay Host";
            return true;
        };

        const LanInterface local25{"Eth0", "AA:11:22:33:44:01", "192.168.1.10", "192.168.1.127", "192.168.1.0/25"};
        const LanInterface local24{"Eth1", "AA:11:22:33:44:02", "192.168.1.11", "192.168.1.255", "192.168.1.0/24"};
        const std::vector<LanInterface> only25{local25};
        const std::vector<LanInterface> only24{local24};
        const std::vector<LanInterface> both{local25, local24};

        TailnetPeer relay24;
        relay24.id = "node-relay";
        relay24.name = "Relay Host";
        relay24.dns = "relay.tailnet.ts.net";
        relay24.available = true;
        relay24.lan = {local24};
        const std::vector<TailnetPeer> relays{relay24};

        const LanInterface targetIn25{"", "12:34:56:78:9A:01", "192.168.1.50", "192.168.1.255", "192.168.1.0/24"};
        const LanInterface targetOut25{"", "12:34:56:78:9A:02", "192.168.1.200", "192.168.1.255", "192.168.1.0/24"};
        const LanInterface target25On24{"", "12:34:56:78:9A:03", "192.168.1.50", "192.168.1.127", "192.168.1.0/25"};
        const LanInterface targetNoIP24{"", "12:34:56:78:9A:04", "", "192.168.1.255", "192.168.1.0/24"};
        const LanInterface targetNoIP25{"", "12:34:56:78:9A:05", "", "192.168.1.255", "192.168.1.0/25"};

        // Local /25 -> reachable .50 uses matched .127 broadcast and forwards snapshot
        Capture cap{};
        auto r1 = wakeInterfaces({targetIn25}, {}, relays, "PC", &only25, localHook, relayHook, &cap);
        CHECK(r1.ok && !r1.relayed && cap.localCalls == 1 && cap.relayCalls == 0);
        CHECK(cap.bcast == "192.168.1.127" && cap.localLansCount == 1);

        // Local /25 -> unreachable .200 relays with empty broadcast (omits cached .255)
        cap = {};
        auto r2 = wakeInterfaces({targetOut25}, {}, relays, "PC", &only25, localHook, relayHook, &cap);
        CHECK(r2.ok && r2.relayed && cap.localCalls == 0 && cap.relayCalls == 1);
        CHECK(cap.bcast.empty() && cap.relayDns == "relay.tailnet.ts.net");

        // Explicit broadcastOverride forwarded to relay when set
        cap = {};
        auto r3 = wakeInterfaces({targetOut25}, "192.168.1.255", relays, "PC", &only25, localHook, relayHook, &cap);
        CHECK(r3.ok && r3.relayed && cap.relayCalls == 1 && cap.bcast == "192.168.1.255");

        // Reverse overlap: local /24 -> target .50 (cached .127) uses .255
        cap = {};
        auto r4 = wakeInterfaces({target25On24}, {}, {}, "PC", &only24, localHook, relayHook, &cap);
        CHECK(r4.ok && !r4.relayed && cap.localCalls == 1 && cap.bcast == "192.168.1.255");

        // Absent IP: /24 relays with empty broadcast; /25 wakes locally with .127
        cap = {};
        auto r5a = wakeInterfaces({targetNoIP24}, {}, relays, "PC", &only25, localHook, relayHook, &cap);
        CHECK(r5a.ok && r5a.relayed && cap.bcast.empty());
        cap = {};
        auto r5b = wakeInterfaces({targetNoIP25}, {}, {}, "PC", &only25, localHook, relayHook, &cap);
        CHECK(r5b.ok && !r5b.relayed && cap.bcast == "192.168.1.127");

        // Multiple local interfaces: .200 skips /25 and wakes on /24 with .255
        cap = {};
        auto r6 = wakeInterfaces({targetOut25}, {}, {}, "PC", &both, localHook, relayHook, &cap);
        CHECK(r6.ok && !r6.relayed && cap.localCalls == 1 && cap.bcast == "192.168.1.255");

        // Foreign explicit override on local wake fails with HTTP 400 via default sendMagicPacket without relay fallthrough
        cap = {};
        auto r7 = wakeInterfaces({targetIn25}, "192.168.1.255", relays, "PC", &only25, nullptr, relayHook, &cap);
        CHECK(!r7.ok && r7.httpStatus == 400 && cap.relayCalls == 0);
    }
#endif

    std::printf("test_wake_on_lan: ALL %d CHECKS PASSED\n", g_checks);
    return 0;
}

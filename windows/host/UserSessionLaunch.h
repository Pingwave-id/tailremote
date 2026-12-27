#pragma once

#include "ProtectedFs.h"
#include <windows.h>
#include <shellapi.h>
#include <userenv.h>
#include <wtsapi32.h>
#include <cstdint>
#include <string>
#include <string_view>
#include <vector>

namespace tv {

inline std::wstring quoteWin32Arg(std::wstring_view arg) {
    std::wstring out = L"\"";
    for (size_t i = 0; i < arg.size(); ++i) {
        size_t bs = 0;
        while (i < arg.size() && arg[i] == L'\\') {
            ++bs;
            ++i;
        }
        if (i == arg.size()) {
            out.append(bs * 2, L'\\');
            break;
        } else if (arg[i] == L'"') {
            out.append(bs * 2 + 1, L'\\');
            out.push_back(L'"');
        } else {
            out.append(bs, L'\\');
            out.push_back(arg[i]);
        }
    }
    out.push_back(L'"');
    return out;
}

inline std::wstring buildAppLaunchCommandLine(std::wstring_view appPath, bool openPanel) {
    std::wstring cmd = quoteWin32Arg(appPath);
    if (!openPanel) cmd += L" --tray";
    return cmd;
}

enum class LaunchCallerIdentity {
    InteractiveUser,
    System,
    Unknown,
};

inline LaunchCallerIdentity detectLaunchCallerIdentity() {
    DWORD sessionId = 0;
    if (ProcessIdToSessionId(GetCurrentProcessId(), &sessionId) && sessionId == 0) {
        return LaunchCallerIdentity::System;
    }
    HANDLE tok = nullptr;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &tok)) {
        return LaunchCallerIdentity::Unknown;
    }
    DWORD needed = 0;
    GetTokenInformation(tok, TokenUser, nullptr, 0, &needed);
    LaunchCallerIdentity id = LaunchCallerIdentity::Unknown;
    if (needed > 0 && needed <= 4096) {
        std::vector<uint8_t> buf(needed);
        if (GetTokenInformation(tok, TokenUser, buf.data(), needed, &needed)) {
            const auto* tu = reinterpret_cast<const TOKEN_USER*>(buf.data());
            if (tu && tu->User.Sid && IsValidSid(tu->User.Sid)) {
                if (IsWellKnownSid(tu->User.Sid, WinLocalSystemSid) != FALSE) {
                    id = LaunchCallerIdentity::System;
                } else if (IsWellKnownSid(tu->User.Sid, WinLocalServiceSid) == FALSE &&
                           IsWellKnownSid(tu->User.Sid, WinNetworkServiceSid) == FALSE) {
                    id = LaunchCallerIdentity::InteractiveUser;
                }
            }
        }
    }
    CloseHandle(tok);
    return id;
}

inline bool isInteractiveUserToken(HANDLE token) {
    if (!token) return false;
    DWORD sessionId = 0;
    DWORD sz = sizeof(sessionId);
    if (!GetTokenInformation(token, TokenSessionId, &sessionId, sizeof(sessionId), &sz) ||
        sessionId == 0 || sessionId == 0xFFFFFFFF) {
        return false;
    }
    DWORD needed = 0;
    GetTokenInformation(token, TokenUser, nullptr, 0, &needed);
    if (needed == 0 || needed > 4096) return false;
    std::vector<uint8_t> buf(needed);
    if (!GetTokenInformation(token, TokenUser, buf.data(), needed, &needed)) return false;
    const auto* tu = reinterpret_cast<const TOKEN_USER*>(buf.data());
    if (!tu || !tu->User.Sid || !IsValidSid(tu->User.Sid)) return false;
    if (IsWellKnownSid(tu->User.Sid, WinLocalSystemSid) ||
        IsWellKnownSid(tu->User.Sid, WinLocalServiceSid) ||
        IsWellKnownSid(tu->User.Sid, WinNetworkServiceSid)) {
        return false;
    }
    return true;
}

template <typename Ops>
bool launchInteractiveAppFlow(Ops& ops, const std::wstring& appPath, const std::wstring& workDir, bool openPanel) {
    if (appPath.empty() || workDir.empty() || !ops.isValidLaunchTarget(appPath)) {
        return false;
    }
    const LaunchCallerIdentity caller = ops.callerIdentity();
    if (caller == LaunchCallerIdentity::Unknown) {
        return false;
    }
    if (caller == LaunchCallerIdentity::InteractiveUser) {
        return ops.shellExecute(appPath, openPanel ? nullptr : L"--tray", workDir);
    }

    ops.enablePrivilege(SE_TCB_NAME);
    ops.enablePrivilege(SE_ASSIGNPRIMARYTOKEN_NAME);
    ops.enablePrivilege(SE_INCREASE_QUOTA_NAME);

    HANDLE rawTok = nullptr;
    const DWORD consoleSession = ops.activeConsoleSessionId();
    if (consoleSession != 0xFFFFFFFF && consoleSession != 0) {
        if (!ops.queryUserToken(consoleSession, &rawTok)) {
            rawTok = nullptr;
        }
    }
    if (!rawTok) {
        const DWORD selfSession = ops.currentProcessSessionId();
        if (selfSession != 0 && selfSession != 0xFFFFFFFF && selfSession != consoleSession) {
            if (!ops.queryUserToken(selfSession, &rawTok)) {
                rawTok = nullptr;
            }
        }
    }
    if (!rawTok) return false;

    HANDLE primaryTok = nullptr;
    const bool dupOk = ops.duplicatePrimaryToken(rawTok, &primaryTok);
    ops.closeHandle(rawTok);
    if (!dupOk || !primaryTok) return false;

    if (!ops.isInteractiveUserToken(primaryTok)) {
        ops.closeHandle(primaryTok);
        return false;
    }

    void* envBlock = nullptr;
    if (!ops.createEnvironmentBlock(&envBlock, primaryTok) || !envBlock) {
        ops.closeHandle(primaryTok);
        return false;
    }

    std::wstring cmd = buildAppLaunchCommandLine(appPath, openPanel);
    const bool ok = ops.createProcessAsUser(primaryTok, appPath, cmd, envBlock, workDir, L"winsta0\\default");
    ops.destroyEnvironmentBlock(envBlock);
    ops.closeHandle(primaryTok);
    return ok;
}

struct Win32UserSessionLaunchOps {
    bool isValidLaunchTarget(const std::wstring& appPath) const {
        return fs::isRegularFile(appPath) && !fs::isPathOrAncestorReparsePoint(appPath);
    }
    LaunchCallerIdentity callerIdentity() const { return tv::detectLaunchCallerIdentity(); }
    void enablePrivilege(const wchar_t* privName) const { fs::enableProcessPrivilege(privName); }
    DWORD activeConsoleSessionId() const { return WTSGetActiveConsoleSessionId(); }
    DWORD currentProcessSessionId() const {
        DWORD sessionId = 0xFFFFFFFF;
        return ProcessIdToSessionId(GetCurrentProcessId(), &sessionId) ? sessionId : 0xFFFFFFFF;
    }
    bool queryUserToken(DWORD sessionId, HANDLE* outTok) const {
        return WTSQueryUserToken(sessionId, outTok) != FALSE;
    }
    bool duplicatePrimaryToken(HANDLE rawTok, HANDLE* primaryTok) const {
        return DuplicateTokenEx(rawTok, MAXIMUM_ALLOWED, nullptr,
                                SecurityIdentification, TokenPrimary, primaryTok) != FALSE;
    }
    bool isInteractiveUserToken(HANDLE token) const { return tv::isInteractiveUserToken(token); }
    bool createEnvironmentBlock(void** envBlock, HANDLE token) const {
        return CreateEnvironmentBlock(envBlock, token, FALSE) != FALSE;
    }
    void destroyEnvironmentBlock(void* envBlock) const {
        if (envBlock) DestroyEnvironmentBlock(envBlock);
    }
    void closeHandle(HANDLE h) const {
        if (h) CloseHandle(h);
    }
    bool shellExecute(const std::wstring& appPath, const wchar_t* params, const std::wstring& workDir) const {
        return reinterpret_cast<INT_PTR>(
                   ShellExecuteW(nullptr, L"open", appPath.c_str(), params, workDir.c_str(), SW_SHOWNORMAL)) > 32;
    }
    bool createProcessAsUser(HANDLE primaryTok, const std::wstring& appPath, std::wstring& cmd,
                             void* envBlock, const std::wstring& workDir, const wchar_t* desktopName) const {
        std::wstring desktop(desktopName ? desktopName : L"winsta0\\default");
        STARTUPINFOW si{};
        si.cb = sizeof(si);
        si.lpDesktop = desktop.data();
        si.dwFlags = STARTF_USESHOWWINDOW;
        si.wShowWindow = SW_SHOWNORMAL;
        PROCESS_INFORMATION pi{};
        const BOOL ok = CreateProcessAsUserW(
            primaryTok, appPath.c_str(), cmd.data(), nullptr, nullptr, FALSE,
            CREATE_UNICODE_ENVIRONMENT, envBlock, workDir.c_str(), &si, &pi);
        if (ok) {
            CloseHandle(pi.hThread);
            CloseHandle(pi.hProcess);
        }
        return ok != FALSE;
    }
};

inline bool relaunchAppForCurrentSession(const std::wstring& appPath, const std::wstring& workDir, bool openPanel) {
    Win32UserSessionLaunchOps ops;
    return launchInteractiveAppFlow(ops, appPath, workDir, openPanel);
}

} // namespace tv

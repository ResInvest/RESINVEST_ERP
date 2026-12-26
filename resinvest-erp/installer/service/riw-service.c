/* =========================================================================
   ResInvest ERP — usługa Windows (riw-service.exe).

   Usługa „ResInvestERP” startuje razem z systemem (bez logowania użytkownika), uruchamia dołączony Node.js z serwerem
   programu, pilnuje go i czysto zatrzymuje:
   * serwer zakończył się sam (błąd, zajęty port, baza jeszcze nie gotowa) → ponowne uruchomienie po 5, 10, 30, 60 s…,
   * zatrzymanie usługi / zamknięcie systemu → zamknięcie wejścia procesu; serwer kończy zapis i zamyka bazę (do 30 s),
   * awaria samej usługi → system uruchamia ją ponownie, a obiekt zadania (job) nie zostawia osieroconego serwera.

   Polecenia instalatora (wymagają administratora; kod 0 = wykonano):
     app-install auto|manual                usługa programu (konto NT SERVICE\ResInvestERP — bez uprawnień administratora)
     db-install <pg_ctl.exe> <folder> [ns]  usługa bazy „ResInvestERP-DB” (ns = konto NetworkService)
     start|stop|remove|exists <nazwa>       z oczekiwaniem na skutek
     protect <nazwa> <folder>               dostęp do folderu danych: system, administratorzy i konto usługi (nikt inny)

   Kompilacja: x86_64-w64-mingw32-gcc -O2 -Wall -municode -static -s -o riw-service.exe riw-service.c -ladvapi32
   ========================================================================= */
#ifndef UNICODE
#define UNICODE
#define _UNICODE
#endif
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <stdio.h>
#include <wchar.h>

#define APP L"ResInvestERP"
#define DB L"ResInvestERP-DB"
#define STOP_MS 30000
#define LONG_PATH 2048

static SERVICE_STATUS_HANDLE g_handle;
static SERVICE_STATUS g_status;
static HANDLE g_stop;                       /* zdarzenie: polecenie zatrzymania */
static wchar_t g_dir[LONG_PATH], g_data[LONG_PATH];

static void set_status(DWORD state, DWORD wait) {
  g_status.dwServiceType = SERVICE_WIN32_OWN_PROCESS;
  g_status.dwCurrentState = state;
  g_status.dwWaitHint = wait;
  g_status.dwControlsAccepted = state == SERVICE_RUNNING ? SERVICE_ACCEPT_STOP | SERVICE_ACCEPT_PRESHUTDOWN : 0;
  if (state == SERVICE_RUNNING || state == SERVICE_STOPPED) g_status.dwCheckPoint = 0; else g_status.dwCheckPoint++;
  SetServiceStatus(g_handle, &g_status);
}
static DWORD WINAPI handler(DWORD ctl, DWORD type, LPVOID data, LPVOID ctx) {
  (void)type; (void)data; (void)ctx;
  if (ctl == SERVICE_CONTROL_STOP || ctl == SERVICE_CONTROL_PRESHUTDOWN) { set_status(SERVICE_STOP_PENDING, STOP_MS + 5000); SetEvent(g_stop); return NO_ERROR; }
  if (ctl == SERVICE_CONTROL_INTERROGATE) { SetServiceStatus(g_handle, &g_status); return NO_ERROR; }
  return ERROR_CALL_NOT_IMPLEMENTED;
}

/* <dane>\logs\usluga.log — wyjście serwera (także błędy sprzed uruchomienia własnego dziennika); powyżej 5 MB od nowa */
static HANDLE open_log(void) {
  wchar_t f[LONG_PATH]; SECURITY_ATTRIBUTES sa = { sizeof sa, NULL, TRUE }; LARGE_INTEGER size; HANDLE h;
  CreateDirectoryW(g_data, NULL);
  _snwprintf(f, LONG_PATH - 1, L"%ls\\logs", g_data); f[LONG_PATH - 1] = 0; CreateDirectoryW(f, NULL);
  _snwprintf(f, LONG_PATH - 1, L"%ls\\logs\\usluga.log", g_data); f[LONG_PATH - 1] = 0;
  h = CreateFileW(f, FILE_APPEND_DATA | FILE_READ_ATTRIBUTES, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, &sa, OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
  if (h != INVALID_HANDLE_VALUE && GetFileSizeEx(h, &size) && size.QuadPart > 5 * 1024 * 1024) {
    CloseHandle(h);
    h = CreateFileW(f, FILE_APPEND_DATA, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, &sa, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
  }
  return h;
}
static void note(const char *text, DWORD value) {
  char line[256]; SYSTEMTIME t; DWORD n; HANDLE h = open_log();
  if (h == INVALID_HANDLE_VALUE) return;
  GetSystemTime(&t);
  n = (DWORD)snprintf(line, sizeof line, "%04d-%02d-%02dT%02d:%02d:%02dZ [USLUGA] %s (%lu)\r\n", t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute, t.wSecond, text, (unsigned long)value);
  WriteFile(h, line, n, &n, NULL); CloseHandle(h);
}

/* Uruchamia serwer i czeka na jego koniec albo na polecenie zatrzymania. Zwraca FALSE, gdy usługa ma się zakończyć. */
static BOOL run_once(DWORD *code) {
  wchar_t cmd[LONG_PATH * 3]; STARTUPINFOW si; PROCESS_INFORMATION pi; SECURITY_ATTRIBUTES sa = { sizeof sa, NULL, TRUE };
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION lim; HANDLE in_r = NULL, in_w = NULL, job, log, wait[2]; DWORD which, step; BOOL ok, go = TRUE;
  ZeroMemory(&si, sizeof si); ZeroMemory(&pi, sizeof pi); ZeroMemory(&lim, sizeof lim); *code = (DWORD)-1;
  if (!CreatePipe(&in_r, &in_w, &sa, 0)) { *code = GetLastError(); return TRUE; }
  SetHandleInformation(in_w, HANDLE_FLAG_INHERIT, 0);
  job = CreateJobObjectW(NULL, NULL);
  lim.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  if (job) SetInformationJobObject(job, JobObjectExtendedLimitInformation, &lim, sizeof lim);
  log = open_log();
  si.cb = sizeof si; si.dwFlags = STARTF_USESTDHANDLES; si.hStdInput = in_r; si.hStdOutput = si.hStdError = log;
  _snwprintf(cmd, LONG_PATH * 3 - 1, L"\"%ls\\runtime\\node.exe\" --disable-warning=ExperimentalWarning \"%ls\\server\\riw-server.mjs\"", g_dir, g_dir); cmd[LONG_PATH * 3 - 1] = 0;
  ok = CreateProcessW(NULL, cmd, NULL, NULL, TRUE, CREATE_NO_WINDOW | CREATE_SUSPENDED, NULL, g_dir, &si, &pi);
  if (!ok) { *code = GetLastError(); note("Nie mozna uruchomic runtime\\node.exe, blad", *code); }
  else {
    if (job) AssignProcessToJobObject(job, pi.hProcess);
    ResumeThread(pi.hThread);
    wait[0] = g_stop; wait[1] = pi.hProcess;
    which = WaitForMultipleObjects(2, wait, FALSE, INFINITE);
    if (which == WAIT_OBJECT_0) {
      go = FALSE; CloseHandle(in_w); in_w = NULL;                    /* koniec wejścia = polecenie zatrzymania dla serwera */
      for (step = 0; step < STOP_MS / 1000 && WaitForSingleObject(pi.hProcess, 1000) == WAIT_TIMEOUT; step++) set_status(SERVICE_STOP_PENDING, 5000);
      if (WaitForSingleObject(pi.hProcess, 0) == WAIT_TIMEOUT) { note("Serwer nie zakonczyl pracy na czas - zakonczony przez usluge, s", STOP_MS / 1000); if (job) TerminateJobObject(job, 1); else TerminateProcess(pi.hProcess, 1); WaitForSingleObject(pi.hProcess, 5000); }
    }
    GetExitCodeProcess(pi.hProcess, code);
    CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
  }
  if (in_w) CloseHandle(in_w);
  if (in_r) CloseHandle(in_r);
  if (log != INVALID_HANDLE_VALUE) CloseHandle(log);
  if (job) CloseHandle(job);
  return go;
}
static VOID WINAPI service_main(DWORD argc, LPWSTR *argv) {
  static const DWORD DELAY[] = { 5, 10, 30, 60 };
  DWORD code, fails = 0; ULONGLONG t0; (void)argc; (void)argv;
  g_handle = RegisterServiceCtrlHandlerExW(APP, handler, NULL); if (!g_handle) return;
  g_stop = CreateEventW(NULL, TRUE, FALSE, NULL);
  SetEnvironmentVariableW(L"RIW_DATA", g_data); SetEnvironmentVariableW(L"RIW_SERVICE", L"1");
  set_status(SERVICE_RUNNING, 0);
  for (;;) {
    t0 = GetTickCount64();
    if (!run_once(&code)) break;
    if (GetTickCount64() - t0 > 600000) fails = 0;                    /* pracował dłużej niż 10 min — odliczanie od początku */
    note("Serwer zakonczyl prace - ponowne uruchomienie; kod", code);
    if (WaitForSingleObject(g_stop, DELAY[fails < 3 ? fails : 3] * 1000) == WAIT_OBJECT_0) break;
    fails++;
  }
  set_status(SERVICE_STOPPED, 0);
}

/* ---------------- polecenia ---------------- */
static int fail(const wchar_t *what) { DWORD e = GetLastError(); fprintf(stderr, "Blad: %ls (%lu)\n", what, e); return e ? (int)e : 1; }
static DWORD state_of(SC_HANDLE s) { SERVICE_STATUS st; return QueryServiceStatus(s, &st) ? st.dwCurrentState : 0; }
static int wait_state(SC_HANDLE s, DWORD want, DWORD seconds) {
  for (DWORD i = 0; i < seconds * 5; i++) { if (state_of(s) == want) return 0; Sleep(200); }
  fprintf(stderr, "Blad: uplynal czas oczekiwania na usluge\n"); return 1460;
}
static int do_stop(SC_HANDLE s) {
  SERVICE_STATUS st;
  if (state_of(s) == SERVICE_STOPPED) return 0;
  if (!ControlService(s, SERVICE_CONTROL_STOP, &st) && GetLastError() != ERROR_SERVICE_NOT_ACTIVE && GetLastError() != ERROR_SERVICE_CANNOT_ACCEPT_CTRL) return fail(L"zatrzymanie uslugi");
  return wait_state(s, SERVICE_STOPPED, 60);
}
/* Nowa usługa albo aktualizacja istniejącej. Konto istniejącej usługi zostaje (administrator mógł wskazać konto domenowe). */
static int install(const wchar_t *name, const wchar_t *display, const wchar_t *descr, const wchar_t *bin, const wchar_t *deps, DWORD start, BOOL network) {
  wchar_t account[256]; SC_HANDLE m, s; int rc = 0; SERVICE_DESCRIPTIONW d; SERVICE_SID_INFO sid; SERVICE_FAILURE_ACTIONSW fa; SERVICE_FAILURE_ACTIONS_FLAG ff; SERVICE_PRESHUTDOWN_INFO pre;
  SC_ACTION act[3] = { { SC_ACTION_RESTART, 5000 }, { SC_ACTION_RESTART, 30000 }, { SC_ACTION_RESTART, 60000 } };
  const wchar_t *NS = L"NT AUTHORITY\\NetworkService";
  _snwprintf(account, 255, L"NT SERVICE\\%ls", name); account[255] = 0;
  m = OpenSCManagerW(NULL, NULL, SC_MANAGER_ALL_ACCESS); if (!m) return fail(L"menedzer uslug (wymagany administrator)");
  s = OpenServiceW(m, name, SERVICE_ALL_ACCESS);
  if (s) { if (!ChangeServiceConfigW(s, SERVICE_WIN32_OWN_PROCESS, start, SERVICE_ERROR_NORMAL, bin, NULL, NULL, deps, network ? NS : NULL, network ? L"" : NULL, display)) rc = fail(L"zmiana ustawien uslugi"); }
  else {
    s = CreateServiceW(m, name, display, SERVICE_ALL_ACCESS, SERVICE_WIN32_OWN_PROCESS, start, SERVICE_ERROR_NORMAL, bin, NULL, NULL, deps, network ? NS : account, NULL);
    if (!s && !network) s = CreateServiceW(m, name, display, SERVICE_ALL_ACCESS, SERVICE_WIN32_OWN_PROCESS, start, SERVICE_ERROR_NORMAL, bin, NULL, NULL, deps, NS, NULL);
    if (!s) rc = fail(L"utworzenie uslugi");
  }
  if (s) {
    d.lpDescription = (LPWSTR)descr; ChangeServiceConfig2W(s, SERVICE_CONFIG_DESCRIPTION, &d);
    sid.dwServiceSidType = SERVICE_SID_TYPE_UNRESTRICTED; ChangeServiceConfig2W(s, SERVICE_CONFIG_SERVICE_SID_INFO, &sid);
    ZeroMemory(&fa, sizeof fa); fa.dwResetPeriod = 86400; fa.cActions = 3; fa.lpsaActions = act; ChangeServiceConfig2W(s, SERVICE_CONFIG_FAILURE_ACTIONS, &fa);
    ff.fFailureActionsOnNonCrashFailures = TRUE; ChangeServiceConfig2W(s, SERVICE_CONFIG_FAILURE_ACTIONS_FLAG, &ff);
    pre.dwPreshutdownTimeout = STOP_MS + 10000; ChangeServiceConfig2W(s, SERVICE_CONFIG_PRESHUTDOWN_INFO, &pre);
    CloseServiceHandle(s);
  }
  CloseServiceHandle(m); return rc;
}
static int command(const wchar_t *cmd, const wchar_t *name) {
  SC_HANDLE m = OpenSCManagerW(NULL, NULL, SC_MANAGER_CONNECT), s; int rc = 0;
  if (!m) return fail(L"menedzer uslug");
  s = OpenServiceW(m, name, !wcscmp(cmd, L"exists") ? SERVICE_QUERY_STATUS : SERVICE_QUERY_STATUS | SERVICE_START | SERVICE_STOP | (!wcscmp(cmd, L"remove") ? DELETE : 0));
  if (!s) { rc = GetLastError() == ERROR_SERVICE_DOES_NOT_EXIST && (!wcscmp(cmd, L"stop") || !wcscmp(cmd, L"remove")) ? 0 : !wcscmp(cmd, L"exists") ? 1 : fail(L"otwarcie uslugi"); CloseServiceHandle(m); return rc; }
  if (!wcscmp(cmd, L"start")) {
    DWORD e = 0;                                                     /* obciazony komputer: system moze nie doczekac sie startu procesu (1053) - ponowienie */
    for (int i = 0; i < 4 && state_of(s) != SERVICE_RUNNING; i++) {
      if (StartServiceW(s, 0, NULL)) { e = 0; break; }
      e = GetLastError(); if (e == ERROR_SERVICE_ALREADY_RUNNING) { e = 0; break; }
      if (e != ERROR_SERVICE_REQUEST_TIMEOUT && e != ERROR_SERVICE_DATABASE_LOCKED) break;
      Sleep(3000);
    }
    if (e && state_of(s) != SERVICE_RUNNING) { SetLastError(e); rc = fail(L"uruchomienie uslugi"); } else rc = wait_state(s, SERVICE_RUNNING, 120);
  }
  else if (!wcscmp(cmd, L"stop")) rc = do_stop(s);
  else if (!wcscmp(cmd, L"remove")) { rc = do_stop(s); if (!DeleteService(s) && GetLastError() != ERROR_SERVICE_MARKED_FOR_DELETE) rc = fail(L"usuniecie uslugi"); }
  CloseServiceHandle(s); CloseServiceHandle(m); return rc;
}

/* icacls z folderu systemowego; zwraca kod programu */
static int icacls(const wchar_t *args) {
  wchar_t sys[MAX_PATH], cmd[LONG_PATH * 3]; STARTUPINFOW si; PROCESS_INFORMATION pi; DWORD code = 1;
  ZeroMemory(&si, sizeof si); si.cb = sizeof si;
  GetSystemDirectoryW(sys, MAX_PATH);
  _snwprintf(cmd, LONG_PATH * 3 - 1, L"\"%ls\\icacls.exe\" %ls", sys, args); cmd[LONG_PATH * 3 - 1] = 0;
  if (!CreateProcessW(NULL, cmd, NULL, NULL, FALSE, CREATE_NO_WINDOW, NULL, NULL, &si, &pi)) return fail(L"icacls");
  WaitForSingleObject(pi.hProcess, INFINITE); GetExitCodeProcess(pi.hProcess, &code);
  CloseHandle(pi.hThread); CloseHandle(pi.hProcess); return (int)code;
}
/* Uprawnienia nadane na folderze głównym, a zawartość je dziedziczy (reset) — także po dawnych instalacjach z zapisem dla wszystkich */
static int protect(const wchar_t *name, const wchar_t *dir) {
  BYTE buf[8192]; QUERY_SERVICE_CONFIGW *q = (QUERY_SERVICE_CONFIGW *)buf; DWORD n; wchar_t grant[512] = L"", args[LONG_PATH * 3]; int rc;
  SC_HANDLE m = OpenSCManagerW(NULL, NULL, SC_MANAGER_CONNECT), s = m ? OpenServiceW(m, name, SERVICE_QUERY_CONFIG) : NULL;
  if (!s || !QueryServiceConfigW(s, q, sizeof buf, &n)) { rc = fail(L"odczyt konta uslugi"); if (s) CloseServiceHandle(s); if (m) CloseServiceHandle(m); return rc; }
  if (q->lpServiceStartName && _wcsicmp(q->lpServiceStartName, L"LocalSystem")) {
    if (!_wcsicmp(q->lpServiceStartName, L"NT AUTHORITY\\NetworkService")) lstrcpyW(grant, L"\"*S-1-5-20:(OI)(CI)F\"");
    else if (!wcsncmp(q->lpServiceStartName, L".\\", 2)) { wchar_t pc[64]; DWORD k = 64; GetComputerNameW(pc, &k); _snwprintf(grant, 511, L"\"%ls\\%ls:(OI)(CI)F\"", pc, q->lpServiceStartName + 2); }
    else _snwprintf(grant, 511, L"\"%ls:(OI)(CI)F\"", q->lpServiceStartName);
  }
  CloseServiceHandle(s); CloseServiceHandle(m);
  _snwprintf(args, LONG_PATH * 3 - 1, L"\"%ls\" /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F %ls /Q", dir, grant); args[LONG_PATH * 3 - 1] = 0;
  if ((rc = icacls(args))) return rc;
  _snwprintf(args, LONG_PATH * 3 - 1, L"\"%ls\" /remove:g *S-1-5-32-545 *S-1-1-0 *S-1-5-11 /Q", dir); args[LONG_PATH * 3 - 1] = 0; icacls(args);
  _snwprintf(args, LONG_PATH * 3 - 1, L"\"%ls\\*\" /reset /T /C /Q", dir); args[LONG_PATH * 3 - 1] = 0; icacls(args);
  return 0;
}

int wmain(int argc, wchar_t **argv) {
  wchar_t exe[LONG_PATH], bin[LONG_PATH * 3], *p; SERVICE_TABLE_ENTRYW table[] = { { APP, service_main }, { NULL, NULL } }; SC_HANDLE m, s; BOOL db = FALSE;
  GetModuleFileNameW(NULL, exe, LONG_PATH); lstrcpynW(g_dir, exe, LONG_PATH);
  if ((p = wcsrchr(g_dir, L'\\'))) *p = 0;                               /* …\runtime\riw-service.exe → folder programu */
  if ((p = wcsrchr(g_dir, L'\\')) && !_wcsicmp(p, L"\\runtime")) *p = 0;
  if (!GetEnvironmentVariableW(L"RIW_DATA", g_data, LONG_PATH)) { if (!GetEnvironmentVariableW(L"ProgramData", g_data, LONG_PATH - 32)) lstrcpyW(g_data, L"C:\\ProgramData"); wcscat(g_data, L"\\ResInvestERP"); }
  if (argc < 2) { if (StartServiceCtrlDispatcherW(table)) return 0; fprintf(stderr, "ResInvest ERP - usluga Windows. Polecenia: app-install, db-install, start, stop, remove, exists\n"); return 2; }
  if (!wcscmp(argv[1], L"app-install")) {
    if ((m = OpenSCManagerW(NULL, NULL, SC_MANAGER_CONNECT))) { if ((s = OpenServiceW(m, DB, SERVICE_QUERY_STATUS))) { db = TRUE; CloseServiceHandle(s); } CloseServiceHandle(m); }
    _snwprintf(bin, LONG_PATH * 3 - 1, L"\"%ls\"", exe); bin[LONG_PATH * 3 - 1] = 0;
    return install(APP, L"ResInvest ERP Serwer", L"Serwer programu ResInvest ERP: strona programu, dane, kopie zapasowe, poczta.", bin, db ? L"Tcpip\0ResInvestERP-DB\0" : L"Tcpip\0", argc > 2 && !wcscmp(argv[2], L"manual") ? SERVICE_DEMAND_START : SERVICE_AUTO_START, FALSE);
  }
  if (!wcscmp(argv[1], L"db-install") && argc > 3) {
    _snwprintf(bin, LONG_PATH * 3 - 1, L"\"%ls\" runservice -N \"%ls\" -D \"%ls\" -w -t 120", argv[2], DB, argv[3]); bin[LONG_PATH * 3 - 1] = 0;
    return install(DB, L"ResInvest ERP \x2014 baza danych (PostgreSQL 17)", L"Baza danych programu ResInvest ERP; dostepna tylko na tym komputerze.", bin, L"Tcpip\0", SERVICE_AUTO_START, argc > 4 && !wcscmp(argv[4], L"ns"));
  }
  if (argc > 2 && (!wcscmp(argv[1], L"start") || !wcscmp(argv[1], L"stop") || !wcscmp(argv[1], L"remove") || !wcscmp(argv[1], L"exists"))) return command(argv[1], argv[2]);
  if (argc > 3 && !wcscmp(argv[1], L"protect")) return protect(argv[2], argv[3]);
  fprintf(stderr, "Nieznane polecenie\n"); return 2;
}

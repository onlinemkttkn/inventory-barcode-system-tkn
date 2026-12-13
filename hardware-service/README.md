# TKN Hardware Service 1.2.0

Windows Service for Rongta 80mm USB printer and cash drawer.

## Install
1. Confirm the Windows printer name is `RONGTA 80mm Series Printer`.
2. Right-click `INSTALL-SERVICE.bat` and choose Run as administrator.
3. The installer opens Hardware Settings and pairs this browser. Use `CONNECT-WEB.bat` to pair another browser on this computer.
4. Open `http://127.0.0.1:17890/health` and check version 1.2.0, token_required and printer_ready.
5. Run `TEST-DRAWER.bat` only when ready to test the physical drawer.

The service starts automatically with Windows and restarts after failures.
Commands require a random device token and an allowed Origin. The token is generated in the installed config and is never shipped in source or returned by health. Keep configuration backups private. Pairing is stored only in this browser's device storage and is removed from the URL immediately.

PowerShell fallback uses the same secure implementation on port 17891. Console binaries/configuration are generated in LocalAppData, not the source directory.

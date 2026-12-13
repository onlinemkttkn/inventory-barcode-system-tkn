# Secure Rongta Bridge 1.2.0

Run START-RONGTA-BRIDGE.bat to start the secure bridge on 127.0.0.1:17891. It compiles hardware-service/Program.cs and stores generated files in LocalAppData. Keep hardware-service next to printer-bridge.

Run hardware-service/CONNECT-WEB.bat and choose PowerShell mode in Hardware Settings. Commands require the device token and an allowed Origin. TEST-HEALTH.bat reads status; TEST-DRAWER.bat sends a physical drawer test only when explicitly run.

The bridge and Windows Service share their implementation. Update printer power, USB, paper and driver issues before physical testing. An already-saved sale is not cancelled by a drawer error.

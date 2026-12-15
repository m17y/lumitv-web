<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.lumitv.web</string>

  <key>ProgramArguments</key>
  <array>
    <string>__NODE_BIN__</string>
    <string>__ROOT__/server/src/server.js</string>
  </array>

  <key>WorkingDirectory</key>
  <string>__ROOT__/server</string>

  <key>EnvironmentVariables</key>
  <dict>
    <key>PORT</key><string>__PORT__</string>
    <key>HOST</key><string>0.0.0.0</string>
    <key>DATA_DIR</key><string>__ROOT__/data</string>
    <key>SITE_NAME</key><string>LumiTV</string>
    <key>TZ</key><string>Asia/Shanghai</string>
  </dict>

  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>

  <key>StandardOutPath</key>
  <string>__ROOT__/logs/lumitv.log</string>
  <key>StandardErrorPath</key>
  <string>__ROOT__/logs/lumitv.log</string>
</dict>
</plist>

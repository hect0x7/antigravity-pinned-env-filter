# Antigravity Pinned Environment Filter

![Before vs After Preview](docs/preview.png)

Standalone plugin for **Google Antigravity** that makes the sidebar **Filters → Environment** selection (`This computer`, `Remote`, or a specific remote machine) also apply to the **Pinned** conversations section.

独立的 **Google Antigravity** 原生插件，用于解决开启 Remote Control 后，侧栏 **Filters → Environment**（如 `This computer` / 指定远端电脑 / `Remote`）对 **Pinned（置顶会话）** 区域不生效的问题。

---

## Problem / 解决的问题

When Remote Control is enabled across multiple machines, selecting **Filters → Environment → This computer** filters the `Projects` list, but conversations pinned on other machines still appear under **Pinned**.

This plugin listens to Antigravity's native `projectsFilterBy` setting (`env:local`, `env:cloud`, `env:<instanceId>`) and hides non-matching pinned rows in real time without modifying Antigravity binaries or React DOM trees.

## Requirements / 运行前提

- **Node.js >= 22** (uses built-in `fetch` and `WebSocket`, zero third-party dependencies).
- Antigravity launched with a local Chrome DevTools debugging port (`DevToolsActivePort`):
  - If you already use a launcher/plugin that enables `--remote-debugging-port` (such as Agy Powertools), it works out of the box.
  - Otherwise, add `--remote-debugging-port=0` to your Antigravity launch command or desktop shortcut.

## Install / 安装

### Windows (PowerShell)

```powershell
git clone https://github.com/hect0x7/antigravity-pinned-env-filter.git
cd antigravity-pinned-env-filter
.\install.ps1
```

### macOS / Linux

```bash
git clone https://github.com/hect0x7/antigravity-pinned-env-filter.git
cd antigravity-pinned-env-filter
./install.sh
```

The installer copies the plugin to `~/.gemini/config/plugins/antigravity-pinned-env-filter`, enables it in `~/.gemini/config/config.json`, and immediately applies it if Antigravity is currently running with a debug port. Restart Antigravity to let the native sidecar auto-start on future launches.

## Uninstall / 卸载

- Windows: `.\uninstall.ps1`
- macOS / Linux: `./uninstall.sh`

Or disable/remove `~/.gemini/config/plugins/antigravity-pinned-env-filter` directly.

## Privacy & Security / 隐私与安全

- **Zero external network requests, zero telemetry.** Only connects to the local loopback CDP endpoint (`127.0.0.1`).
- Read-only access to Antigravity's in-memory `storageService` (`projectsFilterBy` key only).
- Does not patch `app.asar` or any Antigravity installation files.

## License

MIT

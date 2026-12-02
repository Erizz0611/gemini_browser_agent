# Gemini Browser Agent

Cho agent của Antigravity điều khiển **Chrome thật của bạn** (giữ nguyên tài khoản đã đăng nhập), theo cùng kiến trúc với Claude in Chrome:

```
Antigravity ──MCP(stdio)──► server/ (Node) ──WebSocket──► extension/ (Chrome MV3) ──CDP──► tab Chrome
```

- `extension/`: mã nguồn Playwright Extension 0.6.0 (Apache-2.0, Microsoft), ghim ở commit `f0d64ab` của `microsoft/playwright`.
- `server/`: MCP server bọc `@playwright/mcp` 0.0.86 (ép dùng `playwright@1.66.0-alpha-2026-12-01` để khớp với extension). Nó đưa ra toàn bộ tool `browser_*` của Playwright, cộng với tool riêng trong `server/src/customTools.js`.

## Cài đặt lần đầu

1. Build extension:
   ```powershell
   cd "E:\Gemini Browser Agent\extension"; npm install; npm run build
   ```
2. Cài server:
   ```powershell
   cd "E:\Gemini Browser Agent\server"; npm install
   ```
3. Nạp extension vào Chrome: mở `chrome://extensions`, bật **Developer mode**, bấm **Load unpacked**, chọn thư mục `E:\Gemini Browser Agent\extension\dist`.
4. Đăng ký với Antigravity: thêm vào `C:\Users\LENOVO\.gemini\config\mcp_config.json` (đã làm sẵn, bản sao lưu là `mcp_config.json.bak-2026-12-02`):
   ```json
   "gemini-browser-agent": {
     "command": "C:\\Program Files\\nodejs\\node.exe",
     "args": ["E:\\Gemini Browser Agent\\server\\src\\index.js"],
     "env": { "GBA_SESSION_NAME": "Gemini Browser Agent", "GBA_SESSION_COLOR": "blue" }
   }
   ```
5. Khởi động lại Antigravity, hoặc refresh MCP servers.

Lần đầu agent dùng trình duyệt, Chrome sẽ mở trang **connect** để bạn duyệt kết nối và chọn tab cho agent. Muốn bỏ qua bước duyệt, bấm icon extension, copy token rồi thêm `"PLAYWRIGHT_MCP_EXTENSION_TOKEN": "<token>"` vào `env` ở trên. Token là bí mật, đừng commit nó.

## Kiểm tra

```powershell
cd "E:\Gemini Browser Agent\server"; npm run smoke
```
`npm run smoke` chỉ liệt kê tool. Chạy `npm run smoke -- --live` để mở thử example.com trong Chrome.

## Thêm tính năng

- **Tool mới cho agent:** sửa `server/src/customTools.js` (có ví dụ trong file), rồi refresh MCP trong Antigravity.
- **Giao diện / hành vi extension:** sửa `extension/src/` (đọc `extension/design.md` trước), chạy `npm run build`, rồi bấm **Reload** extension trong `chrome://extensions`.

## Biến môi trường

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `GBA_SESSION_NAME` | Gemini Browser Agent | Tên nhóm tab của agent |
| `GBA_SESSION_COLOR` | blue | Màu nhóm tab (blue, red, yellow, green, pink, purple, cyan, orange) |
| `GBA_BACKGROUND` | (tắt) | `1` = không tự chuyển tab hay focus cửa sổ Chrome |
| `PLAYWRIGHT_MCP_EXTENSION_TOKEN` | (trống) | Token để bỏ qua bước duyệt kết nối |

## Cập nhật phiên bản Playwright

Extension và server phải cùng phiên bản giao thức. Khi nâng cấp, lấy `packages/extension` ở đúng commit tương ứng với bản `playwright` alpha mà `server/package.json` đang ép dùng.

## Giấy phép

Mã trong `extension/` thuộc Microsoft, phát hành theo Apache-2.0 (xem `extension/LICENSE`). Nếu đổi tên hoặc phát hành lại, giữ nguyên thông báo bản quyền và ghi rõ các thay đổi.

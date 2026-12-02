# Gemini Browser Agent

Cho agent của **Antigravity** điều khiển **Chrome thật của bạn** (giữ nguyên tài khoản đã đăng nhập). Kèm theo:

- **Side Panel trong Chrome** (giao diện chat tối giản): xem AI đang làm gì, chat với agent, trả lời câu hỏi của agent.
- **Nút dừng**: nút ô vuông đỏ trong ô chat khi agent đang làm việc, nút **Dừng** trên nhãn ở đáy tab, và phím tắt `Alt+Shift+X`.
- **Viền sáng màu Gemini** (xanh dương → tím → hồng) quanh tab đang bị AI điều khiển.

```
Antigravity ──MCP(stdio)──► server/ (Node) ──relay WebSocket──► extension/ (Chrome MV3) ──CDP──► tab Chrome
                                  │
                                  └──ws://127.0.0.1:17321-17330──► Side Panel (tiến trình, chat, nút dừng)
```

- `extension/`: dựa trên mã nguồn Playwright Extension 0.6.0 (Apache-2.0, Microsoft), ghim ở commit `f0d64ab` của `microsoft/playwright`. Đã thêm side panel, nút dừng khẩn cấp và viền sáng.
- `server/`: MCP server bọc `@playwright/mcp` 0.0.86 (ép dùng `playwright@1.66.0-alpha-2026-12-01` để khớp với extension). Nó đưa ra toàn bộ tool `browser_*` của Playwright, các tool nói chuyện với người dùng, và tool riêng trong `server/src/customTools.js`.

## Cài đặt

Cần có Node.js bản 20 trở lên, Chrome và Antigravity.

1. Build extension và cài server:
   ```powershell
   cd extension; npm install; npm run build; cd ..\server; npm install
   ```
2. Nạp extension vào Chrome: mở `chrome://extensions`, bật **Developer mode**, bấm **Load unpacked**, chọn thư mục `extension\dist`.
   Đừng cài thêm bản "Playwright Extension" từ Chrome Web Store, vì nó trùng ID với bản này.
3. Đăng ký với Antigravity: thêm vào `%USERPROFILE%\.gemini\config\mcp_config.json` trong mục `mcpServers` (sửa đường dẫn cho đúng máy bạn):
   ```json
   "gemini-browser-agent": {
     "command": "C:\\Program Files\\nodejs\\node.exe",
     "args": ["E:\\Gemini Browser Agent\\server\\src\\index.js"],
     "env": { "GBA_SESSION_NAME": "Gemini Browser Agent", "GBA_SESSION_COLOR": "blue" }
   }
   ```
4. Khởi động lại Antigravity, hoặc refresh MCP servers.

Khi agent cần dùng trình duyệt, Chrome mở trang **connect**:
- **Nếu side panel đang mở:** kết nối được tự cho phép, không hiện hộp thoại. Trang connect trở thành tab riêng của agent (có viền sáng, nằm trong nhóm tab của agent). Muốn agent làm việc trên một tab có sẵn, kéo tab đó vào nhóm tab của agent.
- **Nếu side panel đóng:** hộp thoại hiện ra để bạn bấm Allow và chọn tab.

Lưu ý: khi side panel mở, mọi chương trình trên máy kết nối qua extension đều được cho phép tự động, nên chỉ mở panel khi bạn đang dùng agent. Muốn bỏ qua bước duyệt: mở side panel, bấm **Kết nối**, copy token rồi thêm `"PLAYWRIGHT_MCP_EXTENSION_TOKEN": "<token>"` vào `env` ở trên. Token là bí mật, đừng commit nó.

## Sử dụng

- **Mở side panel:** bấm icon extension trên thanh công cụ. Panel tự tìm server đang chạy (cổng 17321–17330). Nếu có nhiều phiên Antigravity, bấm vào tên phiên trong ô chat để đổi phiên.
- **Tiến trình:** mỗi thao tác của agent (mở trang, nhấn, gõ chữ…) hiện thành một dòng nhỏ xen giữa các tin nhắn. Rê chuột vào dòng để xem kết quả. Góc trái ô chat cho biết agent đang làm gì.
- **Chat:**
  - Tin bạn gõ được đính kèm vào kết quả của tool trình duyệt kế tiếp, nên agent đọc được ngay khi đang làm việc.
  - Agent dùng `send_user_message` để báo tiến độ, và `ask_user` để hỏi bạn trước khi làm thao tác rủi ro. Câu hỏi hiện kèm nút **Đồng ý** / **Không**.
  - Giới hạn: Antigravity không có cổng nào cho bên ngoài gửi lệnh vào, nên **không bắt đầu được task mới từ Chrome**. Hãy giao task trong Antigravity.
- **Dừng nhiệm vụ:** khi agent đang làm việc, nút gửi trong ô chat biến thành nút ô vuông đỏ, bấm vào để dừng. Ngoài ra còn nút **Dừng** trên nhãn ở đáy tab và phím `Alt+Shift+X`. Khi dừng:
  - extension ngắt agent khỏi mọi tab;
  - extension báo thẳng cho mọi server đang chạy, **kể cả khi side panel đóng**. Server chặn mọi tool trình duyệt và báo agent dừng task, nên agent không tự kết nối lại được dù đã cài token;
  - câu hỏi đang chờ bị huỷ.

  Mở side panel và bấm **Tiếp tục** (góc trái ô chat) để agent dùng trình duyệt trở lại. Khi đó trang connect sẽ hỏi duyệt lại, trừ khi bạn đã cài token.
- **Viền sáng:** bật khi agent gắn vào tab, tắt khi agent rời tab. Nhãn ở đáy tab ẩn được bằng nút ✕.

## Tool mà agent thấy

| Tool | Tác dụng |
|---|---|
| `browser_*` (25 tool) | Điều khiển trình duyệt (từ Playwright MCP) |
| `send_user_message` | Gửi tin nhắn hiện lên side panel |
| `ask_user` | Hỏi bạn trên side panel và chờ trả lời (mặc định 5 phút) |
| `get_user_messages` | Đọc tin mới bạn gõ trên side panel |
| tool riêng | Thêm trong `server/src/customTools.js` |

## Kiểm tra

```powershell
cd server; npm run test:panel
```
`npm run test:panel` chạy một side panel giả để kiểm tra chat, ask_user, dừng và tiếp tục, không cần Chrome.

```powershell
cd server; npm run smoke
```
`npm run smoke` liệt kê tool. Chạy `npm run smoke -- --live` để mở thử example.com trong Chrome thật.

## Thêm tính năng

- **Tool mới cho agent:** sửa `server/src/customTools.js` (có ví dụ trong file), rồi refresh MCP trong Antigravity.
- **Extension:** sửa `extension/src/`, chạy `npm run build`, rồi bấm **Reload** extension trong `chrome://extensions`. Nên đọc `extension/design.md` trước.
  - Side panel: `src/ui/sidepanel.tsx`, `src/ui/sidepanel.css`
  - Viền sáng: `src/content/glow.js` (script vẽ viền) và `src/glow.ts` (bật/tắt viền)
  - Dừng khẩn cấp: `_emergencyStop()` trong `src/background.ts`
- **Server:**
  - Kênh nói chuyện với side panel: `src/panelHub.js`
  - Tool nói chuyện với người dùng: `src/bridgeTools.js`
  - Cách hiển thị tiến trình: `src/activity.js`

## Biến môi trường

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `GBA_SESSION_NAME` | Gemini Browser Agent | Tên phiên, cũng là tên nhóm tab |
| `GBA_SESSION_COLOR` | blue | Màu nhóm tab (blue, red, yellow, green, pink, purple, cyan, orange) |
| `GBA_BACKGROUND` | (tắt) | `1` = không tự chuyển tab hay focus cửa sổ Chrome |
| `GBA_PANEL_PORT` | 17321–17330 | Cố định cổng cho side panel |
| `PLAYWRIGHT_MCP_EXTENSION_TOKEN` | (trống) | Token để bỏ qua bước duyệt kết nối |

## Bảo mật

- Cổng của side panel chỉ nghe trên `127.0.0.1` và chỉ nhận kết nối có origin là chính extension này, nên trang web không kết nối vào được.
- Khi đang dừng khẩn cấp, mọi tool `browser_*` và tool riêng đều bị chặn. Chỉ các tool nói chuyện với người dùng còn hoạt động.

## Cập nhật phiên bản Playwright

Extension và server phải cùng phiên bản giao thức. Khi nâng cấp, lấy `packages/extension` ở đúng commit tương ứng với bản `playwright` alpha mà `server/package.json` đang ép dùng, rồi áp lại các thay đổi đánh dấu "Gemini Browser Agent" trong `extension/src`.

## Giấy phép

Mã gốc trong `extension/` thuộc Microsoft, phát hành theo Apache-2.0 (xem `extension/LICENSE`). Các file có ghi chú "Gemini Browser Agent" là phần đã sửa hoặc thêm vào. Icon trong `extension/icons/` là logo Antigravity, chỉ dùng cho mục đích cá nhân. Logo này là nhãn hiệu của Google, nên đừng phát hành extension lên Chrome Web Store với icon này.

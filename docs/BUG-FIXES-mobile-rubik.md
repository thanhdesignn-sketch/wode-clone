# Lỗi responsive mobile liên quan Rubik — triệu chứng, nguyên nhân, code khắc phục

Phạm vi: các lỗi trên điện thoại (dọc/ngang) dính tới cube 3D, đã sửa qua các commit `ec28e2d` → `bc2ce1c`.
Test: Chrome emulation (iPhone 13 390×664, iPhone SE 320×568, iPhone 13 ngang, Pixel 7, iPad Mini).

---

## 1. Cube nhỏ ở góc bị header làm mờ

- **Triệu chứng:** khi cube bay lên sát đầu màn hoặc nằm thu nhỏ ở góc trên, nó bị mờ trắng như nằm dưới sương.
- **Nguyên nhân:** canvas WebGL nằm ở `z-index: 20`. Header ở `z-index: 60` có nền gradient trắng mờ, nên phủ lên cube.
- **Khắc phục:** khi mép trên của cube chạm dải header thì nâng canvas lên trên header. Có độ trễ ±10px để class không bật tắt liên tục.

`src/styles.css:65`
```css
.rubik-layer.is-over { z-index: 61; }
```
`src/main.js:424`
```js
if (!state.desktop && !pre) {
  const top = out.y - out.size * 0.5, edge = headerBox.h + 28;
  const over = state.layerOver ? top < edge + 10 : top < edge;   // hysteresis
  if (over !== state.layerOver) { state.layerOver = over; rubikLayer.classList.toggle('is-over', over); }
} else if (state.layerOver) { state.layerOver = false; rubikLayer.classList.remove('is-over'); }
```

## 2. Vuốt thì cube giật, không trôi theo tay

- **Triệu chứng:** vuốt xong cube khựng lại rồi nhảy sang section sau. Ngón tay kéo mà cube không đi theo.
- **Nguyên nhân:** cuộn dùng snap của trình duyệt kèm một tween riêng. Trong lúc kéo, vị trí cube không khớp 1:1 với vị trí cuộn.
- **Khắc phục:**
  - `paging.js` tự quản lý cuộn: trong lúc kéo, trang bám tay 1:1. Thả tay ra thì trượt theo đường cong Hermite bậc 3, giữ nguyên tốc độ lúc nhả và về đúng đỉnh section.
  - Cube ở chế độ `exact` nên đi theo vị trí cuộn từng khung hình.

`src/paging.js:58`
```js
const T = Math.min(GLIDE, Math.max(0.3, 0.3 + (GLIDE - 0.3) * Math.abs(D) / vh)); // 0,8 s / 1 màn
// tick
const u = Math.min(1, g.t / g.T), u2 = u * u, u3 = u2 * u;
y = g.from + (u3 - 2 * u2 + u) * g.T * g.v0 + (3 * u2 - 2 * u3) * g.D;
```

## 3. Section cao hơn 1 màn nên điểm dừng cắt giữa nội dung và cube đè chữ

- **Triệu chứng:** trên iPhone 13/SE, vuốt dừng lưng chừng About, Work hoặc Contact. Cube dừng đè lên chữ hoặc form.
- **Nguyên nhân:** khoảng cách và cỡ chữ cố định theo px. Nội dung cao hơn chiều cao màn hình nên phải thêm điểm dừng phụ.
- **Khắc phục:**
  - Ở màn dọc, khoảng cách và cỡ chữ co theo `svh`, nên mỗi section vừa đúng 1 màn. Kết quả đo:
    - iPhone 13: About 602, Work 639, Contact 586 / 664px.
    - SE: 542, 561, 524 / 568px.
  - Điểm dừng phụ chỉ thêm khi section tràn quá 6% chiều cao màn hình (màn ngang vẫn dùng).

`src/flight.js:22`
```js
export const tallOver = (h, vh) => (h - vh > vh * 0.06 ? h - vh : 0);
```
`src/styles.css` (block `@media (max-width: 1023px) and (orientation: portrait)`)
```css
.panel { padding: calc(var(--header-h) + var(--safe-t) + 4px) var(--pad-x) calc(14px + var(--safe-b)); }
.anchor-about { width: min(52vw, 25svh, 300px); height: min(52vw, 25svh, 300px); }
.about-heading { font-size: clamp(.9rem, 2.3svh, 1.04rem); }
.work-stage.is-ring { height: min(60svh, 124vw); min-height: 0; }
.field-area { height: clamp(52px, 13svh, 108px); }
```

## 4. Work: card trước mặt che nút "View all", caption bị đẩy xuống

- **Triệu chứng:** card WebGL ở hàng trước (cùng canvas với cube) che nút "View all". Caption chiếm thêm một hàng nên section tràn.
- **Khắc phục:** đưa footer lên trên canvas, đẩy cube lên một chút, và cho caption nổi đè lên vòng card.

```css
.work-foot { position: relative; z-index: 22; }           /* trên canvas cards */
.work-stage.is-ring .anchor-work { top: 46%; }
.ring-caption { position: absolute; left: 50%; bottom: calc(100% + 10px); translate: -50% 0; width: max-content; z-index: 22; }
```

## 5. Contact: cube đè ô Email, chữ "LET'S WORK" xuống dòng trên SE

- **Triệu chứng:** cube chiếm một hàng riêng và đè lên ô Email. Tab "LET'S WORK" bị gãy dòng ở màn 320px.
- **Khắc phục:** cube thu nhỏ và nằm góc phải ngang hàng với tab. Tab được chừa chỗ bên phải cho cube, không xuống dòng và chữ nhỏ lại theo `svh`.

```css
.contact-grid { position: relative; gap: 0; }
.anchor-contact { --s: clamp(50px, 9svh, 76px); position: absolute; top: calc(var(--s) * -0.38); right: -6px;
  width: var(--s); height: var(--s); margin: 0; z-index: 2; }
.contact-tabs { padding-right: calc(clamp(50px, 9svh, 76px) + 2px); gap: 10px; white-space: nowrap; }
.contact-tab, .contact-sep { font-size: clamp(.9rem, 2.6svh, 1.3rem); }
```
Trên màn ≤359px (SE), checkbox đổi thành chip, nút cho xuống dòng, ẩn icon. Nhờ vậy Contact còn 524/568px và cube không phải nhường chỗ.
```css
@media (max-width: 359px) {
  .check .box { display: none; }
  .check input:checked ~ span:last-child { background: var(--orange-text); color: #fff; }
  .action-btn { white-space: normal; line-height: 1.2; padding: 8px 12px; font-size: .82rem; }
  .action-btn svg { display: none; }
}
```

## 6. Khối văng (vật lý) có thể đè chữ

- **Rủi ro:** khi chuyển section các khối bung ra. Nếu không giới hạn, khối có thể bay qua chữ.
- **Khắc phục:**
  - Kẹp khoảng văng tối đa bằng 1 bề rộng khối.
  - Khi cube tới nơi, lò xo hút các khối về. Đo được cube khít lại sau khoảng 0,3–0,5 s.

`src/rubik.js:369`
```js
const MAXOFF = 1.0; // cube units ≈ one piece width
if (L > MAXOFF) { b.off.multiplyScalar(MAXOFF / L); b.vel.multiplyScalar(0.6); }
```

---

### Còn lại / cần kiểm tra trên máy thật
- Màn ngang vẫn có điểm dừng phụ vì section không vừa 1 màn. Ở Work, cube có lúc dính sát mép trên (y≈8px).
- Chưa test Safari iOS thật (thanh địa chỉ co giãn có thể làm lệch `svh` / `lvh`).

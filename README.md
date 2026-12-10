# Recruitment Platform — Frontend

Đây là project [Next.js](https://nextjs.org) khởi tạo bằng [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app), là giao diện web cho backend ở [`recruitment-platform-be`](../recruitment-platform-be).

## Bắt đầu

Chạy dev server:

```bash
npm run dev
```

Mở [http://localhost:3000](http://localhost:3000) trên trình duyệt để xem kết quả.

## Deploy lên AWS Amplify

App này deploy lên AWS Amplify Hosting (SSR): Amplify console → Create new
app → GitHub → repo này, nhánh `main`; mỗi commit mới trên `main` sẽ tự
build và deploy. Gần như mọi route ở đây đều server-rendered (cả middleware
và server action), nên dùng chế độ SSR của Amplify, không phải static export.
Build chạy theo [`amplify.yml`](amplify.yml).

**Domain:** frontend và backend phải nằm chung một tên miền gốc, ví dụ
`app.example.com` (Amplify custom domain) và `api.example.com` (EC2,
`API_DOMAIN`). Socket chat và widget trợ lý kết nối từ trình duyệt thẳng tới
backend và xác thực bằng cookie `access_token` mà app này đặt; cookie chỉ
được gửi sang backend khi nó đặt cho tên miền gốc chung (`COOKIE_DOMAIN`).
Trên domain mặc định `*.amplifyapp.com` (và URL preview của pull request)
mọi thứ khác vẫn chạy, riêng socket sẽ bị từ chối.

Set biến môi trường sau ở Amplify (Hosting → Environment variables).
`amplify.yml` ghi chúng vào `.env.production` lúc build, vì server SSR của
Amplify không đọc biến môi trường lúc chạy:

- `BACKEND_URL` — origin HTTPS của backend (EC2 sau nginx, xem
  `recruitment-platform-be/DEPLOY.md`), phía server dùng để gọi API. Không
  public tới browser.
- `NEXT_PUBLIC_BACKEND_URL` — cùng origin đó nhưng expose ra browser bundle,
  dùng cho socket chat (`src/lib/realtime/socket.ts`) và socket của widget
  trợ lý (`src/lib/realtime/assistant-socket.ts`). **Bắt buộc phải set** —
  không có edge proxy nào route `/socket.io` trên domain của app.
- `COOKIE_DOMAIN` — tên miền gốc chung, ví dụ `example.com`. Để trống thì
  cookie chỉ thuộc host của app và socket không xác thực được (xem
  `src/lib/constants/auth.ts`).

Backend (EC2) cũng cần set `CORS_ORIGIN` đúng bằng origin của app, ví dụ
`https://app.example.com` — frontend và backend là hai origin khác nhau.

Xem thêm [tài liệu deploy Next.js](https://nextjs.org/docs/app/building-your-application/deploying) nếu cần.

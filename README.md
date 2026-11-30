# CMID

CMID là hệ thống quản lý nội dung và thương mại vật liệu xây dựng. Dự án gồm giao diện React, REST API NestJS, PostgreSQL/Supabase qua Prisma và một dịch vụ tạo mô hình 3D TRELLIS tùy chọn dành cho Apple Silicon.

## Kiến trúc

```text
Trình duyệt
  ├─ tải giao diện ────> Frontend React (Vite, cổng 5173)
  ├─ REST + cookie/JWT ─> Backend NestJS (cổng 3000) ─> Prisma ─> PostgreSQL/Supabase
  └─ /trellis-api ─────> Vite proxy ─> TRELLIS bridge (FastAPI, cổng 7861)
                                        └─ TRELLIS.2/PyTorch MPS
```

Frontend và backend là npm Workspaces. TRELLIS là dự án Python độc lập, không thuộc npm Workspaces và không bắt buộc để chạy các chức năng web/API thông thường.

## Cấu trúc thư mục

```text
cmid/
├── apps/
│   ├── frontend/          # React 19, TypeScript, Vite, Vitest
│   ├── backend/           # NestJS, Prisma, Jest
│   └── trellis-silicon/   # Python 3.11+, PyTorch MPS, FastAPI/Gradio
├── packages/              # Vị trí dành cho package dùng chung trong tương lai
├── report/                # Tài liệu và báo cáo dự án
├── package.json           # Workspaces và script dùng chung
├── render.yaml            # Blueprint backend cho một Git checkout CMID
└── package-lock.json      # Lockfile npm duy nhất
```

## Yêu cầu

- Node.js 22 LTS (từ `22.14.0`) hoặc 24 LTS. Môi trường kiểm thử dùng `22.14.0`.
- npm `10.9.0` trở lên. Lockfile được tạo bằng npm `10.9.2`.
- PostgreSQL/Supabase nếu cần chạy backend đầy đủ.
- Riêng TRELLIS: macOS Apple Silicon, Python 3.11+, 24 GB unified memory khuyến nghị và quyền tải các model Hugging Face được yêu cầu trong `apps/trellis-silicon/README.md`.

Kiểm tra phiên bản:

```bash
node --version
npm --version
```

## Cài đặt

Sau khi repository CMID chung đã được tạo trên GitHub, clone repository đó. Thay `OWNER` bằng tài khoản hoặc tổ chức đã được cấp quyền.

```bash
git clone https://github.com/OWNER/cmid.git
cd cmid
npm ci
```

Nếu đã nhận trọn thư mục `cmid` hoặc cần cập nhật dependency, có thể dùng lệnh dưới đây tại root.

```bash
npm install
```

Lệnh này cài dependency của root, frontend và backend bằng npm Workspaces. Không chạy `npm install` lần nữa trong `apps/frontend` hoặc `apps/backend`.

## Biến môi trường

Tạo file local từ mẫu, không commit các file `.env` thật:

```bash
cp apps/frontend/.env.example apps/frontend/.env
cp apps/backend/.env.example apps/backend/.env
```

Trên Windows PowerShell, thay `cp` bằng `Copy-Item`. Nếu đã có `.env` thì kiểm tra các biến hiện tại trước khi sửa.

Frontend cần `VITE_API_URL`. Để khởi động backend, điền `DATABASE_URL`, `GOOGLE_CLIENT_ID` và hai JWT secret khác nhau có ít nhất 32 ký tự. Chạy lệnh dưới đây hai lần để tạo hai secret. Để đăng nhập Google, `GOOGLE_CLIENT_ID` và `VITE_GOOGLE_CLIENT_ID` phải dùng cùng Client ID và origin frontend phải được phép trong Google Cloud Console.

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Các biến `VITE_*` được đóng gói vào mã trình duyệt và không được chứa secret. `SUPABASE_SECRET_KEY`, JWT secret, database URL và warehouse API key chỉ được đặt ở backend hoặc secret manager của nền tảng triển khai.

Các URL PostgreSQL tới Supabase dùng hostname đầy đủ và `sslmode=verify-full`. Prisma Client qua `pg` xác minh CA và hostname bằng `sslrootcert`. Prisma CLI 7.10.1 đọc `DIRECT_URL` và dùng bộ tham số tương đương của schema engine gồm `sslmode=require`, `sslaccept=strict` và `sslcert`. Build đóng gói `apps/backend/supabase-prod-ca-2021.crt` vào `dist`. Nếu đặt `SUPABASE_DB_CA_FILE`, đường dẫn tương đối được tính từ thư mục chứa CA mặc định của mã nguồn hoặc bản build.

`WAREHOUSE_MODE=mock` bật kho mô phỏng trong môi trường phát triển. Với kho ngoài, đặt `WAREHOUSE_MODE=remote` và điền `WAREHOUSE_BASE_URL`, `WAREHOUSE_API_KEY`.

Backend build sẽ tự tạo Prisma Client. Nếu vừa đổi schema khi đang phát triển, chạy `npm run prisma:generate`. Với database **phát triển mới** mà bạn được phép thay đổi, điền `DIRECT_URL` trỏ đúng database đó rồi mới áp dụng migration từ root.

```bash
npm run db:migrate:deploy --workspace=backend
```

Không chạy migration lên database production khi chưa kiểm tra backup và môi trường đích.

## Chạy phát triển

Chạy cả frontend và backend từ root:

```bash
npm run dev
```

Hoặc chạy riêng từng ứng dụng:

```bash
npm run dev:frontend
npm run dev:backend
```

Quy trình cũ từ thư mục ứng dụng vẫn hoạt động mà không cần cài dependency lần hai:

```bash
cd apps/frontend
npm run dev
```

```bash
cd apps/backend
npm run start:dev
```

Frontend mở tại `http://localhost:5173`; backend dùng `http://localhost:3000/api` theo cấu hình mẫu.

## Build, lint và test

Từ root:

```bash
npm run build
npm run lint
npm test
```

Chạy riêng bộ test:

```bash
npm run test:frontend
npm run test:backend
```

Các lệnh kiểm tra riêng:

```bash
npm run build --workspace=frontend
npm run build --workspace=backend
npm run test:typecheck --workspace=frontend
npm run test:e2e --workspace=backend
```

## TRELLIS/AI 3D (tùy chọn)

TRELLIS giữ dependency Python riêng trong `apps/trellis-silicon/requirements.lock`. Không cài các dependency này bằng npm.

```bash
cd apps/trellis-silicon
bash setup.sh
source .venv/bin/activate
python -m trellis_silicon.cmid_api
```

CMID bridge chỉ lắng nghe loopback tại `http://127.0.0.1:7861`. Khi chạy `npm run dev` và `.venv` đã tồn tại, Vite có thể tự khởi động bridge, đồng thời proxy `/trellis-api` đến cổng 7861. Gradio UI độc lập chạy bằng `trellis-silicon-web` tại cổng 7860.

Thiết lập lần đầu có thể tải model lớn và yêu cầu quyền Hugging Face. Xem hướng dẫn, yêu cầu phần cứng và tùy chọn Metal tại `apps/trellis-silicon/README.md`.

## Deployment từ GitHub monorepo

Dùng cùng một repository GitHub cho website và API. Kiểm tra trên Preview hoặc staging với database riêng trước khi chuyển domain và branch production.

| Thiết lập | Vercel frontend | Render backend |
| --- | --- | --- |
| Runtime | Node.js 22.x, preset Vite | Node.js 22.x, Web Service |
| Root Directory | `apps/frontend`, bật quyền đọc file ngoài Root Directory | Để trống (root repository) |
| Install | `cd ../.. && npm ci --include=dev` | Gộp trong Build Command |
| Build | `npm run build` | `npm ci --include=dev && npm run build --workspace=backend` |
| Output | `dist` | Nest tạo `apps/backend/dist` |
| Start | Vercel phục vụ static build | `npm run start:prod --workspace=backend` |
| Health | Trang `/` và một route SPA như `/products` | `/api/ready` (gồm truy vấn database) |

Blueprint gốc `render.yaml` nhắm tới dịch vụ Render hiện có `CMIDWEB` trên nhánh `main` và tắt auto-deploy trong lúc kiểm chứng. Backend Render và frontend Vercel dùng chung monorepo và SHA của bản phát hành. Blueprint `apps/backend/render.yaml` dành cho repo backend cũ. Cả hai Blueprint chỉ build ứng dụng và không tự chạy migration. `npm run build --workspace=backend` tự tạo Prisma Client. Tách `prisma migrate deploy` khỏi build, chạy có kiểm soát với đúng `DIRECT_URL` trước khi phát hành thay đổi schema. [Vercel Build Settings](https://vercel.com/docs/builds/configure-a-build) · [Render Monorepo Support](https://render.com/docs/monorepo-support)

Trên Vercel frontend, đặt `VITE_API_URL` là URL công khai của API kèm `/api`, `VITE_SITE_URL` là URL website và `VITE_GOOGLE_CLIENT_ID` là Web Client ID. Đặt `VITE_TRELLIS_API_URL` khi có máy chủ TRELLIS độc lập. File `apps/frontend/vercel.json` quản lý redirect và rewrite SPA.

Trên backend, điền `DATABASE_URL`, `DIRECT_URL` phục vụ migration, `GOOGLE_CLIENT_ID` trùng Client ID ở frontend, hai JWT secret khác nhau và `CORS_ORIGINS` gồm các origin frontend chính xác. Giữ `SUPABASE_DB_CA_FILE=supabase-prod-ca-2021.crt` và `CASSO_WEBHOOK_MODE=test` trong giai đoạn kiểm chứng. Dùng `AUTH_COOKIE_SECURE=true` với HTTPS. Với frontend và API cùng site, thử `AUTH_COOKIE_SAME_SITE=lax`. Với hai site khác nhau, thử `none` trong staging và kiểm tra cookie đăng nhập/refresh trên trình duyệt vì chính sách chặn cookie bên thứ ba có thể áp dụng.

Nếu dùng Vercel cho API, tạo project riêng với Root Directory `apps/backend`, preset Other và Node.js 22.x. Bật quyền đọc file ngoài Root Directory. Đặt Install Command là `cd ../.. && npm ci --include=dev` và Build Command là `npm run build`. Giữ Output Directory theo mặc định, Node Function tự chạy API handler. Kiểm tra việc dùng root lockfile cho bước build và đóng gói function, endpoint `/api/products`, CORS và giới hạn upload/SSE trên Preview. Xem phạm vi tài liệu chia sẻ trong [report](report/README.md).

## Lỗi thường gặp

- `npm` báo không tìm thấy workspace: bảo đảm terminal đang ở root `cmid` và `npm --version` từ 10.9 trở lên.
- Frontend báo thiếu `VITE_API_URL`: tạo `apps/frontend/.env` từ file mẫu rồi khởi động lại Vite.
- Backend dừng vì thiếu `DATABASE_URL` hoặc JWT secret: kiểm tra `apps/backend/.env`; không dùng giá trị mẫu ở production.
- Prisma Client chưa tồn tại hoặc không khớp schema: chạy `npm run prisma:generate` tại root.
- CORS/cookie đăng nhập lỗi: thêm đúng origin vào `CORS_ORIGINS`, bảo đảm `FRONTEND_URL`, `AUTH_COOKIE_SECURE` và `AUTH_COOKIE_SAME_SITE` phù hợp HTTP/HTTPS thực tế.
- Chức năng 3D báo chưa kết nối TRELLIS: hoàn tất `bash apps/trellis-silicon/setup.sh`, kiểm tra cổng 7861 và file log `apps/trellis-silicon/outputs/cmid-api.log`.
- Cổng 3000, 5173 hoặc 7861 đã được dùng: dừng tiến trình đang chiếm cổng hoặc điều chỉnh cấu hình của dịch vụ liên quan.

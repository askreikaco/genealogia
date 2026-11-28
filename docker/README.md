# Tự đặt máy chủ Gia phả (self-host)

Hướng dẫn này dành cho một gia đình muốn chạy máy chủ Gia phả của riêng mình. Mọi dữ liệu nằm trên máy của bạn.
English version: see the last section.

## 1. Cần gì

- Một máy chạy Linux, macOS hoặc Windows (WSL2) có **Docker** và **Docker Compose v2** (`docker compose version`).
- RAM và đĩa đủ cho Docker cộng dữ liệu, ảnh và các bản sao lưu (đĩa tăng theo số ảnh và số bản sao lưu giữ lại).
- Tuỳ chọn: một tên miền riêng và một reverse proxy có HTTPS (mục 8).

## 2. Cài đặt

```sh
git clone https://github.com/askreikaco/genealogia.git
cd genealogia/docker
cp env.example .env
```

Mở `.env` và điền các dòng sau (các dòng khác giữ nguyên, mặc định đã đủ):

- `POSTGRES_PASSWORD`: mật khẩu cơ sở dữ liệu, chỉ dùng chữ và số.
- `SESSION_SECRET`: khoá ký đăng nhập, tối thiểu 32 ký tự. Tạo bằng:
  ```sh
  openssl rand -hex 32
  ```
- `PORT`: cổng trên máy bạn (mặc định 8080).

Sau đó khởi chạy:

```sh
docker compose up -d
```

Lần đầu máy sẽ build ảnh và tạo cơ sở dữ liệu, mất vài phút. Kiểm tra:

```sh
docker compose ps
curl http://localhost:8080/healthz
```

`/healthz` trả về `{"ok":true,...}` khi máy chủ và cơ sở dữ liệu đều sẵn sàng.

## 3. Mở và lập gia phả đầu tiên

1. Mở **http://localhost:8080** trong trình duyệt (đổi số cổng nếu bạn đặt `PORT` khác).
2. Đăng nhập. Có hai cách:
   - **Google**: đặt `GOOGLE_CLIENT_ID` và `GOOGLE_CLIENT_SECRET` trong `.env` (xem `env.example`), rồi `docker compose up -d`.
   - **Mã đăng nhập** (không cần Google): tạo hash của mã bằng `printf '%s' 'mã-của-bạn' | sha256sum`, đặt `EDITORS=Tên của bạn:<hash>` trong `.env`, rồi `docker compose up -d`.
3. Trên trang chủ chọn **Lập gia phả mới**, điền tên họ, và bạn trở thành Chủ họ của gia phả đó. Sau đó có thể mời người thân.

Các tính năng gửi thư, Google Sheet, AI đều **tắt mặc định**. Muốn bật, xem từng dòng được ghi chú trong `env.example`. Mọi lệnh `docker compose` chạy trong thư mục `docker/`.

## 4. Sao lưu hằng ngày

Dịch vụ `backup` tự chạy `pg_dump` mỗi ngày, lưu vào kho `backups` và giữ **14 bản mới nhất**. Xem danh sách:

```sh
docker compose exec backup ls -lh /backups
```

**Sao lưu ra ngoài máy.** Kho `backups` nằm trên cùng một ổ đĩa với dữ liệu. Hãy chép định kỳ file `.dump` sang một ổ hoặc máy khác:

```sh
docker compose exec -T backup cat /backups/giapha-20261128-031500.dump > giapha-backup.dump
```

Chạy sao lưu ngay (ví dụ trước khi cập nhật):

```sh
docker compose exec backup sh /usr/local/bin/backup.sh
```

**Khôi phục** từ một file `.dump`:

```sh
docker compose stop app
docker compose exec -T db pg_restore -U giapha -d giapha --clean --if-exists < giapha-backup.dump
docker compose start app
```

Thay `giapha` bằng `POSTGRES_USER` và `POSTGRES_DB` trong `.env` nếu bạn đã đổi. Bản sao lưu chứa toàn bộ dữ liệu gia đình: hãy giữ kín như giữ sổ gia phả.

## 5. Cập nhật phiên bản mới

```sh
docker compose exec backup sh /usr/local/bin/backup.sh   # sao lưu trước
git -C .. pull
docker compose up -d --build
```

Mỗi lần khởi động, máy chủ tự chạy migration (idempotent), nên không cần lệnh riêng. Dữ liệu được giữ nguyên.

## 6. Chuyển gia phả đi và đến

Dùng **gói .zip đầy đủ** (không phải ảnh chụp cơ sở dữ liệu):

- **Chuyển đi**: trong app, mở **Tải về**, chọn dòng họ, tải gói `.zip`.
- **Chuyển đến**: trên máy chủ mới, đăng nhập, chọn **Nhập gói (.zip) từ máy chủ khác**. Gói tạo một dòng họ mới từ dữ liệu đó.

## 7. Dữ liệu và quyền riêng tư

- Máy chủ không gửi dữ liệu đi đâu nếu bạn không bật thư, Google, Sheet hay AI.
- Thông tin liên lạc và ngày sinh đầy đủ của người còn sống chỉ hiển thị cho thành viên đã đăng nhập.
- `.env` chứa khoá và mật khẩu: **không chia sẻ, không commit**. File `.env` đã nằm trong `.gitignore`.
- Bản `.dump` và kho `backups` chứa toàn bộ dữ liệu. Mã hoá khi chép ra ngoài nếu có thể.

## 8. Tên miền riêng và HTTPS

Máy chủ chỉ nghe ở cổng `PORT` trên máy. Để dùng tên miền riêng có HTTPS, đặt một reverse proxy phía trước. Ví dụ với Caddy (tự lấy chứng chỉ):

```
gia-pha.example.org {
	encode gzip
	reverse_proxy localhost:8080
}
```

Trong `.env`, đặt `PUBLIC_URL=https://gia-pha.example.org` rồi chạy `docker compose up -d` để đường dẫn trong thư và liên kết đúng.

Bạn cũng có thể dùng Nginx, Traefik hoặc dịch vụ tunnel bất kỳ. Nếu bật đăng nhập Google hoặc passkey, đặt `GP_PASSKEY_RP_ID` là tên miền đó.

---

## English

**Requirements:** Docker with Compose v2, enough RAM and disk for Docker, the data, photos and backups.

**Setup**

```sh
git clone https://github.com/askreikaco/genealogia.git && cd genealogia/docker
cp env.example .env          # then set POSTGRES_PASSWORD, SESSION_SECRET (openssl rand -hex 32), PORT
docker compose up -d
```

Open http://localhost:8080 (or your `PORT`). `curl http://localhost:8080/healthz` should return `{"ok":true,...}`.
Sign in (Google, or an `EDITORS` code: `printf '%s' 'code' | sha256sum`), then **Lập gia phả mới** creates the first family.

**Backups:** the `backup` service dumps the database daily into the `backups` volume and keeps the newest 14.
Copy them off the machine. Restore:

```sh
docker compose stop app
docker compose exec -T db pg_restore -U giapha -d giapha --clean --if-exists < giapha-backup.dump
docker compose start app
```

**Update:** `docker compose exec backup sh /usr/local/bin/backup.sh && git -C .. pull && docker compose up -d --build`.
Migrations run at each start.

**Move a family:** export the full `.zip` from **Tải về** on the old server; import it with **Nhập gói (.zip) từ máy chủ khác** on the new one.

**Own domain and HTTPS:** put any reverse proxy in front (Caddy example in section 8), set `PUBLIC_URL`.

**Privacy:** nothing leaves the server unless you turn on mail, Google Sheet or AI features. `.env` and backups hold secrets and all your family data: keep them private.

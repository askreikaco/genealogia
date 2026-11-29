// Copy for "same person" links with a person on another server (federation F3), generated from vi.json by node.
// Regenerate: node <scratch>/f3/gen-vi.js (edit vi.json, not this file). Values are NFC Vietnamese; {x} is filled in by fed-links.js.
export const FED_LINKS_VI = {
  title: "Cùng một người với người ở máy chủ khác",
  intro: "Dán địa chỉ hồ sơ của người đó ở máy chủ khác, dạng https://máy-chủ/p/mã. Chỉ người đã mất trong cây công khai mới liên kết được. Mỗi bên giữ dữ liệu của mình; liên kết không gộp cũng không chép dữ liệu.",
  url_label: "Địa chỉ hồ sơ",
  url_ph: "https://may-chu.example/p/…",
  note_label: "Vì sao là cùng một người (không bắt buộc)",
  note_ph: "Ví dụ: cùng tên, năm sinh, cha mẹ",
  bad_url: "Cần địa chỉ hồ sơ dạng https://máy-chủ/p/mã.",
  checking: "Đang xem trước…",
  preview_title: "Hồ sơ bên máy chủ kia",
  preview_help: "Đây là hồ sơ công khai mà máy chủ đó đưa ra. Đề nghị sẽ gửi tới máy chủ đó để duyệt.",
  save: "Gửi đề nghị",
  cancel: "Thôi",
  sent: "Đã gửi đề nghị liên kết tới {host}. Máy chủ đó sẽ duyệt; liên kết chờ ở đây cho đến lúc đó.",
  queued: "Chưa gửi được ngay tới {host}. Máy này sẽ gửi lại sau; liên kết chờ ở đây cho đến lúc đó.",
  line_accepted: "Cùng một người với {name} ({host})",
  line_pending_out: "Đang chờ máy chủ {host} duyệt liên kết",
  line_pending_in: "Máy chủ {host} đề nghị liên kết với người này",
  menu: "Cùng một người với người ở máy chủ khác",
  need_preview: "Xem trước địa chỉ trước khi gửi đề nghị.",
};

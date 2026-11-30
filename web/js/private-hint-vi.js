// The hint for a hidden person's row where the row has room (wide layouts): the relation info stays first. Shared by every
// view that shows a private person (Quan hệ, Dòng đời, and the timeline PR). Hand-written copy; edit here only.
export const PRIVATE_HINT_VI = Object.freeze({
  guest: 'Đăng nhập bằng tài khoản thành viên dòng họ để xem',
  member: 'Chỉ thành viên dòng họ xem được',
});
// The link words inside the hint (the guest copy starts with the login word, the member copy ends with the join link).
export const PRIVATE_LINK_VI = Object.freeze({ login: 'Đăng nhập', join: 'Xin tham gia' });

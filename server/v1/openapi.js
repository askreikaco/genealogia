// OpenAPI 3.1 description of /v1 (served at GET /v1/openapi.json). Built from the route table's own sources: the invite
// body comes from its zod schema (invite-rules.js CreateSchema), the vote rules from decision-rules.js. Every route in
// v1/routes.js must have an operation here and nothing else may be here (test/v1-api.test.js).
'use strict';
const { z } = require('zod');
const INV = require('../invite-rules');
const DR = require('../decision-rules');

const json = (schema) => ({ 'application/json': { schema } });
const obj = (properties = {}, extra = {}) => ({ type: 'object', properties, ...extra });
const ok = (schema = obj({ ok: { type: 'boolean' } }), description = 'OK') => ({ 200: { description, content: json(schema) } });
const ERR = { $ref: '#/components/responses/Error' };
const errs = (...codes) => Object.fromEntries(codes.map((c) => [c, ERR]));
const q = (name, description, schema = { type: 'string' }, required = false) => ({ name, in: 'query', required, description, schema });
const pathP = (name, description, schema = { type: 'string' }) => ({ name, in: 'path', required: true, description, schema });
const FAMILY = q('family', 'Dòng họ: id hoặc slug (mặc định: dòng họ mặc định của máy chủ). Với POST cũng có thể gửi trong body.');
const REF = pathP('ref', 'Dòng họ: id, slug, uid hoặc 12 ký tự đầu của uid');
const PERSON_ID = { type: 'string', pattern: '^P\\d{3,6}$|^N[0-9a-z-]{6,40}$' };
const TRASH_ID = pathP('id', 'Mã mục trong Thùng rác', { type: 'integer', minimum: 1 });
const famBody = (props = {}, required = []) => ({ required: required.length > 0, content: json(obj({ family: { type: 'string', description: 'Dòng họ (thay cho ?family=)' }, ...props }, required.length ? { required } : {})) });
const zodBody = (schema) => { const s = z.toJSONSchema(schema, { target: 'draft-2020-12', io: 'input' }); delete s.$schema; return s; };
const SAME_SITE = 'Chỉ cùng nguồn (Sec-Fetch-Site / Origin) và Content-Type: application/json.';

const op = (summary, { tags, params = [], body, res = ok(), codes = [401, 403, 404], mcp, desc } = {}) => ({
  summary, ...(desc ? { description: desc } : {}), tags, parameters: params, ...(body ? { requestBody: body } : {}),
  responses: { ...res, ...errs(...codes) }, ...(mcp ? { 'x-mcp-tool': mcp } : {}),
});

const TRASH_ITEM = obj({ id: { type: 'integer' }, kind: { type: 'string' }, kind_vi: { type: 'string' }, item_id: { type: 'string' }, person_id: { type: ['string', 'null'] },
  label: { type: 'string' }, reason: { type: ['string', 'null'] }, state: { type: 'string', enum: ['pending', 'trash', 'archive', 'restored', 'rejected', 'cancelled', 'purged'] },
  mine: { type: 'boolean' }, days_left: { type: ['integer', 'null'] } });

const paths = {
  '/openapi.json': { get: op('Tài liệu OpenAPI này', { tags: ['meta'], res: { 200: { description: 'OpenAPI 3.1', content: json(obj()) } }, codes: [] }) },
  '/me': { get: op('Tài khoản đang đăng nhập và vai trò theo dòng họ', { tags: ['read'], codes: [],
    res: ok(obj({ role: { type: 'string' }, roles: obj({}, { additionalProperties: { type: 'string' } }), email: { type: ['string', 'null'] }, name: { type: ['string', 'null'] } })) }) },
  '/me/data-export': { get: op('Dữ liệu của tài khoản đang đăng nhập (JSON tải về; không có mã truy cập hay khóa)', { tags: ['account'], codes: [401, 403, 429],
    res: ok(obj({ export_version: { type: 'integer' }, account: obj(), sign_in_methods: { type: 'array', items: obj() }, sessions: { type: 'array', items: obj() }, passkeys: { type: 'array', items: obj() },
      memberships: { type: 'array', items: obj() }, account_events: { type: 'array', items: obj() }, ai_connections: { type: 'array', items: obj() }, suggestions: { type: 'array', items: obj() } }, { additionalProperties: true })) }) },
  '/me/delete-request': { post: op('Yêu cầu xóa tài khoản: 30 ngày mới xóa hẳn; cần đăng nhập trong 10 phút; chủ họ phải giao quyền trước (409)', { tags: ['account'], codes: [400, 401, 404, 409],
    body: { required: true, content: json(obj({ confirm: { type: 'string', description: 'Đúng tên tài khoản' } }, { required: ['confirm'] })) },
    res: ok(obj({ ok: { type: 'boolean' }, purge_after: { type: 'string', format: 'date-time' } })) }) },
  '/me/delete-cancel': { post: op('Hủy yêu cầu xóa tài khoản', { tags: ['account'], codes: [401, 403],
    res: ok(obj({ ok: { type: 'boolean' }, cancelled: { type: 'boolean' } })) }) },
  '/families': { get: op('Dòng họ công khai và dòng họ của tài khoản', { tags: ['read'], params: [q('q', 'Tìm theo tên, nơi, chữ Hán (không dấu cũng được)')], codes: [],
    res: ok(obj({ items: { type: 'array', items: obj() } })) }) },
  '/families/{ref}': { get: op('Một dòng họ', { tags: ['read'], params: [REF], res: ok(obj({ id: { type: 'string' }, slug: { type: 'string' }, name: { type: 'string' }, my_role: { type: ['string', 'null'] } })) }) },
  '/persons': { get: op('Người trong dòng họ (riêng tư theo vai trò)', { tags: ['read'], codes: [400, 403, 404],
    params: [FAMILY, q('since', 'Chỉ bản ghi có version lớn hơn', { type: 'integer', minimum: 0 }), q('ids', 'Danh sách mã người, cách nhau dấu phẩy (tối đa 500)')],
    res: ok(obj({ persons: { type: 'array', items: obj({ id: PERSON_ID, data: obj(), version: { type: 'integer' } }) } }, { additionalProperties: true })) }) },
  '/events': { get: op('Sự kiện và câu chuyện của một người', { tags: ['read'], params: [FAMILY, q('person', 'Mã người', PERSON_ID, true)],
    res: ok(obj({ hidden: { type: 'boolean' }, items: { type: 'array', items: obj() }, stories: { type: 'array', items: obj() }, role: { type: 'string' } })) }) },
  '/events/titles': { get: op('Tên sự kiện tự đặt mà dòng họ đã dùng', { tags: ['read'], params: [FAMILY], res: ok(obj({ items: { type: 'array', items: obj() } }, { additionalProperties: true })) }) },
  '/families/{ref}/sources': { get: op('Nguồn tư liệu của dòng họ (thành viên)', { tags: ['read'], params: [REF], res: ok(obj({ items: { type: 'array', items: obj() } })) }) },
  '/history/{id}': { get: op('Lịch sử sửa đổi của một người (200 dòng mới nhất)', { tags: ['read'], params: [pathP('id', 'Mã người', PERSON_ID)], codes: [403],
    res: ok({ type: 'array', items: obj({ field: { type: 'string' }, old_value: {}, new_value: {}, by_user: { type: ['string', 'null'] }, source: { type: ['string', 'null'] }, reason: { type: ['string', 'null'] }, at: { type: 'string', format: 'date-time' } }) }) }) },
  '/council-setting': {
    get: op('Ai được biểu quyết (thành viên xem)', { tags: ['settings'], params: [FAMILY], res: ok(obj({ vote_rule: { type: 'string', enum: Object.keys(DR.VOTE_RULES) } })) }),
    post: op('Đổi người được biểu quyết (Chủ họ; ghi family_history)', { tags: ['settings', 'admin'], params: [FAMILY], codes: [400, 401, 403, 404],
      body: famBody({ rule: { type: 'string', enum: Object.keys(DR.VOTE_RULES) } }, ['rule']),
      res: ok(obj({ ok: { type: 'boolean' }, vote_rule: { type: 'string' }, changed: { type: 'boolean' } })) }),
  },
  '/news-setting': { post: op('Ai được đăng Tin họ (Chủ họ; ghi family_history)', { tags: ['settings', 'admin'], params: [FAMILY], codes: [400, 403, 404],
    body: famBody({ posters: { type: 'string', enum: ['admin', 'editor'] } }, ['posters']),
    res: ok(obj({ ok: { type: 'boolean' }, posters: { type: 'string' }, changed: { type: 'boolean' } })) }) },
  '/trash': { get: op('Thùng rác (Biên tập viên trở lên; lưu trữ chỉ với người quản lý)', { tags: ['trash'], params: [FAMILY], mcp: 'list_trash',
    res: ok(obj({ items: { type: 'array', items: TRASH_ITEM }, can_archive: { type: 'boolean' }, can_purge: { type: 'boolean' }, days: obj({ trash: { type: 'integer' } }) })) }) },
  '/trash/{id}/restore': { post: op('Khôi phục một mục (ghi lịch sử thung_rac)', { tags: ['trash', 'admin'], params: [FAMILY, TRASH_ID], body: famBody(), codes: [401, 403, 404, 409], mcp: 'restore_trash_item',
    res: ok(obj({ ok: { type: 'boolean' }, kind: { type: 'string' }, item_id: { type: 'string' }, person_id: { type: ['string', 'null'] } })) }) },
  '/trash/{id}/approve': { post: op('Duyệt đề nghị xóa người (người quản lý khác người đề nghị)', { tags: ['trash', 'admin'], params: [FAMILY, TRASH_ID], body: famBody(), codes: [401, 403, 404, 409], mcp: 'approve_trash_request',
    res: ok(obj({ ok: { type: 'boolean' }, trash_id: { type: 'integer' } })) }) },
  '/trash/{id}/reject': { post: op('Từ chối đề nghị xóa người', { tags: ['trash', 'admin'], params: [FAMILY, TRASH_ID], body: famBody(), codes: [401, 403, 404, 409], mcp: 'reject_trash_request' }) },
  '/trash/{id}/cancel': { post: op('Hủy đề nghị xóa (người đề nghị hoặc người quản lý)', { tags: ['trash'], params: [FAMILY, TRASH_ID], body: famBody(), codes: [401, 403, 404, 409] }) },
  '/trash/{id}/archive': { post: op('Chuyển vào lưu trữ (một mục, hoặc id "all")', { tags: ['trash', 'admin'], codes: [401, 403, 404, 409], mcp: 'archive_trash_items',
    params: [FAMILY, pathP('id', 'Mã mục, hoặc "all"', { oneOf: [{ type: 'integer', minimum: 1 }, { const: 'all' }] })], body: famBody(),
    res: ok(obj({ ok: { type: 'boolean' }, archived: { type: 'integer' } })) }) },
  '/trash/{id}/purge': { post: op('Xóa vĩnh viễn ngay (Chủ họ, gõ đúng tên mục)', { tags: ['trash', 'admin'], params: [FAMILY, TRASH_ID], codes: [400, 401, 403, 404, 409],
    body: famBody({ confirm: { type: 'string', description: 'Đúng nhãn của mục' } }, ['confirm']) }) },
  '/invites': {
    get: op('Liên kết mời của dòng họ (người quản lý)', { tags: ['members', 'admin'], params: [FAMILY], res: ok(obj({ items: { type: 'array', items: obj() }, family: { type: 'string' } })) }),
    post: op('Tạo liên kết mời (người quản lý; ghi account_events)', { tags: ['members', 'admin'], params: [FAMILY], codes: [400, 401, 403, 404],
      body: { required: true, content: json(zodBody(INV.CreateSchema)) },
      res: ok(obj({ ok: { type: 'boolean' }, id: { type: 'integer' }, url: { type: 'string', description: 'Chỉ trả về một lần' }, qr_svg: { type: 'string' }, invite: obj() })) }),
  },
  '/invites/{id}/revoke': { post: op('Thu hồi liên kết mời (ghi account_events)', { tags: ['members', 'admin'], params: [FAMILY, pathP('id', 'Mã liên kết', { type: 'integer', minimum: 1 })], body: famBody() }) },
  '/ai/requests': { get: op('Yêu cầu của AI đang chờ (các dòng họ mà tài khoản là người quản lý)', { tags: ['ai', 'admin'], codes: [401],
    res: ok(obj({ items: { type: 'array', items: obj({ id: { type: 'integer' }, action: { type: 'string' }, payload: obj(), requested_by: { type: 'string' } }) } })) }) },
  '/ai/requests/{id}/approve': { post: op('Duyệt yêu cầu của AI (chạy việc, ghi decided_by)', { tags: ['ai', 'admin'], desc: SAME_SITE, params: [pathP('id', 'Mã yêu cầu', { type: 'integer' })], codes: [401, 403, 404, 409, 415],
    body: { required: false, content: json(obj()) } }) },
  '/ai/requests/{id}/reject': { post: op('Từ chối yêu cầu của AI', { tags: ['ai', 'admin'], desc: SAME_SITE, params: [pathP('id', 'Mã yêu cầu', { type: 'integer' })], codes: [401, 403, 404, 409, 415],
    body: { required: false, content: json(obj({ reason: { type: 'string', maxLength: 300 } })) } }) },
};

const spec = {
  openapi: '3.1.0',
  info: { title: 'Gia phả API', version: '1.0.0', description: 'Bí danh có phiên bản của các route /api ổn định: cùng xử lý, cùng quyền, cùng giới hạn. ' +
    'Mỗi thao tác ghi của người quản lý đều ghi một dòng kiểm toán. Công cụ MCP tương ứng (nếu có): x-mcp-tool; MCP ở /mcp với Bearer token.' },
  servers: [{ url: '/v1' }],
  security: [{ cookieSession: [] }],
  components: {
    securitySchemes: {
      cookieSession: { type: 'apiKey', in: 'cookie', name: 'gp_s', description: 'Phiên đăng nhập của app (HttpOnly, ký HMAC). Đăng nhập bằng Google, passkey hoặc mã.' },
      aiBearer: { type: 'oauth2', description: 'Token OAuth của kết nối AI (PKCE, đồng ý trong app). Dùng ở /mcp: công cụ ghi trong x-mcp-tool. Các route /v1 hiện chỉ nhận cookieSession.',
        flows: { authorizationCode: { authorizationUrl: '/oauth/authorize', tokenUrl: '/oauth/token', refreshUrl: '/oauth/token',
          scopes: { read: 'Đọc như thành viên', suggest: 'Góp ý', write: 'Biên tập', admin: 'Quản lý' } } } },
    },
    responses: { Error: { description: 'Lỗi (thông điệp tiếng Việt)', content: json(obj({ error: { type: 'string' } }, { required: ['error'] })) } },
  },
  paths,
};

module.exports = { spec, paths };

// Rich fixture for the GEDCOM writer tests (server/test/gedcom7-export.test.js): every calendar, approximate and
// between dates, a text-only date, stories, sources with page and quality, couples with and without children,
// adopted and step children, custom tags, a leading '@' in a note and a living person with a public phone.
'use strict';
const NOW = new Date('2026-11-28T03:00:00Z');
const FAMILY = { id: 'fx1', name: 'Họ Dương' };
const persons = [
  { id: 'P1', data: { name: 'Dương Văn Ất', sex: 'm', born: '1880', died: '1950', birth_place: 'Quảng Nam', job: 'Thầy giáo',
    burial: 'Nghĩa trang Hòa Thọ', source: 'Gia phả 2021', note: 'Dòng trưởng\nGhi chú dài', alias: 'Ất Cụ', death_lunar: '2/8',
    gio_lunar: '2/8', thu: 'Ba', order: 1, title_name: 'Ông' } },
  { id: 'P2', data: { name: 'Lê Thị Bảy', sex: 'f', born: '1905', birth_date: '5/3/1905', birth_cal: 'vn-lunar', birth_text: '15/4/1905',
    birth_lunar: '15/4' } },
  { id: 'P3', data: { name: 'Trần Thị Tám', sex: 'f', born: '1908', died: '1950', note: '@Ghi chú bắt đầu bằng @' } },
  { id: 'P4', data: { name: 'Dương Văn Chín', sex: 'm', born: '1928', contact_public: 'yes', phone: '0900111222', email: 'chin@example.test' } },
  { id: 'P5', data: { name: 'Dương Thị Mười', sex: 'f', born: '1935', contact_public: 'no', phone: '0911000000', living: 'living' } },
  { id: 'P6', data: { name: 'Nguyễn Văn Mười Một', sex: 'm', born: '1960', died: '1999' } },
  { id: 'P7', data: { name: 'Nguyễn Thị Mười Hai', sex: 'f', born: '1962' } },
  { id: 'P8', data: { name: 'John Smith', surname: 'Smith', given: 'John', name_order: 'given_first', order: 3,
    photo: 'https://example.test/john.jpg', lat: '10.776', lon: '-106.7' } },
  { id: 'P9', data: { name: 'Đỗ Hoàng Đức', sex: 'm', born: '1970', death_cal: 'japanese', death_text: 'Reiwa 8/2/17',
    death_date: '5/4/2026', died: '2026' } },
];
const events = [
  { id: 'E1', person_id: 'P1', type: 'cuoi', date_kind: 'about', date_from: '1900', date_to: null, date_cal: null, place: 'Hội An' },
  { id: 'E2', person_id: 'P1', type: 'mat', date_kind: 'exact', date_from: '1950-09-10', date_to: null, date_cal: 'vn-lunar',
    date_text: '15/8/1950', lunar: '15/8', place: 'Quảng Nam', sources: [{ title: 'Gia phả 2021', page: 'tr. 12', quality: 'goc' }] },
  { id: 'E3', person_id: 'P2', type: 'hoc', date_kind: 'about', date_from: '1920', date_to: null, date_cal: null, description: 'Trường làng' },
  { id: 'E4', person_id: 'P3', type: 'cuoi', date_kind: 'exact', date_from: '1930-01-20', date_to: null, date_cal: 'cn-lunar',
    date_text: '12/12/1929', sources: [{ title: 'Sổ hộ tịch', quality: 'loi_ke', source_id: 'SR2' }] },
  { id: 'E5', person_id: 'P4', type: 'nghe', date_kind: 'between', date_from: '1950-01-01', date_to: '1960-12-31', date_cal: null,
    description: 'Giáo viên' },
  { id: 'E6', person_id: 'P4', type: 'quan_ngu', title: 'Nghĩa vụ', date_kind: 'exact', date_from: '1948-03-02', date_cal: null, description: 'Tiểu đoàn 3' },
  { id: 'E7', person_id: 'P5', type: 'khac', title: 'Du học', date_kind: 'before', date_from: '1960-06-30', date_to: null, date_cal: 'japanese',
    date_text: 'Showa 35/6/30', sources: [{ title: 'Thư từ gia đình', quality: 'suy_doan', page: '2' }] },
  { id: 'E8', person_id: 'P6', type: 'chuyen_nha', date_kind: 'after', date_from: '1985-01-01', date_to: null, date_cal: 'islamic-umalqura',
    date_text: '1/1/1405 AH' },
  { id: 'E9', person_id: 'P7', type: 'cuoi', date_kind: 'about', date_from: '1960', date_to: null, date_cal: 'text', date_text: 'mùa xuân năm Canh Tý' },
  { id: 'E10', person_id: 'P8', type: 'hoc', date_kind: 'exact', date_from: '2019-09-30', date_to: null, date_cal: 'hebrew',
    date_text: '15/Tishri/5780' },
  { id: 'E11', person_id: 'P9', type: 'ly_hon', date_kind: 'exact', date_from: '1990-05-02', date_to: null, date_cal: null, place: 'Huế' },
  { id: 'E12', person_id: 'P1', type: 'an_tang', date_kind: null, date_cal: null, place: 'Nghĩa trang Hòa Thọ' },
];
const pc = [
  { parent_id: 'P1', child_id: 'P4', kind: 'ruot', birth_order: 1, private: false },
  { parent_id: 'P2', child_id: 'P4', kind: 'ruot', birth_order: 1, private: false },
  { parent_id: 'P1', child_id: 'P5', kind: 'nuoi', birth_order: null, private: false },
  { parent_id: 'P4', child_id: 'P6', kind: 'ruot', birth_order: 2, private: true },
  { parent_id: 'P5', child_id: 'P6', kind: 'ke', birth_order: null, private: false },
  { parent_id: 'P1', child_id: 'P7', kind: 'ke', birth_order: null, private: false },
  { parent_id: 'P6', child_id: 'P8', kind: 'khac', birth_order: null, private: false },
  { parent_id: 'P7', child_id: 'P8', kind: 'ruot', birth_order: null, private: false },
];
const cp = [
  { a_id: 'P1', b_id: 'P2', kind: 'cuoi', start_year: 1900, end_year: null, order_a: 1, order_b: 1, note: '', private: false },
  { a_id: 'P1', b_id: 'P3', kind: 'goa', start_year: null, end_year: null, order_a: 2, order_b: null, note: '', private: false },
  { a_id: 'P4', b_id: 'P5', kind: 'cuoi', start_year: 1955, end_year: null, order_a: 1, order_b: 1, note: 'Ghi chú cặp', private: true },
  { a_id: 'P6', b_id: 'P7', kind: 'ly_hon', start_year: 1985, end_year: 2005, order_a: null, order_b: null, note: '', private: false },
];
const stories = [
  { person_id: 'P1', kind: 'chuyen', title: 'Chuyện làm ruộng', body: 'Dòng 1\nDòng 2, có dấu @ giữa câu' },
  { person_id: 'P2', kind: 'tom_tat', title: 'Đời người', body: '@@ đầu dòng' },
];
const sources = [
  { id: 'SR1', title: 'Gia phả 2021', kind: 'gia_pha', author: 'Dương Văn Tư', year: 2021, url: '', note: 'Bản chép tay' },
  { id: 'SR2', title: 'Sổ hộ tịch', kind: 'giay_to', author: '', year: null, url: 'https://example.test/so', note: '' },
];
module.exports = { NOW, FAMILY, persons, events, pc, cp, stories, sources };

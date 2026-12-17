/**
 * Generates a unique 4-word Vietnamese lookup phrase for public request tracking.
 * Format: "từ1 từ2 từ3 từ4" — lowercase, space-separated.
 * ~40M unique combinations from 3 word banks.
 */
import { PrismaClient } from "@prisma/client";

const ADJECTIVES = [
  "xanh", "đỏ", "vàng", "trắng", "đen", "tím", "cam", "hồng", "nâu", "xám",
  "sáng", "tối", "cao", "thấp", "rộng", "hẹp", "dài", "ngắn", "nặng", "nhẹ",
  "nhanh", "chậm", "mạnh", "yếu", "lớn", "nhỏ", "già", "trẻ", "mới", "cũ",
  "vui", "buồn", "hiền", "dữ", "khôn", "khéo", "siêng", "lười", "thẳng", "cong",
  "tươi", "héo", "sạch", "bẩn", "đẹp", "xấu", "thơm", "hôi", "ngọt", "đắng",
  "chua", "mặn", "cay", "nhạt", "giòn", "mềm", "cứng", "ướt", "khô", "lạnh",
  "nóng", "ấm", "mát", "băng", "rực", "dịu", "thô", "mịn", "nhám", "trơn",
];

const NOUNS = [
  "mây", "gió", "mưa", "nắng", "sao", "trăng", "biển", "núi", "sông", "hồ",
  "rừng", "đồng", "thác", "suối", "đảo", "cầu", "đường", "vườn", "đồi", "hang",
  "chim", "cá", "hoa", "lá", "cây", "rễ", "nhánh", "quả", "hạt", "bông",
  "đá", "đất", "cát", "sỏi", "vàng", "bạc", "đồng", "thép", "gỗ", "tre",
  "mèo", "chó", "ngựa", "trâu", "bò", "dê", "gà", "vịt", "ong", "bướm",
  "thuyền", "bè", "thác", "sóng", "bờ", "bãi", "ghềnh", "vịnh", "đầm", "ao",
  "sương", "tuyết", "băng", "lửa", "khói", "bụi", "cơn", "cánh", "dòng", "luồng",
];

const VERBS = [
  "bay", "chạy", "bơi", "leo", "nhảy", "trèo", "lướt", "lặn", "vượt", "băng",
  "ngủ", "thức", "chơi", "hát", "múa", "đọc", "viết", "vẽ", "nấu", "trồng",
  "gặt", "hái", "bắt", "thả", "đuổi", "tìm", "nhìn", "nghe", "ngửi", "nếm",
  "cười", "khóc", "nói", "hỏi", "kể", "gọi", "chào", "đón", "tiễn", "gặp",
  "xây", "đào", "trồng", "cắt", "bổ", "chặt", "đẽo", "gọt", "giũa", "mài",
  "chắn", "chặn", "giữ", "thả", "buông", "nắm", "cầm", "ôm", "đỡ", "nâng",
];

const EXTRA_NOUNS = [
  "ban", "mai", "chiều", "đêm", "sớm", "khuya", "xuân", "hạ", "thu", "đông",
  "trời", "đất", "người", "nhà", "làng", "xóm", "phố", "chợ", "bến", "ga",
  "cửa", "tường", "mái", "sân", "ngõ", "hẻm", "lối", "bậc", "thềm", "hiên",
];

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function generatePhrase(): string {
  // Pattern: adj + noun + verb + noun2  e.g. "xanh mây bay nhẹ"
  return [pick(ADJECTIVES), pick(NOUNS), pick(VERBS), pick(EXTRA_NOUNS)].join(" ");
}

export async function generateUniqueLookupPhrase(prisma: PrismaClient): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const phrase = generatePhrase();
    const rows = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT id FROM "Request" WHERE "lookupPhrase" = $1 LIMIT 1`,
      phrase,
    );
    if (rows.length === 0) return phrase;
  }
  return generatePhrase() + " " + Math.floor(Math.random() * 9000 + 1000);
}

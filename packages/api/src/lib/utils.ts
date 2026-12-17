export function formatRoomDisplayName(room?: { name?: string | null; floor?: number | string | null } | null): string {
  if (!room || !room.name) return "Phòng họp";
  const name = String(room.name).replace(/\(\s*\)/g, "").trim();
  if (!name) return "Phòng họp";
  if (room.floor) {
    const floorStr = String(room.floor).trim();
    if (floorStr && !name.toLowerCase().includes("tầng")) {
      return `${name} - Tầng ${floorStr}`;
    }
  }
  return name;
}